package home

import (
	"cmp"
	"net/http"
	"slices"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/AdGuardHome/internal/appnet"
	"github.com/miekg/dns"
)

type reportCount struct {
	Name    string `json:"name"`
	Queries int    `json:"queries"`
	Blocked int    `json:"blocked"`
}

type reportWeek struct {
	Queries int `json:"queries"`
	Blocked int `json:"blocked"`
}

type reportApp struct {
	Name string `json:"name"`
	// Score is the percentage of the names which the blocklists don't block.
	Score    int           `json:"score"`
	Domains  int           `json:"domains"`
	Trackers []reportCount `json:"trackers"`
}

type privacyReport struct {
	Week       reportWeek    `json:"week"`
	Previous   reportWeek    `json:"previous"`
	Days       []reportWeek  `json:"days"`
	TopBlocked []reportCount `json:"top_blocked"`
	Devices    []reportCount `json:"devices"`
	Apps       []reportApp   `json:"apps"`
}

// topCounts returns the n entries with the most queries.
func topCounts(m map[string]*reportCount, n int) (top []reportCount) {
	top = []reportCount{}
	for _, c := range m {
		top = append(top, *c)
	}

	slices.SortFunc(top, func(a, b reportCount) int {
		return cmp.Or(cmp.Compare(b.Queries, a.Queries), cmp.Compare(a.Name, b.Name))
	})

	return top[:min(n, len(top))]
}

// buildPrivacyReport summarizes the last two weeks of queries and the lookups
// of the applications.  blocked reports whether the lists block a name.
func buildPrivacyReport(
	recs []*activityRecord,
	apps []appnet.AppQueries,
	blocked func(host string) bool,
	now time.Time,
) (rep *privacyReport) {
	const week = 7 * 24 * time.Hour

	rep = &privacyReport{Days: make([]reportWeek, 7), Apps: []reportApp{}}
	domains, devices := map[string]*reportCount{}, map[string]*reportCount{}
	bump := func(m map[string]*reportCount, name string, isBlocked bool) {
		c := m[name]
		if c == nil {
			c = &reportCount{Name: name}
			m[name] = c
		}

		c.Queries++
		if isBlocked {
			c.Blocked++
		}
	}

	for _, r := range recs {
		age := now.Sub(time.UnixMilli(r.At))
		if age < 0 || age >= 2*week {
			continue
		}

		w := &rep.Week
		if age >= week {
			w = &rep.Previous
		}

		w.Queries++
		if r.Blocked {
			w.Blocked++
		}

		if age >= week {
			continue
		}

		// Oldest first, so that today is the last one.
		day := &rep.Days[6-int(age/(24*time.Hour))]
		day.Queries++
		if r.Blocked {
			day.Blocked++
			bump(domains, r.Domain, true)
		}

		bump(devices, r.Client, r.Blocked)
	}

	rep.TopBlocked, rep.Devices = topCounts(domains, 10), topCounts(devices, 10)

	for _, a := range apps {
		trackers := map[string]*reportCount{}
		for host, n := range a.Domains {
			if blocked(host) {
				trackers[host] = &reportCount{Name: host, Queries: n, Blocked: n}
			}
		}

		rep.Apps = append(rep.Apps, reportApp{
			Name:     a.Name,
			Score:    100 - 100*len(trackers)/max(1, len(a.Domains)),
			Domains:  len(a.Domains),
			Trackers: topCounts(trackers, 20),
		})
	}

	slices.SortFunc(rep.Apps, func(a, b reportApp) int {
		return cmp.Or(cmp.Compare(a.Score, b.Score), cmp.Compare(b.Domains, a.Domains), cmp.Compare(a.Name, b.Name))
	})

	return rep
}

// handlePrivacyReport is the handler for the GET /control/privacy/report HTTP
// API.
func (web *webAPI) handlePrivacyReport(w http.ResponseWriter, r *http.Request) {
	setts := globalContext.filters.Settings()
	setts.FilteringEnabled, setts.ProtectionEnabled = true, true

	seen := map[string]bool{}
	blocked := func(host string) (ok bool) {
		ok, known := seen[host]
		if !known {
			res, err := globalContext.filters.CheckHost(host, dns.TypeA, setts)
			ok = err == nil && res.IsFiltered
			seen[host] = ok
		}

		return ok
	}

	now := time.Now()
	recs := activityStats.since(now.Add(-14 * 24 * time.Hour).UnixMilli())
	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, buildPrivacyReport(recs, appnet.Queries(), blocked, now))
}
