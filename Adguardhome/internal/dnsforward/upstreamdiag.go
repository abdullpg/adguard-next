package dnsforward

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"math"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"syscall"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/AdGuardHome/internal/aghrenameio"
	"github.com/AdguardTeam/dnsproxy/upstream"
	"github.com/miekg/dns"
	"golang.org/x/time/rate"
)

// DiagHistoryFileName is the name of the file, inside the query log directory,
// in which the upstream diagnostics history is kept.
const DiagHistoryFileName = "upstream_diagnostics.json"

// Failure classes reported by upstream diagnostics.  They are stable strings
// that clients may rely on.
const (
	diagFailTimeout = "timeout"
	diagFailRefused = "refused"
	diagFailTLS     = "tls"
	diagFailOther   = "other"
)

// Limits for the upstream diagnostics.
const (
	// diagMaxAttempts is the largest number of probes in one request.
	diagMaxAttempts = 20

	// diagHistorySize is the number of recent reports kept.
	diagHistorySize = 50

	// diagQueryName is the name that every probe asks for.  The name is fixed
	// so that the probes measure the resolver and not the query.
	diagQueryName = "example.org."

	// diagRefill is the time it takes to regain one request token.  At most
	// diagBurst requests may be made back to back.
	diagRefill = 5 * time.Second
	diagBurst  = 5
)

// upstreamDiagRequest is the body of POST /control/diagnostics/upstream.
type upstreamDiagRequest struct {
	// Upstream is the address of the resolver to probe, in any form that
	// upstream.AddressToUpstream accepts.
	Upstream string `json:"upstream"`

	// Attempts is the number of probes.  It must be between 1 and
	// diagMaxAttempts.
	Attempts int `json:"attempts"`
}

// upstreamDiagReport is one diagnostics result.  Latencies are in milliseconds
// and are computed from successful probes only.
type upstreamDiagReport struct {
	// Time is when the probing finished.
	Time time.Time `json:"time"`

	// Upstream is the address as it was probed.
	Upstream string `json:"upstream"`

	// Attempts is the number of probes that were sent.
	Attempts int `json:"attempts"`

	// Answered is the number of probes that got any DNS response, including
	// NXDOMAIN and SERVFAIL.
	Answered int `json:"answered"`

	// Failures counts the probes that got no response, by failure class.
	Failures map[string]int `json:"failures"`

	// MedianMs is the median latency of answered probes.  It is 0 when there
	// are no answered probes.
	MedianMs float64 `json:"median_ms"`

	// P95Ms is the 95th percentile latency of answered probes.  It is 0 when
	// there are no answered probes.
	P95Ms float64 `json:"p95_ms"`
}

// diagHistory is a bounded, concurrency-safe list of recent reports, optionally
// kept in a file so that it survives a restart.  The zero value is ready to use
// without a file and without a limiter.
type diagHistory struct {
	// logger is used to report problems with the file.  It may be nil only if
	// path is empty.
	logger *slog.Logger

	// limiter limits how often diagnostics may be run.  It may be nil, which
	// means no limit.
	limiter *rate.Limiter

	// path is the file in which the reports are kept.  It is empty if the
	// reports are kept in memory only.
	path string

	// mu protects reports and the file.
	mu      sync.Mutex
	reports []upstreamDiagReport
}

// allow reports whether one more diagnostics run may start now.
func (h *diagHistory) allow() (ok bool) {
	return h.limiter == nil || h.limiter.Allow()
}

// load reads the reports from the file, if there is one.  A missing or invalid
// file leaves the history empty and is logged.
func (h *diagHistory) load() {
	if h.path == "" {
		return
	}

	b, err := os.ReadFile(h.path)
	if errors.Is(err, fs.ErrNotExist) {
		return
	} else if err != nil {
		h.warn("reading upstream diagnostics history", err)

		return
	}

	var reports []upstreamDiagReport
	err = json.Unmarshal(b, &reports)
	if err != nil {
		h.warn("parsing upstream diagnostics history", err)

		return
	}

	h.reports = trimReports(reports)
}

