package dnsforward

import (
	"context"
	"encoding/json"
	"net/http"
	"net/netip"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/dnsproxy/upstream"
	"github.com/miekg/dns"
)

const (
	// lookupMaxUpstreams bounds how many resolvers one request compares.
	lookupMaxUpstreams = 4

	// lookupConcurrency is how many exchanges run at the same time.
	lookupConcurrency = 4

	// lookupExchangeTimeout bounds one exchange, whatever the configured
	// upstream timeout is.
	lookupExchangeTimeout = 5 * time.Second

	// lookupTotalTimeout bounds the whole request.
	lookupTotalTimeout = 15 * time.Second

	// lookupMaxBody bounds the request body.
	lookupMaxBody = 8 << 10
)

// lookupQTypes are the only record types the command center asks for.
var lookupQTypes = map[string]uint16{
	"A":     dns.TypeA,
	"AAAA":  dns.TypeAAAA,
	"CNAME": dns.TypeCNAME,
}

// lookupRequest is the body of POST /control/diagnostics/lookup.
type lookupRequest struct {
	// Name is the host name to look up.
	Name string `json:"name"`

	// QTypes are the record types to ask for.  Empty means A, AAAA and CNAME.
	QTypes []string `json:"qtypes"`

	// Upstreams are the resolvers to compare.  Empty means the configured ones.
	Upstreams []string `json:"upstreams"`
}

// lookupAnswer is one record of an answer.
type lookupAnswer struct {
	Type  string `json:"type"`
	TTL   uint32 `json:"ttl"`
	Value string `json:"value"`
}

// lookupResult is the outcome of one question to one resolver.
type lookupResult struct {
	Upstream string         `json:"upstream"`
	QType    string         `json:"qtype"`
	Rcode    string         `json:"rcode,omitempty"`
	Answers  []lookupAnswer `json:"answers"`
	Elapsed  float64        `json:"elapsed_ms"`
	// Error is the failure class (timeout, refused, tls_error, error) when
	// there was no response.
	Error string `json:"error,omitempty"`
}

// lookupComparison says whether the resolvers returned the same values for one
// record type.
type lookupComparison struct {
	QType string `json:"qtype"`
	// Same is true if every resolver that answered returned the same set.
	Same bool `json:"same"`
	// Answered is how many resolvers returned a response.
	Answered int `json:"answered"`
	// Note explains a difference.  Different answers are often normal, for
	// example with CDNs and geographic load balancing.
	Note string `json:"note,omitempty"`
}

// lookupResp is the response of POST /control/diagnostics/lookup.
type lookupResp struct {
	Name       string             `json:"name"`
	Results    []lookupResult     `json:"results"`
	Comparison []lookupComparison `json:"comparison"`
}

// validLookupName reports whether s is a host name that may be queried.  IP
// addresses are rejected, because this tool does not do reverse lookups.
func validLookupName(s string) bool {
	if s == "" || len(s) > 253 {
		return false
	}

	if _, err := netip.ParseAddr(s); err == nil {
		return false
	}

	for _, label := range strings.Split(s, ".") {
		if label == "" || len(label) > 63 {
			return false
		}

		for _, r := range label {
			ok := r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-' || r == '_'
			if !ok {
				return false
			}
		}
	}

	return true
}

// answersOf extracts the records the tool shows.
func answersOf(msg *dns.Msg) (out []lookupAnswer) {
	out = []lookupAnswer{}
	for _, rr := range msg.Answer {
		h := rr.Header()
		switch v := rr.(type) {
		case *dns.A:
			out = append(out, lookupAnswer{Type: "A", TTL: h.Ttl, Value: v.A.String()})
		case *dns.AAAA:
			out = append(out, lookupAnswer{Type: "AAAA", TTL: h.Ttl, Value: v.AAAA.String()})
		case *dns.CNAME:
			out = append(out, lookupAnswer{Type: "CNAME", TTL: h.Ttl, Value: strings.TrimSuffix(v.Target, ".")})
		}
	}

	return out
}

// compareLookups builds the per-type comparison of the results.
func compareLookups(results []lookupResult, qtypes []string) (out []lookupComparison) {
	out = []lookupComparison{}
	for _, qt := range qtypes {
		var sets []string
		for _, r := range results {
			if r.QType != qt || r.Error != "" {
				continue
			}

			vals := make([]string, 0, len(r.Answers))
			for _, a := range r.Answers {
				vals = append(vals, a.Type+" "+a.Value)
			}
			sort.Strings(vals)
			sets = append(sets, strings.Join(vals, ","))
		}

		c := lookupComparison{QType: qt, Answered: len(sets), Same: true}
		for _, s := range sets[min(1, len(sets)):] {
			if s != sets[0] {
				c.Same = false
			}
		}

		if !c.Same {
			c.Note = "The resolvers returned different records. That is normal for CDNs and geographic load balancing, but can also point to filtering, caching, or a resolver that is out of date."
		}

		out = append(out, c)
	}

	return out
}

