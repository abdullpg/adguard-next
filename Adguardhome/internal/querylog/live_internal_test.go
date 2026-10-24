package querylog

import (
	"context"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghnet"
	"github.com/AdguardTeam/AdGuardHome/internal/filtering"
	"github.com/AdguardTeam/golibs/testutil"
	"github.com/AdguardTeam/golibs/timeutil"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// newTestLiveQueryLog returns an enabled in-memory query log without file
// writes, so that adding many entries does not start background flushes.
func newTestLiveQueryLog(tb testing.TB) (l *queryLog) {
	tb.Helper()

	l, err := newQueryLog(Config{
		Logger:      testLogger,
		Enabled:     true,
		LiveStream:  true,
		FileEnabled: false,
		RotationIvl: timeutil.Day,
		MemSize:     1000,
		BaseDir:     tb.TempDir(),
		Anonymizer:  aghnet.NewIPMut(nil),
	})
	require.NoError(tb, err)

	return l
}

func TestQueryLog_notify_delivers(t *testing.T) {
	l := newTestLiveQueryLog(t)

	sub, unsubscribe := l.subscribe()
	defer unsubscribe()

	addTestEntry(l, testDomainBlocked, testAnswerIPv4, testClientIPv4, filtering.FilteredBlockList)

	select {
	case entry := <-sub.entries:
		assert.Equal(t, testDomainBlocked, entry.QHost)
	case <-time.After(testTimeout):
		t.Fatal("timed out waiting for the entry")
	}
}

func TestQueryLog_notify_noSubscribers(t *testing.T) {
	l := newTestLiveQueryLog(t)

	addTestEntry(l, testDomainNotFound, testAnswerIPv4, testClientIPv4, filtering.NotFilteredNotFound)

	assert.Equal(t, int64(0), l.subsLen.Load())
}

func TestQueryLog_notify_dropsWhenFull(t *testing.T) {
	l := newTestLiveQueryLog(t)

	sub, unsubscribe := l.subscribe()
	defer unsubscribe()

	const extra = 5
	for range liveBufferSize + extra {
		addTestEntry(l, testDomainNotFound, testAnswerIPv4, testClientIPv4, filtering.NotFilteredNotFound)
	}

	assert.Len(t, sub.entries, liveBufferSize)
	assert.Equal(t, uint64(extra), sub.dropped.Load())
}

func TestQueryLog_unsubscribe(t *testing.T) {
	l := newTestLiveQueryLog(t)

	sub, unsubscribe := l.subscribe()
	assert.Equal(t, int64(1), l.subsLen.Load())

	unsubscribe()
	assert.Equal(t, int64(0), l.subsLen.Load())

	addTestEntry(l, testDomainNotFound, testAnswerIPv4, testClientIPv4, filtering.NotFilteredNotFound)
	assert.Empty(t, sub.entries)
}

// syncWriter is an [http.ResponseWriter] that is safe for concurrent reads of
// the response while a handler is still writing to it.
type syncWriter struct {
	mu     sync.Mutex
	header http.Header
	code   int
	body   strings.Builder
}

// newSyncWriter returns a new *syncWriter.
func newSyncWriter() (w *syncWriter) {
	return &syncWriter{header: http.Header{}}
}

// Header implements the [http.ResponseWriter] interface for *syncWriter.
func (w *syncWriter) Header() (h http.Header) {
	return w.header
}

// WriteHeader implements the [http.ResponseWriter] interface for *syncWriter.
func (w *syncWriter) WriteHeader(code int) {
	w.mu.Lock()
	defer w.mu.Unlock()

	w.code = code
}

// Write implements the [http.ResponseWriter] interface for *syncWriter.
func (w *syncWriter) Write(b []byte) (n int, err error) {
	w.mu.Lock()
	defer w.mu.Unlock()

	return w.body.Write(b)
}

// Flush implements the [http.Flusher] interface for *syncWriter.  It has
// nothing to flush because the body is kept in memory.
func (w *syncWriter) Flush() {}

// snapshot returns the current body, safe for concurrent use.
func (w *syncWriter) snapshot() (body string) {
	w.mu.Lock()
	defer w.mu.Unlock()

	return w.body.String()
}

// runStream runs the stream handler for ctx in a goroutine and returns the
// recorder and a channel that is closed when the handler returns.
func runStream(
	tb testing.TB,
	ctx context.Context,
	l *queryLog,
) (w *syncWriter, done chan struct{}) {
	tb.Helper()

	req := httptest.NewRequestWithContext(ctx, http.MethodGet, "/control/querylog/stream", nil)
	w = newSyncWriter()
	done = make(chan struct{})

	go func() {
		defer close(done)

		l.handleQueryLogStream(w, req)
	}()

	return w, done
}

func TestQueryLog_handleQueryLogStream(t *testing.T) {
	l := newTestLiveQueryLog(t)

	ctx, cancel := context.WithCancel(testutil.ContextWithTimeout(t, testTimeout))
	defer cancel()

	w, done := runStream(t, ctx, l)

	require.Eventually(t, func() bool {
		return l.subsLen.Load() == 1
	}, testTimeout, time.Millisecond)

	addTestEntry(l, testDomainBlocked, testAnswerIPv4, testClientIPv4, filtering.FilteredBlockList)

	require.Eventually(t, func() bool {
		return strings.Contains(w.snapshot(), testDomainBlocked)
	}, testTimeout, time.Millisecond)

	cancel()

	select {
	case <-done:
	case <-time.After(testTimeout):
		t.Fatal("stream handler did not return after cancel")
	}

	w.mu.Lock()
	assert.Equal(t, http.StatusOK, w.code)
	assert.Equal(t, "text/event-stream", w.header.Get("Content-Type"))
	w.mu.Unlock()
	assert.Contains(t, w.snapshot(), "event: entry\n")
	assert.Equal(t, int64(0), l.subsLen.Load(), "subscriber must be removed")
}

func TestQueryLog_handleQueryLogStream_disabled(t *testing.T) {
	l := newTestLiveQueryLog(t)

	l.confMu.Lock()
	l.conf.Enabled = false
	l.confMu.Unlock()

	ctx := testutil.ContextWithTimeout(t, testTimeout)
	req := httptest.NewRequestWithContext(ctx, http.MethodGet, "/control/querylog/stream", nil)
	w := httptest.NewRecorder()

	l.handleQueryLogStream(w, req)

	assert.Equal(t, http.StatusConflict, w.Code)
}

func TestQueryLog_Shutdown_endsStream(t *testing.T) {
	l := newTestLiveQueryLog(t)

	ctx := testutil.ContextWithTimeout(t, testTimeout)
	_, done := runStream(t, ctx, l)

	require.Eventually(t, func() bool {
		return l.subsLen.Load() == 1
	}, testTimeout, time.Millisecond)

	require.NoError(t, l.Shutdown(ctx))

	select {
	case <-done:
	case <-time.After(testTimeout):
		t.Fatal("stream handler did not return after shutdown")
	}
}

// BenchmarkQueryLog_Add_live measures adding entries with and without a live
// subscriber.  The subscriber drains its channel so that the benchmark measures
// the fan-out cost, not the drop path.
func BenchmarkQueryLog_Add_live(b *testing.B) {
	for _, subscribers := range []int{0, 1} {
		b.Run(map[int]string{0: "no_subscribers", 1: "one_subscriber"}[subscribers], func(b *testing.B) {
			l := newTestLiveQueryLog(b)

			for range subscribers {
				sub, unsubscribe := l.subscribe()
				b.Cleanup(unsubscribe)

				go func() {
					for range sub.entries {
					}
				}()
			}

			b.ReportAllocs()
			b.ResetTimer()

			for range b.N {
				addTestEntry(l, testDomainNotFound, testAnswerIPv4, testClientIPv4, filtering.NotFilteredNotFound)
			}
		})
	}
}

// registrarSpy records the paths that are registered.
type registrarSpy struct {
	paths []string
}

// Register implements the [aghhttp.Registrar] interface for *registrarSpy.
func (r *registrarSpy) Register(_, path string, _ http.HandlerFunc) {
	r.paths = append(r.paths, path)
}

func TestQueryLog_initWeb_liveStreamGate(t *testing.T) {
	const streamPath = "/control/querylog/stream"

	testCases := []struct {
		name       string
		liveStream bool
		want       bool
	}{{
		name:       "disabled",
		liveStream: false,
		want:       false,
	}, {
		name:       "enabled",
		liveStream: true,
		want:       true,
	}}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			spy := &registrarSpy{}
			l, err := newQueryLog(Config{
				Logger:      testLogger,
				Enabled:     true,
				LiveStream:  tc.liveStream,
				RotationIvl: timeutil.Day,
				MemSize:     100,
				BaseDir:     t.TempDir(),
				Anonymizer:  aghnet.NewIPMut(nil),
				HTTPReg:     spy,
			})
			require.NoError(t, err)

			l.initWeb()

			assert.Equal(t, tc.want, slices.Contains(spy.paths, streamPath))
		})
	}
}

func TestQueryLog_Replay(t *testing.T) {
	l := newTestLiveQueryLog(t)

	for range 3 {
		addTestEntry(l, testDomainBlocked, testAnswerIPv4, testClientIPv4, filtering.FilteredBlockList)
		time.Sleep(2 * time.Millisecond)
	}

	var got []*Entry
	l.Replay(context.Background(), time.Time{}, time.Now().Add(time.Second), func(e *Entry) { got = append(got, e) })
	require.Len(t, got, 3)
	assert.True(t, got[0].Time.After(got[2].Time), "newest first")
	assert.True(t, got[0].Blocked)

	got = nil
	l.Replay(context.Background(), time.Time{}, time.Now().Add(-time.Hour), func(e *Entry) { got = append(got, e) })
	assert.Empty(t, got, "before bound excludes newer entries")

	got = nil
	l.Replay(context.Background(), time.Now().Add(time.Hour), time.Now().Add(2*time.Hour), func(e *Entry) { got = append(got, e) })
	assert.Empty(t, got, "since bound excludes older entries")
}
