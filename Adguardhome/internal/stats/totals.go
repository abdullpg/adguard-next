package stats

import (
	"sync"
	"time"
)

// totalsTTL is how long a computed [Totals] is reused.  Many streams can ask at
// once; the aggregation is shared instead of repeated for each of them.
const totalsTTL = 500 * time.Millisecond

// Totals is a cheap snapshot of the counters over the whole retention period.
type Totals struct {
	// Queries is the number of DNS queries.
	Queries uint64 `json:"queries"`

	// Blocked is the number of queries blocked by filtering.
	Blocked uint64 `json:"blocked"`

	// AvgProcessingTime is the average processing time in seconds.
	AvgProcessingTime float64 `json:"avg_processing_time"`
}

// totalsCache holds the last computed [Totals].
type totalsCache struct {
	mu   sync.Mutex
	at   time.Time
	data Totals
	ok   bool
}

// Totals returns the counters over the configured retention period.  The
// result may be up to totalsTTL old.
func (s *StatsCtx) Totals() (t Totals, ok bool) {
	c := &s.totals

	c.mu.Lock()
	defer c.mu.Unlock()

	if time.Since(c.at) < totalsTTL {
		return c.data, c.ok
	}

	s.confMu.RLock()
	hours := uint32(s.limit.Hours())
	s.confMu.RUnlock()

	resp, ok := s.getData(hours)
	c.at = time.Now()
	c.ok = ok
	if ok {
		c.data = Totals{
			Queries:           resp.NumDNSQueries,
			Blocked:           resp.NumBlockedFiltering,
			AvgProcessingTime: resp.AvgProcessingTime,
		}
	}

	return c.data, c.ok
}
