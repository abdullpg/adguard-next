package home

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTrafficSnapshot_accuracy(t *testing.T) {
	now := time.Now()
	up := func(at time.Time, rx uint64) byteSample {
		return byteSample{at: at, upName: "eth", upOK: true, upRx: rx}
	}

	s := &trafficSampler{
		bytes: []byteSample{
			up(now.Add(-3*time.Hour), 0),
			up(now.Add(-3*time.Hour+5*time.Second), 10),
			// Sluice was off, or the machine slept, between these two.
			up(now.Add(-5*time.Second), 1000),
			up(now, 1500),
		},
		warp: []warpSample{{at: now.Add(-time.Hour), latencyMs: 1136}},
	}

	got := s.snapshot()

	require.Len(t, got.History, 1, "old samples and the gap are not traffic of the last hour")
	assert.InDelta(t, 100, got.History[0].UpRxBps, 0.1)
	assert.Nil(t, got.Warp, "a tunnel that is down has no current latency")
	for _, a := range got.Alerts {
		assert.NotContains(t, a, "1136")
	}
}

func TestTrafficSnapshot_oneWarpAlert(t *testing.T) {
	s := &trafficSampler{problems: []string{"WARP is installed but not connected."}}

	n := 0
	for _, a := range s.snapshot().Alerts {
		if strings.Contains(a, "WARP") {
			n++
		}
	}

	assert.Equal(t, 1, n)
}

func TestIblockReport_hourOfEvent(t *testing.T) {
	now := time.Now()
	then := now.Add(-3 * time.Hour)
	s := &iblockStore{clients: map[string]*iblockClient{"t": {}}, saved: now}

	require.NoError(t, s.report("t", []iblockEvent{{Host: "a.example", Time: then.UnixMilli()}}, now))

	assert.Equal(t, 1, s.clients["t"].Hours[then.Unix()/3600])
}
