package dnsforward

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/dnsproxy/upstream"
	"github.com/miekg/dns"
)

// Statuses of a resolver check.
const (
	checkOK   = "ok"
	checkWarn = "warn"
	checkFail = "fail"
)

// resolverCheck describes one check of the resolver.
type resolverCheck struct {
	// name identifies the check in the response.
	name string

	// qname and qtype are the question of the check.
	qname string
	qtype uint16

	// wantRcode is the response code that means the check passed.  For the
	// DNSSEC validation check a SERVFAIL is the expected outcome.
	wantRcode int

	// wantAnswer tells if a passing check needs at least one answer record.
	wantAnswer bool

	// onWrongRcode is the status when the response code is not wantRcode.  It
	// is checkWarn for a check that only informs.
	onWrongRcode string

	// hint explains the check to the user.
	hint string
}

// resolverCheckResult is the outcome of one check.
type resolverCheckResult struct {
	// Name is the name of the check.
	Name string `json:"name"`

	// Status is checkOK, checkWarn, or checkFail.
	Status string `json:"status"`

	// Detail explains the status.
	Detail string `json:"detail"`
}

// resolverDiagRequest is the body of POST /control/diagnostics/resolver.
type resolverDiagRequest struct {
	// Upstream is the resolver to check, in any form that
	// upstream.AddressToUpstream accepts.
	Upstream string `json:"upstream"`
}

// resolverDiagResp is the response of POST /control/diagnostics/resolver.
type resolverDiagResp struct {
	// Upstream is the resolver that was checked.
	Upstream string `json:"upstream"`

	// Checks are the outcomes, in the order of the checks.
	Checks []resolverCheckResult `json:"checks"`
}

// resolverChecks are the checks that every resolver runs.
var resolverChecks = []resolverCheck{{
	name:         "ipv4_answer",
	qname:        "example.org.",
	qtype:        dns.TypeA,
	wantRcode:    dns.RcodeSuccess,
	wantAnswer:   true,
	onWrongRcode: checkFail,
	hint:         "IPv4 queries are answered",
}, {
	name:         "ipv6_answer",
	qname:        "example.org.",
	qtype:        dns.TypeAAAA,
	wantRcode:    dns.RcodeSuccess,
	wantAnswer:   false,
	onWrongRcode: checkWarn,
	hint:         "IPv6 queries are answered (no data is still a success)",
}, {
	name:         "dnssec_valid_answer",
	qname:        "sigok.verteiltesysteme.net.",
	qtype:        dns.TypeA,
	wantRcode:    dns.RcodeSuccess,
	wantAnswer:   true,
	onWrongRcode: checkFail,
	hint:         "a correctly signed name resolves",
}, {
	name:         "dnssec_validation",
	qname:        "sigfail.verteiltesysteme.net.",
	qtype:        dns.TypeA,
	wantRcode:    dns.RcodeServerFailure,
	wantAnswer:   false,
	onWrongRcode: checkWarn,
	hint:         "a badly signed name is refused, so the resolver validates DNSSEC",
}}

// evaluateCheck turns the response of a check into its outcome.  A transport
// error is always a failure of the check, and its class is in the detail.
func evaluateCheck(c resolverCheck, resp *dns.Msg, err error) (res resolverCheckResult) {
	res = resolverCheckResult{Name: c.name}

	if err != nil {
		res.Status = checkFail
		res.Detail = fmt.Sprintf("no response (%s): %s", classifyDiagError(err), err)

		return res
	}

	if resp.Rcode != c.wantRcode {
		res.Status = c.onWrongRcode
		res.Detail = fmt.Sprintf("got %s, want %s",
			dns.RcodeToString[resp.Rcode], dns.RcodeToString[c.wantRcode])

		return res
	}

	if c.wantAnswer && len(resp.Answer) == 0 {
		res.Status = checkFail
		res.Detail = "no answer records"

		return res
	}

	res.Status = checkOK
	res.Detail = c.hint

	return res
}

// runResolverChecks runs every check against u.
func runResolverChecks(ctx context.Context, u upstream.Upstream) (results []resolverCheckResult) {
	for _, c := range resolverChecks {
		q := &dns.Msg{}
		q.SetQuestion(c.qname, c.qtype)

		resp, err := u.Exchange(ctx, q)
		results = append(results, evaluateCheck(c, resp, err))
	}

	return results
}

// handleResolverDiagnostics is the handler for the POST
// /control/diagnostics/resolver HTTP API.  It runs the resolver checks against
// one upstream.  It shares the rate limit of the upstream diagnostics.
func (s *Server) handleResolverDiagnostics(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	s.initDiagHistory()

	req := &resolverDiagRequest{}
	err := json.NewDecoder(r.Body).Decode(req)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusBadRequest, "reading req: %s", err)

		return
	}

	if req.Upstream == "" {
		aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusBadRequest, "upstream is empty")

		return
	}

	if !s.diagHistory.allow() {
		aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusTooManyRequests,
			"too many diagnostics requests, try again later")

		return
	}

	opts := &upstream.Options{
		Logger:     s.logger,
		Timeout:    s.conf.UpstreamTimeout,
		PreferIPv6: s.conf.BootstrapPreferIPv6,
	}

	var boots []*upstream.UpstreamResolver
	opts.Bootstrap, boots, err = newBootstrap(s.conf.BootstrapDNS, s.etcHosts, opts)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusInternalServerError,
			"parsing bootstrap servers: %s", err)

		return
	}
	defer closeBoots(ctx, s.logger, boots)

	u, err := upstream.AddressToUpstream(req.Upstream, opts)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, s.logger, r, w, http.StatusBadRequest, "parsing upstream: %s", err)

		return
	}
	defer func() { _ = u.Close() }()

	aghhttp.WriteJSONResponseOK(ctx, s.logger, w, r, resolverDiagResp{
		Upstream: u.Address(),
		Checks:   runResolverChecks(ctx, u),
	})
}
