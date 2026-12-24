package home

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTrafficSnapshot_live(t *testing.T) {
	now := time.Now()
	up := func(at time.Time, rx uint64) byteSample {
		return byteSample{at: at, upName: "eth", upOK: true, upRx: rx}
	}

	s := &trafficSampler{bytes: []byteSample{up(now.Add(-5*time.Second), 0), up(now, 500)}}
	s.pushLive(up(now, 500))
	s.pushLive(up(now.Add(time.Second), 2500))

	got := s.snapshot()

	assert.InDelta(t, 2000, got.Current.UpRxBps, 0.1, "the current rate is that of the last second")
	assert.Equal(t, uint64(2500), got.Totals.UpRx)
	require.Len(t, got.History, 1)
	assert.InDelta(t, 100, got.History[0].UpRxBps, 0.1)
}

func TestIblockReport_hosts(t *testing.T) {
	now := time.Now()
	s := &iblockStore{clients: map[string]*iblockClient{"t": {}}, saved: now}
	events := []iblockEvent{
		{Host: "a_b.example"},
		{Host: "203.0.113.7"},
		{Host: "[2001:db8::1]"},
		{Host: "not a host"},
	}

	require.NoError(t, s.report("t", events, now))

	assert.Equal(t, 3, s.clients["t"].Blocked)
	assert.Equal(t, 3, s.snapshot()[0].Recent)
}
