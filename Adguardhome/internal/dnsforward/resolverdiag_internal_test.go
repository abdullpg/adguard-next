package dnsforward

import (
	"context"
	"syscall"
	"testing"

	"github.com/miekg/dns"
	"github.com/stretchr/testify/assert"
)

func TestEvaluateCheck(t *testing.T) {
	ipv4 := resolverChecks[0]
	dnssecFail := resolverChecks[3]

	answer := &dns.Msg{}
	answer.Rcode = dns.RcodeSuccess
	answer.Answer = []dns.RR{&dns.A{Hdr: dns.RR_Header{Name: "example.org.", Rrtype: dns.TypeA}}}

	noAnswer := &dns.Msg{}
	noAnswer.Rcode = dns.RcodeSuccess

	servfail := &dns.Msg{}
	servfail.Rcode = dns.RcodeServerFailure

	testCases := []struct {
		name   string
		check  resolverCheck
		resp   *dns.Msg
		err    error
		status string
	}{{
		name:   "answer_ok",
		check:  ipv4,
		resp:   answer,
		status: checkOK,
	}, {
		name:   "no_answer_records_fail",
		check:  ipv4,
		resp:   noAnswer,
		status: checkFail,
	}, {
		name:   "wrong_rcode_fail",
		check:  ipv4,
		resp:   servfail,
		status: checkFail,
	}, {
		name:   "transport_error_fail",
		check:  ipv4,
		err:    syscall.ECONNREFUSED,
		status: checkFail,
	}, {
		name:   "dnssec_validated_is_ok",
		check:  dnssecFail,
		resp:   servfail,
		status: checkOK,
	}, {
		name:   "dnssec_not_validated_warns",
		check:  dnssecFail,
		resp:   answer,
		status: checkWarn,
	}}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			got := evaluateCheck(tc.check, tc.resp, tc.err)
			assert.Equal(t, tc.status, got.Status, got.Detail)
		})
	}
}

// scriptedUpstream answers each check with a fixed response.
type scriptedUpstream struct {
	fakeUpstream
}

// Exchange implements the [upstream.Upstream] interface for *scriptedUpstream.
func (u *scriptedUpstream) Exchange(_ context.Context, req *dns.Msg) (*dns.Msg, error) {
	resp := &dns.Msg{}
	resp.SetReply(req)
	resp.Rcode = dns.RcodeSuccess
	if req.Question[0].Name == "sigfail.verteiltesysteme.net." {
		resp.Rcode = dns.RcodeServerFailure
	}

	if req.Question[0].Qtype == dns.TypeA && req.Question[0].Name == "example.org." {
		resp.Answer = []dns.RR{&dns.A{Hdr: dns.RR_Header{Name: "example.org.", Rrtype: dns.TypeA}}}
	}

	if req.Question[0].Qtype == dns.TypeA && req.Question[0].Name == "sigok.verteiltesysteme.net." {
		resp.Answer = []dns.RR{&dns.A{Hdr: dns.RR_Header{Name: "sigok.verteiltesysteme.net.", Rrtype: dns.TypeA}}}
	}

	return resp, nil
}

func TestRunResolverChecks(t *testing.T) {
	got := runResolverChecks(context.Background(), &scriptedUpstream{})

	if assert.Len(t, got, len(resolverChecks)) {
		for _, r := range got {
			assert.NotEqual(t, checkFail, r.Status, "%s: %s", r.Name, r.Detail)
		}
	}

}