// runLookups asks every upstream for every type, with at most lookupConcurrency
// exchanges in flight.  Results keep a stable order.
func runLookups(
	ctx context.Context,
	name string,
	qtypes []string,
	ups []upstream.Upstream,
	timeout time.Duration,
) (results []lookupResult) {
	type job struct {
		idx int
		u   upstream.Upstream
		qt  string
	}

	var jobs []job
	for _, u := range ups {
		for _, qt := range qtypes {
			jobs = append(jobs, job{idx: len(jobs), u: u, qt: qt})
		}
	}

	results = make([]lookupResult, len(jobs))
	sem := make(chan struct{}, lookupConcurrency)
	var wg sync.WaitGroup

	for _, j := range jobs {
		wg.Add(1)
		sem <- struct{}{}

		go func() {
			defer wg.Done()
			defer func() { <-sem }()

			res := lookupResult{Upstream: j.u.Address(), QType: j.qt, Answers: []lookupAnswer{}}

			exCtx, cancel := context.WithTimeout(ctx, timeout)
			defer cancel()

			q := &dns.Msg{}
			q.SetQuestion(dns.Fqdn(name), lookupQTypes[j.qt])

			start := time.Now()
			resp, err := j.u.Exchange(exCtx, q)
			res.Elapsed = float64(time.Since(start)) / float64(time.Millisecond)

			if err != nil {
				res.Error = classifyDiagError(err)
			} else {
				res.Rcode = dns.RcodeToString[resp.Rcode]
				res.Answers = answersOf(resp)
			}

			results[j.idx] = res
		}()
	}

	wg.Wait()

	return results
}

// handleLookupDiagnostics is the handler for the POST
// /control/diagnostics/lookup HTTP API.  It only asks questions: it never
// changes the configuration.  It shares the rate limit of the other
// diagnostics.
func (s *Server) handleLookupDiagnostics(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	s.initDiagHistory()

	req := &lookupRequest{}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, lookupMaxBody)).Decode(req); err != nil {
		aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusBadRequest, "reading req: %s", err)

		return
	}

	name := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(req.Name), "."))
	if !validLookupName(name) {
		aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusBadRequest, "name is not a valid host name")

		return
	}

	qtypes := make([]string, 0, 3)
	seen := map[string]bool{}
	for _, qt := range req.QTypes {
		qt = strings.ToUpper(strings.TrimSpace(qt))
		if _, ok := lookupQTypes[qt]; !ok {
			aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusBadRequest, "unsupported record type %q", qt)

			return
		}
		if !seen[qt] {
			seen[qt] = true
			qtypes = append(qtypes, qt)
		}
	}
	if len(qtypes) == 0 {
		qtypes = []string{"A", "AAAA", "CNAME"}
	}

	addrs := req.Upstreams
	if len(addrs) == 0 {
		addrs = s.conf.UpstreamDNS
	}

	var cleaned []string
	for _, a := range addrs {
		a = strings.TrimSpace(a)
		if a == "" || strings.HasPrefix(a, "#") || strings.HasPrefix(a, "[/") || len(a) > 255 {
			continue
		}
		cleaned = append(cleaned, a)
	}
	if len(cleaned) == 0 || len(cleaned) > lookupMaxUpstreams {
		aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusBadRequest,
			"give between 1 and %d resolvers", lookupMaxUpstreams)

		return
	}

	if !s.diagHistory.allow() {
		aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusTooManyRequests,
			"too many diagnostics requests, try again later")

		return
	}

	timeout := lookupExchangeTimeout
	if t := s.conf.UpstreamTimeout; t > 0 && t < timeout {
		timeout = t
	}

	opts := &upstream.Options{
		Logger:     s.logger,
		Timeout:    timeout,
		PreferIPv6: s.conf.BootstrapPreferIPv6,
	}

	var boots []*upstream.UpstreamResolver
	var err error
	opts.Bootstrap, boots, err = newBootstrap(s.conf.BootstrapDNS, s.etcHosts, opts)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusInternalServerError,
			"parsing bootstrap servers: %s", err)

		return
	}
	defer closeBoots(ctx, s.logger, boots)

	ups := make([]upstream.Upstream, 0, len(cleaned))
	for _, a := range cleaned {
		u, uerr := upstream.AddressToUpstream(a, opts)
		if uerr != nil {
			aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusBadRequest, "parsing upstream %q: %s", a, uerr)

			return
		}
		defer func() { _ = u.Close() }()

		ups = append(ups, u)
	}

	runCtx, cancel := context.WithTimeout(ctx, lookupTotalTimeout)
	defer cancel()

	results := runLookups(runCtx, name, qtypes, ups, timeout)

	aghhttp.WriteJSONResponseOK(ctx, s.logger, w, r, lookupResp{
		Name:       name,
		Results:    results,
		Comparison: compareLookups(results, qtypes),
	})
}
