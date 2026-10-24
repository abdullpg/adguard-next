package home

import (
	"bytes"
	"os"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newPrivacyStore(t *testing.T) *activityStore {
	t.Helper()

	s := &activityStore{}
	require.NoError(t, s.open(t.TempDir()))
	t.Cleanup(func() {
		s.dbMu.Lock()
		defer s.dbMu.Unlock()
		if s.db != nil {
			_ = s.db.Close()
		}
	})

	return s
}

func put(s *activityStore, at time.Time, domain, client string) {
	rec := &activityRecord{At: at.UnixMilli(), Domain: domain, Client: client, Service: "svc", Country: "NL"}
	s.applyAggregate(rec)
	s.writeBatch([]*activityRecord{rec})
}

func countEntries(t *testing.T, s *activityStore) int {
	t.Helper()

	return s.privacy().Entries
}

func rawFile(t *testing.T, s *activityStore) []byte {
	t.Helper()
	b, err := os.ReadFile(s.path)
	require.NoError(t, err)

	return b
}

func withRetention(t *testing.T, d time.Duration) {
	t.Helper()
	old := retentionLimit
	retentionLimit = func() time.Duration { return d }
	t.Cleanup(func() { retentionLimit = old })
}

func TestActivityRetention_followsQueryLog(t *testing.T) {
	s := newPrivacyStore(t)
	now := time.Now()

	put(s, now.Add(-48*time.Hour), "old.example", "a")
	put(s, now.Add(-10*time.Hour), "recent.example", "a")

	// Query log keeps one day: the two day old entry must go, the other stay.
	withRetention(t, 24*time.Hour)
	assert.Equal(t, 24*time.Hour, s.retention())
	s.cleanup()

	assert.Equal(t, 1, countEntries(t, s))
	assert.NotContains(t, string(rawFile(t, s)), "old.example", "expired data is gone from the file, not just unindexed")
	assert.Contains(t, string(rawFile(t, s)), "recent.example")
}

func TestActivityRetention_neverLongerThanThirtyDays(t *testing.T) {
	s := newPrivacyStore(t)

	withRetention(t, 90*24*time.Hour)
	assert.Equal(t, 30*24*time.Hour, s.retention())

	withRetention(t, 0)
	assert.Equal(t, 30*24*time.Hour, s.retention(), "unknown log retention falls back to the cap")
}

func TestActivityDelete_removesEverythingFromTheFile(t *testing.T) {
	s := newPrivacyStore(t)
	now := time.Now().Add(-time.Minute)

	put(s, now, "secret-sentinel-4711.example", "192.168.1.55")
	require.Contains(t, string(rawFile(t, s)), "secret-sentinel-4711.example", "sanity: the data is in the file before deleting")

	require.NoError(t, s.deleteEntries(false))

	assert.Zero(t, countEntries(t, s))
	raw := rawFile(t, s)
	assert.False(t, bytes.Contains(raw, []byte("secret-sentinel-4711.example")), "domain remains in the file")
	assert.False(t, bytes.Contains(raw, []byte("192.168.1.55")), "client address remains in the file")

	_, err := os.Stat(s.path + ".old")
	assert.True(t, os.IsNotExist(err), "the old file is removed")

	// The store keeps working after the file was replaced.
	put(s, time.Now().Add(time.Minute), "after.example", "b")
	assert.Equal(t, 1, countEntries(t, s))
}

func TestActivityDelete_dropsRecordsStillInABuffer(t *testing.T) {
	s := newPrivacyStore(t)

	buffered := &activityRecord{At: time.Now().Add(-time.Second).UnixMilli(), Domain: "buffered.example", Client: "a"}
	require.NoError(t, s.deleteEntries(false))

	// This record was captured before the deletion but written after it.
	s.writeBatch([]*activityRecord{buffered})
	assert.Zero(t, countEntries(t, s))

	s.writeBatch([]*activityRecord{{At: time.Now().Add(time.Minute).UnixMilli(), Domain: "new.example"}})
	assert.Equal(t, 1, countEntries(t, s), "records from after the deletion are kept")
}

func TestActivityAggregates_followTheSetting(t *testing.T) {
	s := newPrivacyStore(t)
	now := time.Now().Add(-time.Minute)

	put(s, now, "a.example", "a")
	require.Equal(t, int64(1), s.agg.Requests)

	// Default: totals are kept when the log is cleared.
	s.onQueryLogCleared()
	assert.Zero(t, countEntries(t, s))
	assert.Equal(t, int64(1), s.agg.Requests)

	// Chosen: totals go too.
	require.NoError(t, s.setKeepAggregates(false))
	put(s, time.Now().Add(time.Second), "b.example", "a")
	s.onQueryLogCleared()
	assert.Zero(t, s.agg.Requests)
	assert.Empty(t, s.agg.Services)
	assert.Empty(t, s.agg.Countries)

	// The setting survives a restart.
	dir := s.path[:len(s.path)-len(activityDBName)]
	s.dbMu.Lock()
	require.NoError(t, s.db.Close())
	s.db = nil
	s.dbMu.Unlock()

	again := &activityStore{}
	require.NoError(t, again.open(dir))
	defer func() { _ = again.db.Close() }()
	assert.False(t, again.keepAgg)
}

func TestActivityDeleteAll_resetsTotals(t *testing.T) {
	s := newPrivacyStore(t)
	put(s, time.Now().Add(-time.Minute), "a.example", "a")

	require.NoError(t, s.deleteEntries(true))

	assert.Zero(t, s.agg.Requests)
	assert.Empty(t, s.agg.Services)
}

func TestActivityAnonymize(t *testing.T) {
	s := newPrivacyStore(t)
	now := time.Now().Add(-time.Minute)

	put(s, now, "a.example", "192.168.1.55")
	put(s, now.Add(time.Second), "b.example", "fe80::1234:5678:9abc:def0")
	put(s, now.Add(2*time.Second), "c.example", "tv-livingroom")

	p := s.privacy()
	require.Equal(t, 2, p.UnmaskedClients)

	changed, err := s.anonymizeClients()
	require.NoError(t, err)
	assert.Equal(t, 2, changed)

	raw := rawFile(t, s)
	assert.False(t, bytes.Contains(raw, []byte("192.168.1.55")), "the full address remains in the file")
	assert.False(t, bytes.Contains(raw, []byte("9abc:def0")))
	assert.Contains(t, string(raw), "192.168.0.0")
	assert.Contains(t, string(raw), "tv-livingroom", "client IDs are not addresses and are left alone")
	assert.Zero(t, s.privacy().UnmaskedClients)

	changed, err = s.anonymizeClients()
	require.NoError(t, err)
	assert.Zero(t, changed, "idempotent")
}

func TestMaskClient(t *testing.T) {
	assert.Equal(t, "192.168.0.0", maskClient("192.168.1.55"))
	assert.Equal(t, "10.1.0.0", maskClient("10.1.2.3"))
	assert.Equal(t, "my-phone", maskClient("my-phone"))
	assert.Equal(t, "", maskClient(""))
}
