package home

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/AdGuardHome/internal/aghos"
	"github.com/AdguardTeam/AdGuardHome/internal/filtering"
	"github.com/AdguardTeam/AdGuardHome/internal/querylog"
	"go.etcd.io/bbolt"
)

const (
	// activityDBName is the file name of the activity database, inside the
	// Sluice work directory.
	activityDBName = "activity.db"

	// activityRetentionDays is how long raw entries are kept.  Entries older
	// than this are deleted by an hourly cleanup pass.
	activityRetentionDays = 30

	// activityCleanupInterval is how often the retention cleanup runs.
	activityCleanupInterval = time.Hour

	// activityAggSaveInterval is how often the in-memory aggregates are
	// written to disk, so they survive a restart.
	activityAggSaveInterval = time.Minute

	// activityWriteBatch and activityWriteDelay bound how long a raw entry
	// can wait before it is written to disk: whichever comes first.
	activityWriteBatch = 200
	activityWriteDelay = 2 * time.Second

	// activityAvgBlockedBytes is an assumed average size of what a blocked
	// request would otherwise have fetched.  It is a rough placeholder, not a
	// measurement: Sluice only sees DNS queries, never the bytes of the
	// blocked request itself.  The API exposes this constant alongside the
	// estimate so the UI can label it honestly.
	activityAvgBlockedBytes = 50 * 1024
)

var (
	activityBucketEntries = []byte("entries")
	activityBucketMeta    = []byte("meta")
	activityKeyAggregates = []byte("aggregates")
)

// activityRecord is one logged query, as stored in and read from the
// database.
type activityRecord struct {
	At       int64  `json:"at"`
	Domain   string `json:"domain"`
	QType    string `json:"qtype,omitempty"`
	Client   string `json:"client,omitempty"`
	Service  string `json:"service,omitempty"`
	Group    string `json:"group,omitempty"`
	Blocked  bool   `json:"blocked"`
	Category string `json:"category,omitempty"`
	// Country is the ISO code of the first public address in the answer.
	Country string `json:"country,omitempty"`
	// Rcode is the response code ("NOERROR", "NXDOMAIN", "NODATA", ...), or
	// "NONE" if no response was recorded.  Empty for records written before it
	// was tracked.
	Rcode string `json:"rcode,omitempty"`
	// Cached is true if the answer came from the cache.  Only meaningful when
	// Rcode is not empty.
	Cached bool `json:"cached,omitempty"`
	// Rule is the first matching filtering rule, and ListID its filter list
	// (0 is the custom rules).
	Rule      string  `json:"rule,omitempty"`
	ListID    int64   `json:"list_id,omitempty"`
	ElapsedMs float64 `json:"elapsed_ms,omitempty"`
}

// activityServiceAgg is the running total for one service (or the "other"
// bucket, for traffic that does not match a known service).
type activityServiceAgg struct {
	Service  string `json:"service"`
	Group    string `json:"group"`
	Requests int64  `json:"requests"`
	Blocked  int64  `json:"blocked"`
	LastSeen int64  `json:"last_seen"`
}

// activityAggregates are cumulative totals since this feature started
// recording, independent of the 30-day raw-entry retention.  Trimming old raw
// entries does not change these numbers: rebuilding them from scratch would
// need the very entries retention deletes, so they are kept and persisted on
// their own instead.
type activityAggregates struct {
	Requests     int64                          `json:"requests"`
	Blocked      int64                          `json:"blocked"`
	BlockedByCat map[string]int64               `json:"blocked_by_category"`
	Services     map[string]*activityServiceAgg `json:"services"`
	Countries    map[string]*activityCountryAgg `json:"countries"`
	StartedAt    int64                          `json:"started_at"`
}

// activityStore records query activity to a small on-disk database, grouped
// by service, with a 30-day retention on the raw entries.
type activityStore struct {
	// dir is the work directory, set when the control handlers are registered.
	dir atomic.Value

	// rev increases with every written batch, so stream clients know when to refetch.
	rev atomic.Uint64

	mu  sync.Mutex
	agg activityAggregates
	// dbMu guards db: every use takes the read lock, and compaction, which
	// replaces the file, takes the write lock.
	dbMu sync.RWMutex
	db   *bbolt.DB
	path string
	idx  *serviceIndex

	// deletedBefore is the Unix millisecond time of the last deletion.  Records
	// from before it are dropped even if they were still in a buffer or in the
	// subscription channel when the deletion ran.
	deletedBefore atomic.Int64

	// keepAgg is whether aggregates survive when the query log is cleared.
	keepAgg bool

	startOnce sync.Once
}

