// Package appnet measures the network use of the applications on the computer
// that runs Sluice.  Nothing here sees other devices on the network.
package appnet

import (
	"cmp"
	"encoding/json"
	"net/netip"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/miekg/dns"
)

const (
	// tick is the interval over which the live rates are measured.
	tick = 2 * time.Second

	// keepDays is the number of days of per application totals on disk.
	keepDays = 7

	// flowIdle is how long a flow without bytes stays in the list.
	flowIdle = time.Minute

	// maxFlows and maxNames bound the memory use.
	maxFlows = 4096
	maxNames = 20000

	// maxDomains is the number of domains counted per day.
	maxDomains = 2000

	// stallAfter is how long without events before the user is told.
	stallAfter = time.Minute

	// maxConns is the number of connections in one response.
	maxConns = 300
)

// Usage is a byte count in both directions.
type Usage struct {
	Rx uint64 `json:"rx"`
	Tx uint64 `json:"tx"`
}

// App is the traffic of one application.
type App struct {
	Name  string  `json:"name"`
	Path  string  `json:"path"`
	RxBps float64 `json:"rx_bps"`
	TxBps float64 `json:"tx_bps"`
	Today Usage   `json:"today"`
	Week  Usage   `json:"week"`
	Conns int     `json:"conns"`
}

// Conn is one remote endpoint an application talks to.
type Conn struct {
	App        string `json:"app"`
	Proto      string `json:"proto"`
	RemoteIP   string `json:"remote_ip"`
	Domain     string `json:"domain"`
	RemotePort uint16 `json:"remote_port"`
	Rx         uint64 `json:"rx"`
	Tx         uint64 `json:"tx"`
	LastSeen   int64  `json:"last_seen"`
}

// Domain is the traffic exchanged with one domain today.
type Domain struct {
	Domain string `json:"domain"`
	Usage
}

// Snapshot is the current state.
type Snapshot struct {
	// Available is false if the traffic can't be measured; Reason says why.
	Available bool   `json:"available"`
	Reason    string `json:"reason"`
	Apps      []App  `json:"apps"`
	Conns     []Conn `json:"connections"`
	// Domains is today only, and holds only the addresses that were resolved
	// through Sluice.
	Domains []Domain `json:"domains"`
}

// proc identifies the program behind a process ID.
type proc struct {
	name string
	path string
}

type flowKey struct {
	proto  string
	app    string
	remote netip.AddrPort
}

type flow struct {
	seen  time.Time
	bytes Usage
}

type appState struct {
	path string
	// window holds the bytes since the last tick.
	window Usage
	rxBps  float64
	txBps  float64
}

// collector aggregates the events.  All fields after mu are protected by it.
type collector struct {
	// lookup resolves a process ID.  It is set once, before the first event.
	lookup func(pid uint32) (p proc)

	mu     sync.Mutex
	procs  map[uint32]proc
	apps   map[string]*appState
	flows  map[flowKey]*flow
	days   map[string]map[string]*Usage
	names  map[netip.Addr]string
	reason string
	on     bool
	// event is the time of the last event, or of the start.
	event time.Time

	// domains holds the totals of domainDay.
	domainDay string
	domains   map[string]*Usage

	// queries counts the names looked up, by date and application.
	queries map[string]map[string]map[string]int
}

func newCollector(lookup func(pid uint32) (p proc)) (c *collector) {
	return &collector{
		lookup:  lookup,
		domains: map[string]*Usage{},
		queries: map[string]map[string]map[string]int{},
		procs:   map[uint32]proc{},
		apps:    map[string]*appState{},
		flows:   map[flowKey]*flow{},
		days:    map[string]map[string]*Usage{},
		names:   map[netip.Addr]string{},
	}
}

var std = newCollector(lookupProc)

// ObserveAnswer remembers which name resolved to which address, so connections
// can be shown with their domain.
func ObserveAnswer(host string, answer []dns.RR) { std.observe(host, answer) }

func (c *collector) observe(host string, answer []dns.RR) {
	host = strings.TrimSuffix(host, ".")

	c.mu.Lock()
	defer c.mu.Unlock()

	for _, rr := range answer {
		var ip netip.Addr
		switch v := rr.(type) {
		case *dns.A:
			ip, _ = netip.AddrFromSlice(v.A.To4())
		case *dns.AAAA:
			ip, _ = netip.AddrFromSlice(v.AAAA.To16())
		}

		if !ip.IsValid() || ip.IsUnspecified() {
			continue
		}

		// ponytail: drop everything when full; an LRU isn't worth it here.
		if len(c.names) >= maxNames {
			clear(c.names)
		}

		c.names[ip.Unmap()] = host
	}
}

