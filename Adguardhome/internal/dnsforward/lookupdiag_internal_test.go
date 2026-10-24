package dnsforward

import (
	"context"
	"net"
	"sync/atomic"
	"testing"
	"time"

	"github.com/AdguardTeam/dnsproxy/upstream"
	"github.com/miekg/dns"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// lookupFake answers from a function and tracks how many exchanges run at once.
type lookupFake struct {
	addr     string
	answer   func(q *dns.Msg) (*dns.Msg, error)
	inflight *atomic.Int32
	peak     *atomic.Int32
	delay    time.Duration
}

func (f *lookupFake) Address() string { return f.addr }
func (f *lookupFake) Close() error    { return nil }

func (f *lookupFake) Exchange(ctx context.Context, q *dns.Msg) (*dns.Msg, error) {
	if f.inflight != nil {
		n := f.inflight.Add(1)
		defer f.inflight.Add(-1)
		for {
			p := f.peak.Load()
			if n <= p || f.peak.CompareAndSwap(p, n) {
				break
			}
		}
	}

	select {
	case <-time.After(f.delay):
	case <-ctx.Done():
		return nil, ctx.Err()
	}

	return f.answer(q)
}

func aAnswer(ip string) func(q *dns.Msg) (*dns.Msg, error) {
	return func(q *dns.Msg) (*dns.Msg, error) {
		m := new(dns.Msg)
		m.SetReply(q)
		if q.Question[0].Qtype == dns.TypeA {
			m.Answer = []dns.RR{&dns.A{Hdr: dns.RR_Header{Name: q.Question[0].Name, Rrtype: dns.TypeA, Class: dns.ClassINET, Ttl: 60}, A: net.ParseIP(ip)}}
		}

		return m, nil
	}
}

func TestValidLookupName(t *testing.T) {
	for _, ok := range []string{"example.org", "a-b.c_d.example.org", "x"} {
		assert.True(t, validLookupName(ok), ok)
	}
	for _, bad := range []string{"", "1.2.3.4", "::1", "a..b", "-.", "exa mple.org", "ex$ample.org", "UPPER.org", string(make([]byte, 300))} {
		assert.False(t, validLookupName(bad), bad)
	}
}

func TestRunLookups_boundedAndOrdered(t *testing.T) {
	var inflight, peak atomic.Int32
	mk := func(addr, ip string) *lookupFake {
		return &lookupFake{addr: addr, answer: aAnswer(ip), inflight: &inflight, peak: &peak, delay: 20 * time.Millisecond}
	}
	list := []*lookupFake{mk("u1", "1.1.1.1"), mk("u2", "1.1.1.1"), mk("u3", "9.9.9.9"), mk("u4", "1.1.1.1")}

	us := make([]upstream.Upstream, len(list))
	for i, f := range list {
		us[i] = f
	}

	res := runLookups(context.Background(), "example.org", []string{"A", "AAAA", "CNAME"}, us, time.Second)

	require.Len(t, res, 12)
	assert.LessOrEqual(t, int(peak.Load()), lookupConcurrency, "never more than the limit in flight")
	assert.Equal(t, "u1", res[0].Upstream)
	assert.Equal(t, "A", res[0].QType)
	assert.Equal(t, "AAAA", res[1].QType, "stable order")
	assert.Equal(t, "NOERROR", res[0].Rcode)
	require.Len(t, res[0].Answers, 1)
	assert.Equal(t, "1.1.1.1", res[0].Answers[0].Value)

	cmp := compareLookups(res, []string{"A", "AAAA", "CNAME"})
	assert.False(t, cmp[0].Same, "u3 differs for A")
	assert.Contains(t, cmp[0].Note, "CDN")
	assert.True(t, cmp[1].Same, "no AAAA answers anywhere")
}

func TestRunLookups_timeoutIsClassified(t *testing.T) {
	slow := &lookupFake{addr: "slow", answer: aAnswer("1.1.1.1"), delay: 5 * time.Second}

	start := time.Now()
	res := runLookups(context.Background(), "example.org", []string{"A"}, []upstream.Upstream{slow}, 50*time.Millisecond)

	assert.Less(t, time.Since(start), time.Second, "gives up at the timeout")
	require.Len(t, res, 1)
	assert.Equal(t, diagFailTimeout, res[0].Error)
	assert.Empty(t, res[0].Answers)

	cmp := compareLookups(res, []string{"A"})
	assert.Equal(t, 0, cmp[0].Answered, "failed resolvers are not compared")
}
