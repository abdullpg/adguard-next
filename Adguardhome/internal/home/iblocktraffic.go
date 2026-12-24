package home

// iblocktraffic.go: ukuran unduhan peramban per domain, dilaporkan iBlock.
// Yang disimpan hanya nama domain, jumlah permintaan, dan byte.

import (
	"cmp"
	"slices"
	"time"
)

const (
	// iblockMaxHosts limits the domains kept per day; the rest are summed
	// under iblockOtherHost.
	iblockMaxHosts  = 200
	iblockOtherHost = "other"
	// iblockMaxFlow is the largest believable number in one report.
	iblockMaxFlow = 1 << 40
)

// iblockFlow is the number of requests and of response bytes.
type iblockFlow [2]int64

// iblockHostFlow is the traffic of one domain.
type iblockHostFlow struct {
	Domain   string `json:"domain"`
	Requests int64  `json:"requests"`
	Bytes    int64  `json:"bytes"`
}

// addTraffic adds the traffic of one client to the current day.
func (s *iblockStore) addTraffic(token string, traffic map[string]iblockFlow, now time.Time) (err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	c, ok := s.clients[token]
	if !ok {
		return errIblockToken
	}

	c.LastSeen = now
	today := localDay(now)
	if c.Traffic == nil {
		c.Traffic = map[int64]map[string]iblockFlow{}
	}

	if c.Traffic[today] == nil {
		c.Traffic[today] = map[string]iblockFlow{}
	}

	hosts := c.Traffic[today]
	for host, f := range traffic {
		if !isReportedHost(host) || f[0] < 0 || f[1] < 0 || f[0] > iblockMaxFlow || f[1] > iblockMaxFlow {
			continue
		}

		if _, known := hosts[host]; !known && len(hosts) >= iblockMaxHosts {
			host = iblockOtherHost
		}

		sum := hosts[host]
		hosts[host] = iblockFlow{sum[0] + f[0], sum[1] + f[1]}
	}

	s.pruneLocked(c, now)

	if time.Since(s.saved) < iblockSaveEvery {
		return nil
	}

	return s.saveLocked()
}

// trafficOf returns the daily bytes and requests of c, oldest first, and the
// domains with the most bytes.
func trafficOf(c *iblockClient, now time.Time) (bytes, requests []int64, top []iblockHostFlow) {
	bytes, requests = make([]int64, iblockMaxDays), make([]int64, iblockMaxDays)
	sums := map[string]iblockFlow{}
	today := localDay(now)
	for day, hosts := range c.Traffic {
		age := today - day
		if age < 0 || age >= iblockMaxDays {
			continue
		}

		for host, f := range hosts {
			requests[iblockMaxDays-1-age] += f[0]
			bytes[iblockMaxDays-1-age] += f[1]
			sum := sums[host]
			sums[host] = iblockFlow{sum[0] + f[0], sum[1] + f[1]}
		}
	}

	top = []iblockHostFlow{}
	for host, f := range sums {
		top = append(top, iblockHostFlow{Domain: host, Requests: f[0], Bytes: f[1]})
	}

	slices.SortFunc(top, func(a, b iblockHostFlow) int {
		return cmp.Or(cmp.Compare(b.Bytes, a.Bytes), cmp.Compare(a.Domain, b.Domain))
	})

	return bytes, requests, top[:min(len(top), iblockTopDomains)]
}
