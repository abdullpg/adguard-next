package appnet

import (
	"net"
	"strings"
	"time"

	"github.com/miekg/dns"
)

// maxAppDomains is the number of names kept per application and day.
const maxAppDomains = 300

// AppQueries is the names one application looked up in the last keepDays days.
type AppQueries struct {
	Name    string
	Domains map[string]int
}

// queried counts a DNS lookup made by pid.
func (c *collector) queried(pid uint32, host string, now time.Time) {
	host = strings.ToLower(strings.TrimSuffix(host, "."))
	if !strings.Contains(host, ".") || net.ParseIP(host) != nil {
		return
	}

	c.mu.Lock()
	defer c.mu.Unlock()

	date := now.Format(time.DateOnly)
	day := c.queries[date]
	if day == nil {
		day = map[string]map[string]int{}
		c.queries[date] = day

		oldest := now.AddDate(0, 0, -(keepDays - 1)).Format(time.DateOnly)
		for d := range c.queries {
			if d < oldest {
				delete(c.queries, d)
			}
		}
	}

	name := c.procOf(pid).name
	app := day[name]
	if app == nil {
		app = map[string]int{}
		day[name] = app
	}

	if _, ok := app[host]; ok || len(app) < maxAppDomains {
		app[host]++
	}
}

// resolved remembers the addresses in the result of a Windows lookup, which
// looks like "1.2.3.4;::1;type:  5 alias.example.com;".
func (c *collector) resolved(host, results string) {
	var rrs []dns.RR
	for _, s := range strings.Split(results, ";") {
		ip := net.ParseIP(strings.TrimSpace(s))
		if ip == nil || ip.IsLoopback() {
			continue
		}

		if v4 := ip.To4(); v4 != nil {
			rrs = append(rrs, &dns.A{A: v4})
		} else {
			rrs = append(rrs, &dns.AAAA{AAAA: ip})
		}
	}

	c.observe(host, rrs)
}

// Queries returns the names each application looked up.
func Queries() (apps []AppQueries) { return std.appQueries() }

func (c *collector) appQueries() (apps []AppQueries) {
	c.mu.Lock()
	defer c.mu.Unlock()

	byName := map[string]map[string]int{}
	for _, day := range c.queries {
		for name, domains := range day {
			sum := byName[name]
			if sum == nil {
				sum = map[string]int{}
				byName[name] = sum
			}

			for d, n := range domains {
				sum[d] += n
			}
		}
	}

	for name, domains := range byName {
		apps = append(apps, AppQueries{Name: name, Domains: domains})
	}

	return apps
}
