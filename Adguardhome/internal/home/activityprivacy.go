package home

import (
	"encoding/binary"
	"encoding/json"
	"github.com/AdguardTeam/AdGuardHome/internal/configmgr"
	"net"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/AdGuardHome/internal/aghos"
	"github.com/AdguardTeam/AdGuardHome/internal/querylog"
	"go.etcd.io/bbolt"
)

var activityKeySettings = []byte("settings")

// activitySettings are the privacy settings of the activity store.
type activitySettings struct {
	// KeepAggregates is whether the cumulative totals (per service, per
	// country, per block reason) survive when the query log is cleared.
	KeepAggregates bool `json:"keep_aggregates"`
}

// retentionLimit returns how long the query log keeps entries, or 0 if
// unknown.  It is a variable so that tests can replace it.
var retentionLimit = func() time.Duration {
	if globalContext.queryLog == nil {
		return 0
	}

	var c configmgr.QueryLogConfig
	var d configmgr.DNSConfig
	globalContext.queryLog.WriteDiskConfig(&c, &d)

	return time.Duration(c.Interval)
}

// retention is how long raw activity entries are kept: never longer than
// [activityRetentionDays], and never longer than the query log keeps its own
// entries, so a short log retention is not undone by this store.
func (s *activityStore) retention() time.Duration {
	max := time.Duration(activityRetentionDays) * 24 * time.Hour
	if l := retentionLimit(); l > 0 && l < max {
		return l
	}

	return max
}

func (s *activityStore) loadSettings() {
	_ = s.view(func(tx *bbolt.Tx) error {
		b := tx.Bucket(activityBucketMeta).Get(activityKeySettings)
		if b == nil {
			return nil
		}

		var st activitySettings
		if json.Unmarshal(b, &st) == nil {
			s.mu.Lock()
			s.keepAgg = st.KeepAggregates
			s.mu.Unlock()
		}

		return nil
	})
}

func (s *activityStore) setKeepAggregates(keep bool) error {
	b, err := json.Marshal(activitySettings{KeepAggregates: keep})
	if err != nil {
		return err
	}

	if err = s.update(func(tx *bbolt.Tx) error {
		return tx.Bucket(activityBucketMeta).Put(activityKeySettings, b)
	}); err != nil {
		return err
	}

	s.mu.Lock()
	s.keepAgg = keep
	s.mu.Unlock()

	return nil
}

// resetAggregates zeroes the cumulative totals, in memory and on disk.
func (s *activityStore) resetAggregates() {
	s.mu.Lock()
	s.agg.Requests = 0
	s.agg.Blocked = 0
	s.agg.BlockedByCat = map[string]int64{}
	s.agg.Services = map[string]*activityServiceAgg{}
	s.agg.Countries = map[string]*activityCountryAgg{}
	s.agg.StartedAt = time.Now().UnixMilli()
	s.mu.Unlock()

	s.saveAggregates()
}

// deleteEntries removes every raw entry, and the aggregates too if all is
// true, then rewrites the file so the deleted data does not stay in free pages.
func (s *activityStore) deleteEntries(all bool) error {
	// Anything recorded up to now is dropped, even if it is still in a write
	// buffer or in the subscription channel.
	s.deletedBefore.Store(time.Now().UnixMilli())

	err := s.update(func(tx *bbolt.Tx) error {
		if err := tx.DeleteBucket(activityBucketEntries); err != nil {
			return err
		}
		_, err := tx.CreateBucket(activityBucketEntries)

		return err
	})
	if err != nil {
		return err
	}

	if all {
		s.resetAggregates()
	}

	return s.compact()
}

// onQueryLogCleared runs when the query log is cleared: the raw entries go
// with it, and the aggregates follow unless the person chose to keep them.
func (s *activityStore) onQueryLogCleared() {
	s.mu.Lock()
	keep := s.keepAgg
	s.mu.Unlock()

	_ = s.deleteEntries(!keep)
}

// maskClient returns client with its address masked as the query log does for
// anonymized logs.  Client IDs and names, which are not addresses, are
// returned as they are.
func maskClient(client string) string {
	ip := net.ParseIP(client)
	if ip == nil {
		return client
	}

	querylog.AnonymizeIP(ip)

	return ip.String()
}

