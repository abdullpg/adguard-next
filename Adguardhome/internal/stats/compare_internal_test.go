package stats

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBuildCompare(t *testing.T) {
	prev := &StatsResp{
		NumDNSQueries:       100,
		NumBlockedFiltering: 10,
		AvgProcessingTime:   0.02,
		TopBlocked:          []topAddrs{{"old-tracker.example": 6}, {"shared.example": 4}},
	}
	cur := &StatsResp{
		NumDNSQueries:       150,
		NumBlockedFiltering: 30,
		AvgProcessingTime:   0.03,
		TopBlocked:          []topAddrs{{"new-tracker.example": 20}, {"shared.example": 10}},
	}

	got := buildCompare(prev, cur)

	assert.Equal(t, uint64(150), got.Current.DNSQueries)
	assert.Equal(t, uint64(100), got.Previous.DNSQueries)
	assert.InDelta(t, 20.0, got.Current.BlockRatePct, 1e-9)
	assert.InDelta(t, 10.0, got.Previous.BlockRatePct, 1e-9)

	assert.InDelta(t, 50.0, got.Delta.DNSQueriesPct, 1e-9)
	assert.InDelta(t, 200.0, got.Delta.BlockedPct, 1e-9)
	assert.InDelta(t, 10.0, got.Delta.BlockRatePoints, 1e-9)

	assert.Equal(t, []string{"new-tracker.example"}, got.Delta.NewBlockedDomains)
	assert.Equal(t, []string{"old-tracker.example"}, got.Delta.GoneBlockedDomains)
	assert.Equal(t, []string{"new-tracker.example", "shared.example"}, got.Current.TopBlocked)
}

func TestBuildCompare_emptyWindows(t *testing.T) {
	got := buildCompare(&StatsResp{}, &StatsResp{})

	assert.InDelta(t, 0.0, got.Delta.DNSQueriesPct, 1e-9, "no division by zero")
	assert.InDelta(t, 0.0, got.Delta.BlockedPct, 1e-9)
	require.NotNil(t, got.Delta.NewBlockedDomains, "lists must be arrays, not null")
	assert.Empty(t, got.Delta.NewBlockedDomains)
	assert.Empty(t, got.Delta.GoneBlockedDomains)
}

func TestFlattenTop_sumsAndOrders(t *testing.T) {
	names, counts := flattenTop([]topAddrs{{"a": 1}, {"b": 5}, {"a": 4}})

	assert.Equal(t, []string{"a", "b"}, names)
	assert.Equal(t, uint64(5), counts["a"])
}
