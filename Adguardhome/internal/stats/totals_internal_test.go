package stats

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestStatsCtx_Totals_cached(t *testing.T) {
	s := &StatsCtx{}
	s.totals.at = time.Now()
	s.totals.data = Totals{Queries: 7}
	s.totals.ok = true

	got, ok := s.Totals()
	assert.True(t, ok)
	assert.Equal(t, uint64(7), got.Queries)
}