// anonymizeClients masks the client addresses of the stored entries.  It is
// idempotent.  It returns how many entries changed.
func (s *activityStore) anonymizeClients() (changed int, err error) {
	err = s.update(func(tx *bbolt.Tx) error {
		b := tx.Bucket(activityBucketEntries)
		type kv struct{ k, v []byte }
		var upd []kv

		_ = b.ForEach(func(k, v []byte) error {
			var rec activityRecord
			if json.Unmarshal(v, &rec) != nil {
				return nil
			}

			masked := maskClient(rec.Client)
			if masked == rec.Client {
				return nil
			}

			rec.Client = masked
			if nv, err := json.Marshal(&rec); err == nil {
				upd = append(upd, kv{append([]byte(nil), k...), nv})
			}

			return nil
		})

		for _, u := range upd {
			if err := b.Put(u.k, u.v); err != nil {
				return err
			}
		}
		changed = len(upd)

		return nil
	})
	if err != nil {
		return 0, err
	}

	if changed > 0 {
		err = s.compact()
	}

	return changed, err
}

// compact rewrites the database into a fresh file and replaces the old one,
// so that deleted or changed records do not remain in the free pages.  The old
// file is overwritten with zeros before it is removed.  This is best effort:
// a journaling or flash file system may still hold older copies of the blocks.
func (s *activityStore) compact() (err error) {
	s.dbMu.Lock()
	defer s.dbMu.Unlock()

	if s.db == nil {
		return bbolt.ErrDatabaseNotOpen
	}

	tmp, old := s.path+".compact", s.path+".old"
	_ = os.Remove(tmp)

	dst, err := bbolt.Open(tmp, aghos.DefaultPermFile, nil)
	if err != nil {
		return err
	}

	err = bbolt.Compact(dst, s.db, 1<<20)
	closeErr := dst.Close()
	if err == nil {
		err = closeErr
	}
	if err != nil {
		_ = os.Remove(tmp)

		return err
	}

	if err = s.db.Close(); err != nil {
		_ = os.Remove(tmp)

		return err
	}

	reopen := func() {
		if db, oerr := bbolt.Open(s.path, aghos.DefaultPermFile, nil); oerr == nil {
			s.db = db
		} else {
			s.db = nil
		}
	}

	if err = os.Rename(s.path, old); err != nil {
		_ = os.Remove(tmp)
		reopen()

		return err
	}

	if err = os.Rename(tmp, s.path); err != nil {
		_ = os.Rename(old, s.path)
		reopen()

		return err
	}

	reopen()
	wipeFile(old)

	return nil
}

// wipeFile overwrites the file with zeros and removes it.  Errors are ignored:
// the data is already unreferenced, and this only narrows what is left behind.
func wipeFile(path string) {
	if f, err := os.OpenFile(path, os.O_WRONLY, 0); err == nil {
		if st, serr := f.Stat(); serr == nil {
			zeros := make([]byte, 1<<16)
			for left := st.Size(); left > 0; {
				n := int64(len(zeros))
				if left < n {
					n = left
				}
				w, werr := f.Write(zeros[:n])
				if werr != nil {
					break
				}
				left -= int64(w)
			}
			_ = f.Sync()
		}
		_ = f.Close()
	}

	_ = os.Remove(path)
}

type privacyStore struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Holds     string `json:"holds"`
	Retention string `json:"retention"`
}

type privacyResp struct {
	// Entries is how many raw activity entries are stored, and Oldest the Unix
	// millisecond time of the oldest, or 0.
	Entries int   `json:"entries"`
	Oldest  int64 `json:"oldest"`
	// UnmaskedClients is how many stored entries still hold a full client
	// address.
	UnmaskedClients int `json:"unmasked_clients"`
	// AnonymizeAtIngest is whether new queries are recorded with a masked
	// client address.
	AnonymizeAtIngest bool  `json:"anonymize_at_ingest"`
	RetentionHours    int   `json:"retention_hours"`
	KeepAggregates    bool  `json:"keep_aggregates"`
	AggregatesSince   int64 `json:"aggregates_since"`
	FileBytes         int64 `json:"file_bytes"`
	// Stores lists where per-query data lives, so the person can see it all.
	Stores []privacyStore `json:"stores"`
	// Note states what deletion can and cannot guarantee.
	Note string `json:"note"`
}