// activityStats is the process-wide store.
var activityStats = &activityStore{}

// serviceIndex maps domains to the blocked-service catalog entry they belong
// to, built once from [filtering.ServiceDomains].
type serviceIndex struct {
	byDomain map[string]filtering.ServiceDomain
}

func newServiceIndex() *serviceIndex {
	domains := filtering.ServiceDomains()
	idx := &serviceIndex{byDomain: make(map[string]filtering.ServiceDomain, len(domains))}
	for _, d := range domains {
		idx.byDomain[d.Domain] = d
	}

	return idx
}

// lookup finds the service for host by checking host and each of its parent
// domains, so "www.9gag.com" matches a catalog entry for "9gag.com".
func (idx *serviceIndex) lookup(host string) (service, group string) {
	host = strings.ToLower(strings.TrimSuffix(host, "."))

	for host != "" {
		if d, ok := idx.byDomain[host]; ok {
			return d.Service, d.GroupID
		}

		i := strings.IndexByte(host, '.')
		if i < 0 {
			break
		}

		host = host[i+1:]
	}

	return "", ""
}

// activityCategory classifies an entry for the summary view.  It is coarser
// than "ads" versus "trackers": that split would need each filter list's own
// category, which this store does not have yet.
func activityCategory(blocked bool, reason string) (category string) {
	if !blocked {
		return "allowed"
	}

	switch reason {
	case "FilteredSafeBrowsing":
		return "malware"
	case "FilteredParental":
		return "parental"
	case "FilteredSafeSearch":
		return "safesearch"
	case "FilteredBlockedService":
		return "blocked_service"
	case "FilteredBlackList":
		return "filter_list"
	default:
		return "other"
	}
}

// start opens the database in dir, loads saved aggregates, and launches the
// background goroutines.  It subscribes to qlog, which must not be nil.
func (s *activityStore) startFromDir(qlog querylog.QueryLog) {
	if dir, ok := s.dir.Load().(string); ok && dir != "" {
		s.start(dir, qlog)
	}
}

// replayer is implemented by a query log that can replay its stored entries.
type replayer interface {
	Replay(ctx context.Context, since, before time.Time, fn func(*querylog.Entry))
}

// backfill fills the store from the entries the query log already holds, once,
// so a new database starts with the history instead of empty.  Entries from
// before are read; newer ones arrive through the live subscription.  It
// returns how many entries were added.
func (s *activityStore) backfill(ctx context.Context, qlog querylog.QueryLog, before time.Time) (n int) {
	r, ok := qlog.(replayer)
	if !ok {
		return 0
	}

	since := before.Add(-activityRetentionDays * 24 * time.Hour)
	batch := make([]*activityRecord, 0, activityWriteBatch)

	r.Replay(ctx, since, before, func(e *querylog.Entry) {
		rec := s.record(e)
		s.applyAggregate(rec)

		batch = append(batch, rec)
		n++
		if len(batch) >= activityWriteBatch {
			s.writeBatch(batch)
			batch = batch[:0]
		}
	})

	s.writeBatch(batch)

	return n
}

func (s *activityStore) start(dir string, qlog querylog.QueryLog) {
	s.startOnce.Do(func() {
		_, statErr := os.Stat(filepath.Join(dir, activityDBName))
		fresh := errors.Is(statErr, fs.ErrNotExist)

		if err := s.open(dir); err != nil {
			// Activity tracking is a convenience feature: if the database
			// can't be opened, the rest of Sluice must keep working.
			slog.Error("opening activity database", "path", dir, "err", err)

			return
		}

		entries, _ := qlog.Subscribe()
		cutoff := time.Now()
		if fresh {
			go func() {
				n := s.backfill(context.Background(), qlog, cutoff)
				slog.Info("activity backfill from query log", "entries", n)
			}()
		}

		go s.consume(entries)
		go s.cleanupLoop()
		go s.saveLoop()
	})
}

