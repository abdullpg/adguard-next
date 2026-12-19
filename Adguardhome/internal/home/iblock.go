package home

// iblock.go: ekstensi iBlock (uBlock Origin bertema Sluice) dan laporan domain
// yang diblokirnya di browser.

import (
	"archive/zip"
	"bytes"
	"cmp"
	"crypto/rand"
	_ "embed"
	"encoding/json"
	"io"
	"maps"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/golibs/errors"
	"github.com/AdguardTeam/golibs/netutil"
)

// iblockZip is uBlock Origin (GPLv3) renamed to iBlock, built by
// ublock-theme/build.sh from the official release.
//
//go:embed iblock.zip
var iblockZip []byte

const (
	iblockFile       = "iblock.json"
	iblockReportPath = "/control/iblock/report"
	iblockMaxClients = 10
	iblockMaxDomains = 1000
	iblockTopDomains = 20
	iblockHours      = 24
	iblockMaxEvents  = 1000
	iblockMaxReport  = 128 << 10
)

// iblockEvent is one blocked request.  It holds no full address.
type iblockEvent struct {
	Host string `json:"host"`
	Type string `json:"type"`
	Site string `json:"site"`
	Rule string `json:"rule"`
	List string `json:"list"`
	// Client is the name of the copy which reported the event.
	Client string `json:"client,omitempty"`
	// Time is in Unix milliseconds.
	Time int64 `json:"time"`
}

// iblockClient is one downloaded copy of the extension.
type iblockClient struct {
	LastSeen time.Time      `json:"last_seen"`
	Domains  map[string]int `json:"domains"`
	// Hours counts blocks per Unix hour for the last day.
	Hours   map[int64]int `json:"hours"`
	Name    string        `json:"name"`
	User    string        `json:"user"`
	Events  []iblockEvent `json:"events"`
	Blocked int           `json:"blocked"`
}

// iblockStore keeps the clients, keyed by their secret token.
type iblockStore struct {
	mu      sync.Mutex
	path    string
	clients map[string]*iblockClient
}

var iblock = &iblockStore{clients: map[string]*iblockClient{}}

// load reads the saved clients.
func (s *iblockStore) load(dataDir string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.path = filepath.Join(dataDir, iblockFile)
	if b, err := os.ReadFile(s.path); err == nil {
		_ = json.Unmarshal(b, &s.clients)
	}
}

// saveLocked writes the clients.  s.mu must be locked.
func (s *iblockStore) saveLocked() (err error) {
	if s.path == "" {
		return nil
	}

	b, err := json.Marshal(s.clients)
	if err != nil {
		return err
	}

	return os.WriteFile(s.path, b, 0o600)
}

// add registers a new copy of the extension and returns its token.  The oldest
// copy is forgotten when there are too many.
func (s *iblockStore) add(name, user string) (token string, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if len(s.clients) >= iblockMaxClients {
		oldest := slices.MinFunc(slices.Collect(maps.Keys(s.clients)), func(a, b string) int {
			return s.clients[a].LastSeen.Compare(s.clients[b].LastSeen)
		})
		delete(s.clients, oldest)
	}

	token = rand.Text()
	s.clients[token] = &iblockClient{Name: name, User: user, LastSeen: time.Time{}, Domains: map[string]int{}}

	return token, s.saveLocked()
}

// errIblockToken is returned for a report with an unknown token.
const errIblockToken errors.Error = "unknown token"

// report adds the blocked domains of one client.
func (s *iblockStore) report(token string, events []iblockEvent, now time.Time) (err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	c, ok := s.clients[token]
	if !ok {
		return errIblockToken
	}

	if c.Domains == nil {
		c.Domains = map[string]int{}
	}

	c.LastSeen = now
	hour := now.Unix() / 3600
	if c.Hours == nil {
		c.Hours = map[int64]int{}
	}
	for h := range c.Hours {
		if h <= hour-iblockHours {
			delete(c.Hours, h)
		}
	}

	since := now.Add(-iblockHours * time.Hour).UnixMilli()
	for _, e := range events {
		if netutil.ValidateHostname(e.Host) != nil || len(e.Rule)+len(e.List)+len(e.Site)+len(e.Type) > 1024 {
			continue
		}

		// The time of the server is used if the reported one is implausible.
		if e.Time < since || e.Time > now.UnixMilli() {
			e.Time = now.UnixMilli()
		}

		e.Client = ""
		c.Events = append(c.Events, e)
		c.Blocked++
		c.Hours[hour]++
		if _, known := c.Domains[e.Host]; known || len(c.Domains) < iblockMaxDomains {
			c.Domains[e.Host]++
		}
	}

	c.Events = slices.DeleteFunc(c.Events, func(e iblockEvent) bool { return e.Time < since })
	if extra := len(c.Events) - iblockMaxEvents; extra > 0 {
		c.Events = c.Events[extra:]
	}

	return s.saveLocked()
}

// clear removes the counters but keeps the clients, so that installed copies
// keep working.
func (s *iblockStore) clear() (err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	for _, c := range s.clients {
		c.Blocked, c.Domains, c.Hours, c.Events = 0, map[string]int{}, map[int64]int{}, nil
	}

	return s.saveLocked()
}

// iblockDomain is a blocked domain and how often it was blocked.
type iblockDomain struct {
	Domain string `json:"domain"`
	Count  int    `json:"count"`
}

