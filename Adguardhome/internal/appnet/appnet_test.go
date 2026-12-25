package appnet

import (
	"net"
	"net/netip"
	"path/filepath"
	"testing"
	"time"

	"github.com/miekg/dns"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCollector(t *testing.T) {
	c := newCollector(func(_ uint32) (p proc) { return proc{name: "app.exe"} })
	now := time.Now()
	remote := netip.MustParseAddrPort("93.184.216.34:443")

	c.observe("example.com.", []dns.RR{&dns.A{A: net.ParseIP("93.184.216.34")}})
	c.add(10, "tcp", remote, 4000, true, now)
	c.add(11, "tcp", remote, 1000, false, now)
	c.add(10, "tcp", netip.MustParseAddrPort("127.0.0.1:53"), 999, true, now)
	c.roll(now, 2*time.Second, nil)

	s := c.snapshot(now)
	require.Len(t, s.Apps, 1)
	require.Len(t, s.Conns, 1)

	a := s.Apps[0]
	assert.Equal(t, 2000.0, a.RxBps)
	assert.Equal(t, 500.0, a.TxBps)
	assert.Equal(t, Usage{Rx: 4000, Tx: 1000}, a.Today)
	assert.Equal(t, 1, a.Conns)
	assert.Equal(t, "example.com", s.Conns[0].Domain)

	require.Len(t, s.Domains, 1)
	assert.Equal(t, Domain{Domain: "example.com", Usage: Usage{Rx: 4000, Tx: 1000}}, s.Domains[0])

	// The totals survive a restart.
	path := filepath.Join(t.TempDir(), "totals.json")
	c.save(path)
	restored := newCollector(c.lookup)
	restored.load(path)
	assert.Equal(t, a.Week, restored.snapshot(now).Apps[0].Week)

	// A silent trace is reported.
	c.on = true
	assert.Empty(t, c.snapshot(now).Reason)
	assert.NotEmpty(t, c.snapshot(now.Add(2*stallAfter)).Reason)

	// Idle flows disappear, established connections stay.
	open := []openConn{{remote: netip.MustParseAddrPort("1.2.3.4:443"), pid: 10}}
	c.roll(now.Add(2*flowIdle), 2*time.Second, open)
	s = c.snapshot(now)
	require.Len(t, s.Conns, 1)
	assert.Equal(t, "1.2.3.4", s.Conns[0].RemoteIP)
	assert.Zero(t, s.Apps[0].RxBps)
}