// procOf returns the cached program of pid.  c.mu must be locked.
func (c *collector) procOf(pid uint32) (p proc) {
	p, ok := c.procs[pid]
	if !ok {
		p = c.lookup(pid)
		c.procs[pid] = p
	}

	return p
}

// add counts n bytes of pid to or from remote.
func (c *collector) add(pid uint32, proto string, remote netip.AddrPort, n uint32, recv bool, now time.Time) {
	ip := remote.Addr().Unmap()
	if ip.IsLoopback() {
		return
	}

	remote = netip.AddrPortFrom(ip, remote.Port())

	c.mu.Lock()
	defer c.mu.Unlock()

	c.event = now

	p := c.procOf(pid)
	a := c.apps[p.name]
	if a == nil {
		a = &appState{path: p.path}
		c.apps[p.name] = a
	}

	date := now.Format(time.DateOnly)
	day := c.days[date]
	if day == nil {
		day = map[string]*Usage{}
		c.days[date] = day
		c.trimDays(now)
	}

	total := day[p.name]
	if total == nil {
		total = &Usage{}
		day[p.name] = total
	}

	k := flowKey{proto: proto, app: p.name, remote: remote}
	f := c.flows[k]
	if f == nil && len(c.flows) < maxFlows {
		f = &flow{}
		c.flows[k] = f
	}

	counters := []*Usage{&a.window, total}
	if d := c.domainOf(ip, date); d != nil {
		counters = append(counters, d)
	}

	if f != nil {
		f.seen = now
		counters = append(counters, &f.bytes)
	}

	for _, u := range counters {
		if recv {
			u.Rx += uint64(n)
		} else {
			u.Tx += uint64(n)
		}
	}
}

// domainOf returns today's total of the domain behind ip, or nil if the domain
// is unknown.  c.mu must be locked.
func (c *collector) domainOf(ip netip.Addr, date string) (u *Usage) {
	name := c.names[ip]
	if name == "" {
		return nil
	}

	if c.domainDay != date {
		c.domainDay = date
		clear(c.domains)
	}

	u = c.domains[name]
	if u == nil && len(c.domains) < maxDomains {
		u = &Usage{}
		c.domains[name] = u
	}

	return u
}

// trimDays removes the days older than keepDays.  c.mu must be locked.
func (c *collector) trimDays(now time.Time) {
	oldest := now.AddDate(0, 0, -(keepDays - 1)).Format(time.DateOnly)
	for date := range c.days {
		if date < oldest {
			delete(c.days, date)
		}
	}
}

// roll turns the current window into rates and forgets idle entries.  open
// holds the established connections, which stay listed even when silent.
func (c *collector) roll(now time.Time, dt time.Duration, open []openConn) {
	sec := dt.Seconds()

	c.mu.Lock()
	defer c.mu.Unlock()

	for _, a := range c.apps {
		a.rxBps = float64(a.window.Rx) / sec
		a.txBps = float64(a.window.Tx) / sec
		a.window = Usage{}
	}

	// Process IDs are reused, so the cache only lives as long as one tick.
	clear(c.procs)

	for _, o := range open {
		ip := o.remote.Addr().Unmap()
		if ip.IsLoopback() {
			continue
		}

		p := c.procOf(o.pid)
		k := flowKey{proto: "tcp", app: p.name, remote: netip.AddrPortFrom(ip, o.remote.Port())}
		if f := c.flows[k]; f != nil {
			f.seen = now
		} else if len(c.flows) < maxFlows {
			c.flows[k] = &flow{seen: now}
		}

		if c.apps[p.name] == nil {
			c.apps[p.name] = &appState{path: p.path}
		}
	}

	for k, f := range c.flows {
		if now.Sub(f.seen) > flowIdle {
			delete(c.flows, k)
		}
	}
}