// open opens the database in dir and loads saved aggregates and settings.
func (s *activityStore) open(dir string) (err error) {
	s.idx = newServiceIndex()
	s.keepAgg = true
	s.agg.BlockedByCat = make(map[string]int64)
	s.agg.Services = make(map[string]*activityServiceAgg)
	s.agg.Countries = make(map[string]*activityCountryAgg)
	geoCountry.setDir(assetDir(dir))
	s.agg.StartedAt = time.Now().UnixMilli()

	s.path = filepath.Join(dir, activityDBName)

	db, err := bbolt.Open(s.path, aghos.DefaultPermFile, nil)
	if err != nil {
		return err
	}
	s.db = db

	err = db.Update(func(tx *bbolt.Tx) (err error) {
		if _, err = tx.CreateBucketIfNotExists(activityBucketEntries); err != nil {
			return err
		}
		_, err = tx.CreateBucketIfNotExists(activityBucketMeta)

		return err
	})
	if err != nil {
		return err
	}

	s.loadAggregates()
	s.loadSettings()

	return nil
}

// view and update run fn on the database under the read lock, so that a
// compaction never swaps the file under a running transaction.
func (s *activityStore) view(fn func(*bbolt.Tx) error) error {
	s.dbMu.RLock()
	defer s.dbMu.RUnlock()

	if s.db == nil {
		return bbolt.ErrDatabaseNotOpen
	}

	return s.db.View(fn)
}

func (s *activityStore) update(fn func(*bbolt.Tx) error) error {
	s.dbMu.RLock()
	defer s.dbMu.RUnlock()

	if s.db == nil {
		return bbolt.ErrDatabaseNotOpen
	}

	return s.db.Update(fn)
}

// loadAggregates reads the persisted aggregates, if any.  A missing or broken
// snapshot starts from zero rather than failing.
func (s *activityStore) loadAggregates() {
	_ = s.view(func(tx *bbolt.Tx) error {
		b := tx.Bucket(activityBucketMeta).Get(activityKeyAggregates)
		if b == nil {
			return nil
		}

		var agg activityAggregates
		if err := json.Unmarshal(b, &agg); err != nil {
			return nil
		}

		s.mu.Lock()
		defer s.mu.Unlock()

		if agg.BlockedByCat != nil {
			s.agg.BlockedByCat = agg.BlockedByCat
		}
		if agg.Services != nil {
			s.agg.Services = agg.Services
		}
		if agg.Countries != nil {
			s.agg.Countries = agg.Countries
		}
		s.agg.Requests = agg.Requests
		s.agg.Blocked = agg.Blocked
		if agg.StartedAt != 0 {
			s.agg.StartedAt = agg.StartedAt
		}

		return nil
	})
}

// saveAggregates persists the current aggregates.
func (s *activityStore) saveAggregates() {
	s.mu.Lock()
	b, err := json.Marshal(s.agg)
	s.mu.Unlock()
	if err != nil {
		return
	}

	_ = s.update(func(tx *bbolt.Tx) error {
		return tx.Bucket(activityBucketMeta).Put(activityKeyAggregates, b)
	})
}

func (s *activityStore) saveLoop() {
	t := time.NewTicker(activityAggSaveInterval)
	defer t.Stop()

	for range t.C {
		s.saveAggregates()
	}
}

// consume reads entries from the query log subscription, updates the
// in-memory aggregates for each one, and writes them to disk in small
// batches.
func (s *activityStore) consume(entries <-chan *querylog.Entry) {
	batch := make([]*activityRecord, 0, activityWriteBatch)

	flush := func() {
		if len(batch) == 0 {
			return
		}

		s.writeBatch(batch)
		batch = batch[:0]
	}

	t := time.NewTicker(activityWriteDelay)
	defer t.Stop()

	for {
		select {
		case e, ok := <-entries:
			if !ok {
				flush()

				return
			}

			rec := s.record(e)
			if rec.At <= s.deletedBefore.Load() {
				continue
			}

			s.applyAggregate(rec)

			batch = append(batch, rec)
			if len(batch) >= activityWriteBatch {
				flush()
			}
		case <-t.C:
			flush()
		}
	}
}

