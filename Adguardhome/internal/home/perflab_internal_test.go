package home

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestPercentile(t *testing.T) {
	v := []float64{1, 2, 3, 4, 5, 6, 7, 8, 9, 10}
	assert.Equal(t, 5.0, percentile(v, 50))
	assert.Equal(t, 10.0, percentile(v, 95))
	assert.Equal(t, 10.0, percentile(v, 99))
	assert.Equal(t, 0.0, percentile(nil, 50))
	assert.Equal(t, 1.0, percentile([]float64{1}, 1))
}

func TestSummarizePerf(t *testing.T) {
	now := time.Now()
	from := now.Add(-time.Minute)
	at := func(sec int) int64 { return now.Add(-time.Duration(sec) * time.Second).UnixMilli() }

	recs := []*activityRecord{
		{At: at(5), ElapsedMs: 10, Rcode: "NOERROR", Cached: true},
		{At: at(6), ElapsedMs: 20, Rcode: "NOERROR"},
		{At: at(7), ElapsedMs: 900, Rcode: "SERVFAIL"},
		{At: at(8), ElapsedMs: 0, Blocked: true, Rcode: "BLOCKED"},
		{At: at(9), ElapsedMs: 5, Rcode: "NXDOMAIN"},
		{At: at(500), ElapsedMs: 1}, // outside the window
		{At: at(10), ElapsedMs: 30}, // before rcode was tracked: no cache/status info
	}

	r := summarizePerf(recs, from, now)

	assert.Equal(t, 6, r.Queries)
	assert.Equal(t, 5, r.Resolved.Samples, "blocked excluded from latency")
	assert.Equal(t, 900.0, r.Resolved.Max, "a spike is visible, not averaged away")
	assert.Equal(t, 900.0, r.Resolved.P99)
	assert.Equal(t, 4, r.Cache.Known)
	assert.Equal(t, 1, r.Cache.Hits)
	assert.InDelta(t, 0.25, r.Cache.Ratio, 1e-9)
	assert.Equal(t, 1, r.Status["SERVFAIL"])
	assert.Equal(t, 1, r.Status["NXDOMAIN"])
	assert.Len(t, r.Timeline, perfBuckets)

	errs := 0
	for _, b := range r.Timeline {
		errs += b.Errors
	}
	assert.Equal(t, 1, errs, "NXDOMAIN is not an error, SERVFAIL is")
	assert.Greater(t, r.QPSPeak, 0.0)
}

func TestSummarizePerf_empty(t *testing.T) {
	now := time.Now()
	r := summarizePerf(nil, now.Add(-time.Minute), now)
	assert.Equal(t, -1.0, r.Cache.Ratio)
	assert.Zero(t, r.Resolved.Samples)
}