func (s *activityStore) privacy() *privacyResp {
	r := &privacyResp{RetentionHours: int(s.retention().Hours()), Stores: []privacyStore{}}

	_ = s.view(func(tx *bbolt.Tx) error {
		b := tx.Bucket(activityBucketEntries)
		c := b.Cursor()
		if k, _ := c.First(); len(k) >= 8 {
			r.Oldest = int64(binary.BigEndian.Uint64(k[:8]))
		}

		return b.ForEach(func(_, v []byte) error {
			r.Entries++
			var rec activityRecord
			if json.Unmarshal(v, &rec) == nil && maskClient(rec.Client) != rec.Client {
				r.UnmaskedClients++
			}

			return nil
		})
	})

	s.mu.Lock()
	r.KeepAggregates = s.keepAgg
	r.AggregatesSince = s.agg.StartedAt
	s.mu.Unlock()

	if st, err := os.Stat(s.path); err == nil {
		r.FileBytes = st.Size()
	}

	r.Note = "Deleting rewrites the activity file and overwrites the old one with zeros, but a journaling or flash file system, backups, and copies you exported may still hold older data. Settings backups never contain query data."

	return r
}

// handleActivityPrivacy is the handler for the GET /control/activity/privacy
// HTTP API.
func (web *webAPI) handleActivityPrivacy(w http.ResponseWriter, r *http.Request) {
	resp := activityStats.privacy()
	resp.AnonymizeAtIngest = config.DNS.AnonymizeClientIP

	var logHours, statsHours int
	if globalContext.queryLog != nil {
		logHours = int(retentionLimit().Hours())
	}
	if globalContext.stats != nil {
		statsHours = int(time.Duration(config.Stats.Interval).Hours())
	}

	resp.Stores = []privacyStore{
		{ID: "querylog", Name: "Query log", Holds: "Every query: time, domain, client, answer, matched rule", Retention: hoursText(logHours)},
		{ID: "stats", Name: "Statistics", Holds: "Counters and top lists (domains, clients, upstreams)", Retention: hoursText(statsHours)},
		{ID: "activity_entries", Name: "Activity entries", Holds: "Domain, client, service, response code, country per query", Retention: hoursText(resp.RetentionHours)},
		{ID: "activity_aggregates", Name: "Activity totals", Holds: "Counts per service, country and block reason, with no client or domain", Retention: map[bool]string{true: "Kept until you delete them", false: "Deleted when the query log is cleared"}[resp.KeepAggregates]},
	}

	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, resp)
}

func hoursText(h int) string {
	switch {
	case h <= 0:
		return "Not set"
	case h%24 == 0:
		return strconv.Itoa(h/24) + " days"
	default:
		return strconv.Itoa(h) + " hours"
	}
}

// handleActivityPrivacyUpdate is the handler for the PUT
// /control/activity/privacy/update HTTP API.
func (web *webAPI) handleActivityPrivacyUpdate(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	var req activitySettings
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&req); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "privacy: reading req: %s", err)

		return
	}

	if err := activityStats.setKeepAggregates(req.KeepAggregates); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "privacy: saving: %s", err)

		return
	}

	aghhttp.OK(ctx, web.logger, w)
}

// handleActivityDelete is the handler for the POST /control/activity/delete
// HTTP API.  scope is "entries" or "all" (entries and totals).
func (web *webAPI) handleActivityDelete(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	var req struct {
		Scope string `json:"scope"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&req); err != nil || (req.Scope != "entries" && req.Scope != "all") {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, `delete: scope must be "entries" or "all"`)

		return
	}

	if err := activityStats.deleteEntries(req.Scope == "all"); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "delete: %s", err)

		return
	}

	aghhttp.OK(ctx, web.logger, w)
}

// handleActivityAnonymize is the handler for the POST
// /control/activity/anonymize HTTP API.
func (web *webAPI) handleActivityAnonymize(w http.ResponseWriter, r *http.Request) {
	changed, err := activityStats.anonymizeClients()
	if err != nil {
		aghhttp.ErrorAndLog(r.Context(), web.logger, r, w, http.StatusInternalServerError, "anonymize: %s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, map[string]int{"changed": changed})
}
