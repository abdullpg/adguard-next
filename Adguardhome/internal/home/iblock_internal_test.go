package home

import (
	"archive/zip"
	"bytes"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// hosts makes n events for each of the hosts.
func hosts(n map[string]int) (events []iblockEvent) {
	for h, c := range n {
		for range c {
			events = append(events, iblockEvent{Host: h, Type: "script"})
		}
	}

	return events
}

func TestIblockStore(t *testing.T) {
	s := &iblockStore{clients: map[string]*iblockClient{}}
	token, err := s.add("Brave", "admin")
	require.NoError(t, err)

	assert.Empty(t, s.snapshot(), "a copy which never reported is hidden")
	assert.ErrorIs(t, s.report("wrong", hosts(map[string]int{"a.com": 1}), time.Now()), errIblockToken)

	require.NoError(t, s.report(token, hosts(map[string]int{"ads.example": 3, "b.example": 1, "bad host!": 5}), time.Now()))

	got := s.snapshot()
	require.Len(t, got, 1)
	assert.Equal(t, 4, got[0].Blocked)
	assert.Equal(t, []iblockDomain{{Domain: "ads.example", Count: 3}, {Domain: "b.example", Count: 1}}, got[0].Top)
	assert.Equal(t, "admin", got[0].User)
	assert.Equal(t, 4, got[0].Hourly[iblockDayHours-1])
	assert.Equal(t, 4, got[0].Daily[iblockMaxDays-1])

	require.Len(t, s.log(), 4)
	require.Error(t, s.setConfig(iblockConfig{Days: 3}, time.Now()))
	require.NoError(t, s.setConfig(iblockConfig{Days: 1}, time.Now().Add(48*time.Hour)))
	assert.Empty(t, s.log(), "events older than the retention are dropped")
	require.NoError(t, s.report(token, hosts(map[string]int{"ads.example": 4}), time.Now()))
	assert.Equal(t, "Brave", s.log()[0].Client)

	require.NoError(t, s.clear())
	assert.Empty(t, s.log())
	assert.Zero(t, s.snapshot()[0].Blocked)
}

func TestWriteIblockZip(t *testing.T) {
	buf := &bytes.Buffer{}
	require.NoError(t, writeIblockZip(buf, iblockZip, map[string]string{"token": "t"}))

	zr, err := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	require.NoError(t, err)

	for _, name := range []string{"manifest.json", "LICENSE.txt", "js/sluice-report.js", "sluice.json"} {
		_, err = zr.Open(name)
		assert.NoError(t, err, name)
	}
}

func TestIsLoopbackAddr(t *testing.T) {
	assert.True(t, isLoopbackAddr("127.0.0.1:3000"))
	assert.True(t, isLoopbackAddr("[::1]:3000"))
	assert.True(t, isLoopbackAddr("localhost"))
	assert.False(t, isLoopbackAddr("192.168.1.2:3000"))
	assert.False(t, isLoopbackAddr("evil.example:3000"))
}

func TestLocalDay(t *testing.T) {
	midnight := time.Date(2026, 12, 20, 0, 0, 0, 0, time.Local)

	assert.EqualValues(t, 1, localDay(midnight)-localDay(midnight.Add(-time.Second)))
	assert.Equal(t, localDay(midnight), localDay(midnight.Add(23*time.Hour)))
}

func TestIblockTraffic(t *testing.T) {
	s := &iblockStore{clients: map[string]*iblockClient{}}
	token, err := s.add("a", "u")
	require.NoError(t, err)

	now := time.Now()
	require.Error(t, s.addTraffic("wrong", nil, now))
	require.NoError(t, s.addTraffic(token, map[string]iblockFlow{"a.com": {2, 100}, "bad host!": {1, 1}, "b.com": {1, -5}}, now))
	require.NoError(t, s.addTraffic(token, map[string]iblockFlow{"a.com": {1, 50}}, now))

	got := s.snapshot()
	require.Len(t, got, 1)
	assert.EqualValues(t, 150, got[0].DailyBytes[iblockMaxDays-1])
	assert.EqualValues(t, 3, got[0].DailyRequests[iblockMaxDays-1])
	assert.Equal(t, []iblockHostFlow{{Domain: "a.com", Requests: 3, Bytes: 150}}, got[0].TopBytes)
}
