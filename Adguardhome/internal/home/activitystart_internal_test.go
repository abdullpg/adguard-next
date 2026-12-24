package home

import (
	"context"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/querylog"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type subOnlyLog struct{ querylog.QueryLog }

func (subOnlyLog) Subscribe() (entries <-chan *querylog.Entry, unsubscribe func()) {
	return make(chan *querylog.Entry), func() {}
}

func TestActivityStore_startFromDir(t *testing.T) {
	dir := t.TempDir()

	s := &activityStore{}
	t.Cleanup(func() {
		if s.db != nil {
			assert.NoError(t, s.db.Close())
		}
	})
	s.startFromDir(subOnlyLog{})
	_, err := os.Stat(filepath.Join(dir, activityDBName))
	assert.Error(t, err, "no directory registered: must not start")

	s.dir.Store(dir)
	s.startFromDir(subOnlyLog{})
	_, err = os.Stat(filepath.Join(dir, activityDBName))
	require.NoError(t, err)
}

type replayLog struct {
	subOnlyLog
	entries []*querylog.Entry
	calls   atomic.Int32
}

func (r *replayLog) Replay(_ context.Context, since, before time.Time, fn func(*querylog.Entry)) {
	r.calls.Add(1)
	for _, e := range r.entries {
		if !e.Time.Before(since) && e.Time.Before(before) {
			fn(e)
		}
	}
}

func TestActivityStore_backfill(t *testing.T) {
	now := time.Now()
	log := &replayLog{entries: []*querylog.Entry{
		{Time: now.Add(-time.Hour), Domain: "ads.example.net.", QType: "A", Client: "c1", Blocked: true, Reason: "FilteredBlackList"},
		{Time: now.Add(-2 * time.Hour), Domain: "ok.example.org.", QType: "A", Client: "c1"},
		{Time: now.Add(-40 * 24 * time.Hour), Domain: "old.example.org.", QType: "A", Client: "c1"},
		{Time: now.Add(time.Hour), Domain: "future.example.org.", QType: "A", Client: "c1"},
	}}

	s := &activityStore{}
	require.NoError(t, s.open(t.TempDir()))
	t.Cleanup(func() { assert.NoError(t, s.db.Close()) })

	n := s.backfill(context.Background(), log, now)
	assert.Equal(t, 2, n, "only entries inside the retention window and before the cutoff")

	s.mu.Lock()
	defer s.mu.Unlock()
	assert.Equal(t, int64(2), s.agg.Requests)
	assert.Equal(t, int64(1), s.agg.Blocked)
}

func TestActivityStore_start_backfillsOnlyNewDatabase(t *testing.T) {
	dir := t.TempDir()
	log := &replayLog{}

	first := &activityStore{}
	first.dir.Store(dir)
	first.startFromDir(log)
	require.Eventually(t, func() bool { return log.calls.Load() == 1 }, time.Second, 10*time.Millisecond)

	// bbolt locks the file, so the first store must release it, as a restart would.
	require.NoError(t, first.db.Close())

	second := &activityStore{}
	second.dir.Store(dir)
	second.startFromDir(log)
	t.Cleanup(func() { assert.NoError(t, second.db.Close()) })
	time.Sleep(100 * time.Millisecond)
	assert.Equal(t, int32(1), log.calls.Load(), "an existing database is not backfilled again")
}