// add appends r, drops the oldest reports beyond diagHistorySize, and saves
// the file if there is one.  A failure to save is logged and does not fail the
// probing.
func (h *diagHistory) add(r upstreamDiagReport) {
	h.mu.Lock()
	defer h.mu.Unlock()

	h.reports = trimReports(append(h.reports, r))

	if h.path == "" {
		return
	}

	err := h.save()
	if err != nil {
		h.warn("saving upstream diagnostics history", err)
	}
}

// save writes the reports to the file atomically.  h.mu must be held.
func (h *diagHistory) save() (err error) {
	b, err := json.Marshal(h.reports)
	if err != nil {
		return fmt.Errorf("marshaling reports: %w", err)
	}

	err = os.MkdirAll(filepath.Dir(h.path), 0o700)
	if err != nil {
		return fmt.Errorf("creating directory: %w", err)
	}

	f, err := aghrenameio.NewPendingFile(h.path, 0o600)
	if err != nil {
		return fmt.Errorf("creating pending file: %w", err)
	}
	defer func() { err = aghrenameio.WithDeferredCleanup(err, f) }()

	_, err = f.Write(b)
	if err != nil {
		return fmt.Errorf("writing pending file: %w", err)
	}

	// The deferred call finalizes the file with CloseReplace, see
	// [aghrenameio.WithDeferredCleanup].
	return nil
}

// list returns a copy of the reports, oldest first.
func (h *diagHistory) list() (reports []upstreamDiagReport) {
	h.mu.Lock()
	defer h.mu.Unlock()

	return slices.Clone(h.reports)
}

// warn logs a problem with the history file.  It does nothing if h.logger is
// nil.
func (h *diagHistory) warn(msg string, err error) {
	if h.logger != nil {
		h.logger.Warn(msg, "err", err)
	}
}

// trimReports returns the last diagHistorySize reports of rs.
func trimReports(rs []upstreamDiagReport) (trimmed []upstreamDiagReport) {
	if len(rs) > diagHistorySize {
		return rs[len(rs)-diagHistorySize:]
	}

	return rs
}

// initDiagHistory prepares the history, the limiter, and the file of the server.
// It is safe to call it more than once.
func (s *Server) initDiagHistory() {
	s.diagOnce.Do(func() {
		h := &s.diagHistory
		h.logger = s.logger
		h.limiter = rate.NewLimiter(rate.Every(diagRefill), diagBurst)
		h.path = s.diagHistoryPath
		h.load()
	})
}

// classifyDiagError maps a probe error to one of the failure classes.
func classifyDiagError(err error) (class string) {
	var (
		netErr    net.Error
		certErr   *tls.CertificateVerificationError
		unknownCA x509.UnknownAuthorityError
		hostErr   x509.HostnameError
		recHdrErr tls.RecordHeaderError
	)

	switch {
	case err == nil:
		return ""
	case errors.Is(err, context.DeadlineExceeded):
		return diagFailTimeout
	case errors.As(err, &netErr) && netErr.Timeout():
		return diagFailTimeout
	case errors.Is(err, syscall.ECONNREFUSED):
		return diagFailRefused
	case errors.As(err, &certErr),
		errors.As(err, &unknownCA),
		errors.As(err, &hostErr),
		errors.As(err, &recHdrErr):
		return diagFailTLS
	default:
		return diagFailOther
	}
}

// percentile returns the p-th percentile of sorted values using the nearest-rank
// method.  It returns 0 for an empty slice.  sorted must be sorted ascending.
func percentile(sorted []float64, p float64) (v float64) {
	if len(sorted) == 0 {
		return 0
	}

	rank := int(math.Ceil(p / 100 * float64(len(sorted))))
	rank = max(1, min(rank, len(sorted)))

	return sorted[rank-1]
}