// snapshot builds the response.
func (c *collector) snapshot(now time.Time) (s *Snapshot) {
	c.mu.Lock()
	defer c.mu.Unlock()

	s = &Snapshot{Available: c.on, Reason: c.reason, Apps: []App{}, Conns: []Conn{}, Domains: []Domain{}}
	if c.on && now.Sub(c.event) > stallAfter {
		s.Reason = "no network events for over a minute. Another program may hold a trace session that nobody reads; " +
			`run "logman query -ets" to find it`
	}

	apps := map[string]*App{}
	get := func(name string) (a *App) {
		if a = apps[name]; a == nil {
			a = &App{Name: name}
			if st := c.apps[name]; st != nil {
				a.Path, a.RxBps, a.TxBps = st.path, st.rxBps, st.txBps
			}

			apps[name] = a
		}

		return a
	}

	today := now.Format(time.DateOnly)
	for date, day := range c.days {
		for name, u := range day {
			a := get(name)
			a.Week.Rx += u.Rx
			a.Week.Tx += u.Tx
			if date == today {
				a.Today = *u
			}
		}
	}

	for k, f := range c.flows {
		get(k.app).Conns++
		ip := k.remote.Addr()
		s.Conns = append(s.Conns, Conn{
			App:        k.app,
			Proto:      k.proto,
			RemoteIP:   ip.String(),
			Domain:     c.names[ip],
			RemotePort: k.remote.Port(),
			Rx:         f.bytes.Rx,
			Tx:         f.bytes.Tx,
			LastSeen:   f.seen.UnixMilli(),
		})
	}

	if c.domainDay == today {
		for name, u := range c.domains {
			s.Domains = append(s.Domains, Domain{Domain: name, Usage: *u})
		}
	}

	slices.SortFunc(s.Domains, func(a, b Domain) int {
		return cmp.Or(cmp.Compare(b.Rx+b.Tx, a.Rx+a.Tx), cmp.Compare(a.Domain, b.Domain))
	})
	s.Domains = s.Domains[:min(len(s.Domains), maxConns)]

	for _, a := range apps {
		s.Apps = append(s.Apps, *a)
	}

	slices.SortFunc(s.Apps, func(a, b App) int {
		return cmp.Or(
			cmp.Compare(b.RxBps+b.TxBps, a.RxBps+a.TxBps),
			cmp.Compare(b.Today.Rx+b.Today.Tx, a.Today.Rx+a.Today.Tx),
			cmp.Compare(a.Name, b.Name),
		)
	})
	slices.SortFunc(s.Conns, func(a, b Conn) int {
		return cmp.Or(
			cmp.Compare(b.Rx+b.Tx, a.Rx+a.Tx),
			cmp.Compare(a.App, b.App),
			cmp.Compare(a.RemoteIP, b.RemoteIP),
			cmp.Compare(a.RemotePort, b.RemotePort),
		)
	})
	s.Conns = s.Conns[:min(len(s.Conns), maxConns)]

	return s
}

// savedTotals is the form of the totals on disk.
type savedTotals struct {
	Days      map[string]map[string]*Usage `json:"days"`
	Domains   map[string]*Usage            `json:"domains"`
	DomainDay string                       `json:"domain_day"`

	Queries map[string]map[string]map[string]int `json:"queries"`
}

// load reads the saved daily totals.  A missing or broken file is ignored.
func (c *collector) load(path string) {
	b, err := os.ReadFile(path)
	if err != nil {
		return
	}

	saved := savedTotals{Days: map[string]map[string]*Usage{}, Domains: map[string]*Usage{}}
	if json.Unmarshal(b, &saved) != nil || saved.Days == nil || saved.Domains == nil {
		return
	}

	c.mu.Lock()
	defer c.mu.Unlock()

	c.days, c.domainDay, c.domains = saved.Days, saved.DomainDay, saved.Domains
	if saved.Queries != nil {
		c.queries = saved.Queries
	}
	c.trimDays(time.Now())
}

// save writes the daily totals atomically.
func (c *collector) save(path string) {
	c.mu.Lock()
	b, err := json.Marshal(savedTotals{Days: c.days, DomainDay: c.domainDay, Domains: c.domains, Queries: c.queries})
	c.mu.Unlock()
	if err != nil {
		return
	}

	tmp := path + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		_ = os.Rename(tmp, path)
	}
}

// openConn is an established TCP connection.
type openConn struct {
	remote netip.AddrPort
	pid    uint32
}