// record converts a query log entry to a stored record, resolving its
// service from the domain.
func (s *activityStore) record(e *querylog.Entry) (rec *activityRecord) {
	domain := strings.TrimSuffix(e.Domain, ".")

	service, group := e.Service, ""
	if service == "" {
		service, group = s.idx.lookup(domain)
	}

	return &activityRecord{
		At:        e.Time.UnixMilli(),
		Domain:    domain,
		QType:     e.QType,
		Client:    e.Client,
		Service:   service,
		Group:     group,
		Blocked:   e.Blocked,
		Category:  activityCategory(e.Blocked, e.Reason),
		Country:   geoCountry.answerCountry(e.Answer),
		Rcode:     answerRcode(e.Answer, e.Blocked),
		Cached:    e.Cached,
		Rule:      e.Rule,
		ListID:    e.ListID,
		ElapsedMs: float64(e.Elapsed) / float64(time.Millisecond),
	}
}

// applyAggregate updates the in-memory totals for one record.
func (s *activityStore) applyAggregate(rec *activityRecord) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.agg.Requests++
	if rec.Blocked {
		s.agg.Blocked++
		s.agg.BlockedByCat[rec.Category]++
	}

	if rec.Country != "" {
		c := s.agg.Countries[rec.Country]
		if c == nil {
			c = &activityCountryAgg{Country: rec.Country}
			s.agg.Countries[rec.Country] = c
		}
		c.Requests++
	}

	key := rec.Service
	if key == "" {
		key = "other"
	}

	svc := s.agg.Services[key]
	if svc == nil {
		svc = &activityServiceAgg{Service: key, Group: rec.Group}
		s.agg.Services[key] = svc
	}

	svc.Requests++
	if rec.Blocked {
		svc.Blocked++
	}
	svc.LastSeen = rec.At
}

// activityKey builds an ordered key: an 8-byte big-endian timestamp, so the
// bucket is sorted by time, followed by an 8-byte sequence for uniqueness.
func activityKey(atMillis int64, seq uint64) (key []byte) {
	key = make([]byte, 16)
	binary.BigEndian.PutUint64(key[:8], uint64(atMillis))
	binary.BigEndian.PutUint64(key[8:], seq)

	return key
}

// writeBatch persists a batch of records in one transaction.
func (s *activityStore) writeBatch(batch []*activityRecord) {
	cut := s.deletedBefore.Load()
	_ = s.update(func(tx *bbolt.Tx) error {
		b := tx.Bucket(activityBucketEntries)

		for _, rec := range batch {
			if rec.At <= cut {
				continue
			}

			seq, err := b.NextSequence()
			if err != nil {
				continue
			}

			v, err := json.Marshal(rec)
			if err != nil {
				continue
			}

			_ = b.Put(activityKey(rec.At, seq), v)
		}

		return nil
	})
	s.rev.Add(1)
}

// cleanupLoop deletes entries older than [activityRetentionDays] once an
// hour.  Keys are time-ordered, so this only touches the expired prefix, not
// the whole bucket.
func (s *activityStore) cleanupLoop() {
	t := time.NewTicker(activityCleanupInterval)
	defer t.Stop()

	s.cleanup()
	for range t.C {
		s.cleanup()
	}
}

func (s *activityStore) cleanup() {
	cutoff := time.Now().Add(-s.retention()).UnixMilli()
	deleted := 0

	_ = s.update(func(tx *bbolt.Tx) error {
		b := tx.Bucket(activityBucketEntries)
		c := b.Cursor()

		var toDelete [][]byte
		for k, _ := c.First(); k != nil; k, _ = c.Next() {
			if len(k) < 8 {
				continue
			}

			at := int64(binary.BigEndian.Uint64(k[:8]))
			if at >= cutoff {
				break
			}

			toDelete = append(toDelete, append([]byte(nil), k...))
		}

		for _, k := range toDelete {
			_ = b.Delete(k)
		}
		deleted = len(toDelete)

		return nil
	})

	// Deleted rows stay in the free pages of the file until it is rewritten.
	if deleted > 0 {
		_ = s.compact()
	}
}