// iblockClientResp is the JSON representation of a client, without its token.
type iblockClientResp struct {
	LastSeen time.Time      `json:"last_seen"`
	Name     string         `json:"name"`
	User     string         `json:"user"`
	Top      []iblockDomain `json:"top"`
	// Hourly is the blocks of the last day, oldest first.
	Hourly  []int `json:"hourly"`
	Blocked int   `json:"blocked"`
}

// snapshot returns the clients which have reported at least once.
func (s *iblockStore) snapshot() (resp []iblockClientResp) {
	s.mu.Lock()
	defer s.mu.Unlock()

	resp = []iblockClientResp{}
	for _, c := range s.clients {
		if c.LastSeen.IsZero() {
			continue
		}

		top := []iblockDomain{}
		for d, n := range c.Domains {
			top = append(top, iblockDomain{Domain: d, Count: n})
		}

		slices.SortFunc(top, func(a, b iblockDomain) int {
			return cmp.Or(cmp.Compare(b.Count, a.Count), cmp.Compare(a.Domain, b.Domain))
		})

		hourly := make([]int, iblockHours)
		first := time.Now().Unix()/3600 - iblockHours + 1
		for h, n := range c.Hours {
			if i := h - first; i >= 0 && i < iblockHours {
				hourly[i] = n
			}
		}

		resp = append(resp, iblockClientResp{
			Hourly:   hourly,
			LastSeen: c.LastSeen,
			Name:     c.Name,
			User:     c.User,
			Blocked:  c.Blocked,
			Top:      top[:min(len(top), iblockTopDomains)],
		})
	}

	slices.SortFunc(resp, func(a, b iblockClientResp) int { return b.LastSeen.Compare(a.LastSeen) })

	return resp
}

// log returns the events of all clients, newest first.
func (s *iblockStore) log() (events []iblockEvent) {
	s.mu.Lock()
	defer s.mu.Unlock()

	events = []iblockEvent{}
	for _, c := range s.clients {
		for _, e := range c.Events {
			e.Client = c.Name
			events = append(events, e)
		}
	}

	slices.SortStableFunc(events, func(a, b iblockEvent) int { return cmp.Compare(b.Time, a.Time) })

	return events[:min(len(events), iblockMaxEvents)]
}

// handleIblockLog is the handler for the GET /control/iblock/log HTTP API.
func (web *webAPI) handleIblockLog(w http.ResponseWriter, r *http.Request) {
	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, iblock.log())
}

// writeIblockZip writes the extension with the settings of one copy added.
func writeIblockZip(w io.Writer, src []byte, settings any) (err error) {
	zr, err := zip.NewReader(bytes.NewReader(src), int64(len(src)))
	if err != nil {
		return err
	}

	zw := zip.NewWriter(w)
	for _, f := range zr.File {
		if err = zw.Copy(f); err != nil {
			return err
		}
	}

	f, err := zw.Create("sluice.json")
	if err != nil {
		return err
	}

	if err = json.NewEncoder(f).Encode(settings); err != nil {
		return err
	}

	return zw.Close()
}

// isLoopbackAddr returns true if a host or host:port refers to this machine.
func isLoopbackAddr(hostport string) (ok bool) {
	host, _, err := net.SplitHostPort(hostport)
	if err != nil {
		host = hostport
	}

	if host == "localhost" {
		return true
	}

	ip, err := netip.ParseAddr(host)

	return err == nil && ip.IsLoopback()
}

// handleIblockDownload is the handler for the GET /control/iblock/extension.zip
// HTTP API.
func (web *webAPI) handleIblockDownload(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	if !isLoopbackAddr(r.Host) {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "iblock: open the panel on this machine")

		return
	}

	var user string
	if u, ok := webUserFromContext(ctx); ok {
		user = string(u.Login)
	}

	token, err := iblock.add("Brave", user)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "iblock: %s", err)

		return
	}

	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="iblock.zip"`)
	err = writeIblockZip(w, iblockZip, map[string]string{"url": "http://" + r.Host, "token": token})
	if err != nil {
		web.logger.DebugContext(ctx, "sending iblock archive", "err", err)
	}
}

// handleIblockReport is the handler for the POST /control/iblock/report HTTP
// API.  It needs no session: the extension proves itself with its token.
func (web *webAPI) handleIblockReport(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	if !isLoopbackAddr(r.RemoteAddr) {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusForbidden, "iblock: reports come from this machine only")

		return
	}

	req := struct {
		Token  string        `json:"token"`
		Events []iblockEvent `json:"events"`
	}{}
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, iblockMaxReport)).Decode(&req)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "iblock: reading report: %s", err)

		return
	}

	err = iblock.report(req.Token, req.Events, time.Now())
	if errors.Is(err, errIblockToken) {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusForbidden, "iblock: %s", err)
	} else if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "iblock: %s", err)
	}
}

// handleIblockStats is the handler for the GET /control/iblock/stats HTTP API.
func (web *webAPI) handleIblockStats(w http.ResponseWriter, r *http.Request) {
	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, iblock.snapshot())
}

// handleIblockClear is the handler for the POST /control/iblock/clear HTTP API.
func (web *webAPI) handleIblockClear(w http.ResponseWriter, r *http.Request) {
	if err := iblock.clear(); err != nil {
		aghhttp.ErrorAndLog(r.Context(), web.logger, r, w, http.StatusInternalServerError, "iblock: %s", err)

		return
	}

	web.handleIblockStats(w, r)
}