// probeUpstream sends attempts copies of query to u and summarizes the results.
// A cancelled ctx stops the probing.  The cancelled probes are not counted,
// because the caller went away and that says nothing about the upstream.  The
// returned report has Upstream set to u.Address() and Time set to the current
// time.
func probeUpstream(
	ctx context.Context,
	u upstream.Upstream,
	query *dns.Msg,
	attempts int,
) (r upstreamDiagReport) {
	r = upstreamDiagReport{
		Upstream: u.Address(),
		Failures: map[string]int{},
	}

	var latencies []float64
	for range attempts {
		if ctx.Err() != nil {
			break
		}

		r.Attempts++
		start := time.Now()
		_, err := u.Exchange(ctx, query.Copy())
		elapsed := float64(time.Since(start).Microseconds()) / 1000
		if err != nil {
			r.Failures[classifyDiagError(err)]++

			continue
		}

		r.Answered++
		latencies = append(latencies, elapsed)
	}

	slices.Sort(latencies)
	r.MedianMs = percentile(latencies, 50)
	r.P95Ms = percentile(latencies, 95)
	r.Time = time.Now()

	if len(r.Failures) == 0 {
		r.Failures = nil
	}

	return r
}

// handleUpstreamDiagnostics is the handler for the POST
// /control/diagnostics/upstream HTTP API.  It probes one upstream repeatedly
// and returns the summary.  The report is also kept in the history.  Requests
// are limited to a burst of diagBurst, refilled one per diagRefill.
func (s *Server) handleUpstreamDiagnostics(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	s.initDiagHistory()

	req := &upstreamDiagRequest{}
	err := json.NewDecoder(r.Body).Decode(req)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusBadRequest, "reading req: %s", err)

		return
	}

	if req.Upstream == "" {
		aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusBadRequest, "upstream is empty")

		return
	}

	if req.Attempts < 1 || req.Attempts > diagMaxAttempts {
		aghhttp.ErrorAndLog(
			ctx,
			s.logger,
			r,
			w,
			http.StatusBadRequest,
			"attempts must be between 1 and %d, got %d",
			diagMaxAttempts,
			req.Attempts,
		)

		return
	}

	if !s.diagHistory.allow() {
		aghhttp.ErrorAndLog(
			ctx,
			s.logger,
			r,
			w,
			http.StatusTooManyRequests,
			"too many diagnostics requests, try again later",
		)

		return
	}

	opts := &upstream.Options{
		Logger:     s.logger,
		Timeout:    s.conf.UpstreamTimeout,
		PreferIPv6: s.conf.BootstrapPreferIPv6,
	}

	// Use the configured bootstrap servers, so that hostnames of DoH and DoT
	// upstreams are resolved the same way as in normal operation.
	var boots []*upstream.UpstreamResolver
	opts.Bootstrap, boots, err = newBootstrap(s.conf.BootstrapDNS, s.etcHosts, opts)
	if err != nil {
		aghhttp.ErrorAndLog(
			ctx,
			s.logger,
			r,
			w,
			http.StatusInternalServerError,
			"parsing bootstrap servers: %s",
			err,
		)

		return
	}
	defer closeBoots(ctx, s.logger, boots)

	u, err := upstream.AddressToUpstream(req.Upstream, opts)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusBadRequest, "parsing upstream: %s", err)

		return
	}
	defer func() { _ = u.Close() }()

	query := &dns.Msg{}
	query.SetQuestion(dns.Fqdn(diagQueryName), dns.TypeA)

	report := probeUpstream(ctx, u, query, req.Attempts)
	s.diagHistory.add(report)

	aghhttp.WriteJSONResponseOK(ctx, s.logger, w, r, report)
}

// handleUpstreamDiagnosticsHistory is the handler for the GET
// /control/diagnostics/upstream/history HTTP API.
func (s *Server) handleUpstreamDiagnosticsHistory(w http.ResponseWriter, r *http.Request) {
	s.initDiagHistory()

	aghhttp.WriteJSONResponseOK(r.Context(), s.logger, w, r, s.diagHistory.list())
}