// --- HTTP handlers ---

// activitySummaryResp is the response of GET /control/activity/summary.
type activitySummaryResp struct {
	Requests            int64            `json:"requests"`
	Blocked             int64            `json:"blocked"`
	BlockedByCategory   map[string]int64 `json:"blocked_by_category"`
	EstimatedSavedBytes int64            `json:"estimated_saved_bytes"`
	AvgBytesPerBlock    int64            `json:"avg_bytes_per_block"`
	StartedAt           int64            `json:"started_at"`
	RetentionDays       int              `json:"retention_days"`
}

func (s *activityStore) summary() *activitySummaryResp {
	s.mu.Lock()
	defer s.mu.Unlock()

	cats := make(map[string]int64, len(s.agg.BlockedByCat))
	for k, v := range s.agg.BlockedByCat {
		cats[k] = v
	}

	return &activitySummaryResp{
		Requests:            s.agg.Requests,
		Blocked:             s.agg.Blocked,
		BlockedByCategory:   cats,
		EstimatedSavedBytes: s.agg.Blocked * activityAvgBlockedBytes,
		AvgBytesPerBlock:    activityAvgBlockedBytes,
		StartedAt:           s.agg.StartedAt,
		RetentionDays:       activityRetentionDays,
	}
}

// handleActivitySummary is the handler for the GET /control/activity/summary
// HTTP API.
func (web *webAPI) handleActivitySummary(w http.ResponseWriter, r *http.Request) {
	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, activityStats.summary())
}

// services returns every known service's aggregate, most requests first.
func (s *activityStore) services() []*activityServiceAgg {
	s.mu.Lock()
	defer s.mu.Unlock()

	out := make([]*activityServiceAgg, 0, len(s.agg.Services))
	for _, svc := range s.agg.Services {
		cp := *svc
		out = append(out, &cp)
	}

	for i := 1; i < len(out); i++ {
		for j := i; j > 0 && out[j].Requests > out[j-1].Requests; j-- {
			out[j], out[j-1] = out[j-1], out[j]
		}
	}

	return out
}

// handleActivityServices is the handler for the GET /control/activity/services
// HTTP API.
func (web *webAPI) handleActivityServices(w http.ResponseWriter, r *http.Request) {
	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, activityStats.services())
}

const activityEntriesDefaultLimit = 100
const activityEntriesMaxLimit = 500

// entries returns up to limit records for service (or every record if service
// is empty), most recent first.  before, if non-zero, limits the results to
// entries strictly older than that Unix millisecond timestamp, for paging.
func (s *activityStore) entries(service string, limit int, before int64) (recs []*activityRecord) {
	if limit <= 0 || limit > activityEntriesMaxLimit {
		limit = activityEntriesDefaultLimit
	}

	_ = s.view(func(tx *bbolt.Tx) error {
		c := tx.Bucket(activityBucketEntries).Cursor()

		var k, v []byte
		if before > 0 {
			k, v = c.Seek(activityKey(before, 0))
			k, v = c.Prev()
		} else {
			k, v = c.Last()
		}

		for ; k != nil && len(recs) < limit; k, v = c.Prev() {
			var rec activityRecord
			if err := json.Unmarshal(v, &rec); err != nil {
				continue
			}

			if service != "" {
				key := rec.Service
				if key == "" {
					key = "other"
				}
				if !strings.EqualFold(key, service) {
					continue
				}
			}

			recs = append(recs, &rec)
		}

		return nil
	})

	return recs
}

// handleActivityEntries is the handler for the GET /control/activity/entries
// HTTP API.  Query parameters: service (optional), limit (optional, default
// 100, max 500), before (optional Unix millisecond timestamp, for paging).
func (web *webAPI) handleActivityEntries(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()

	limit, _ := strconv.Atoi(q.Get("limit"))
	before, _ := strconv.ParseInt(q.Get("before"), 10, 64)

	recs := activityStats.entries(q.Get("service"), limit, before)
	if recs == nil {
		recs = []*activityRecord{}
	}

	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, recs)
}
