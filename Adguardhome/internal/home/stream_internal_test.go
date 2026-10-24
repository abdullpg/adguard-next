package home

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWebAPI_handleStream(t *testing.T) {
	web := &webAPI{logger: slog.New(slog.DiscardHandler)}

	ctx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
	defer cancel()

	rec := httptest.NewRecorder()
	web.handleStream(rec, httptest.NewRequestWithContext(ctx, http.MethodGet, "/control/stream", nil))

	assert.Equal(t, "text/event-stream", rec.Header().Get("Content-Type"))
	assert.GreaterOrEqual(t, strings.Count(rec.Body.String(), "event: tick\n"), 2)
	assert.Equal(t, int32(0), streamClients.Load())
}

func TestWebAPI_handleStream_limit(t *testing.T) {
	web := &webAPI{logger: slog.New(slog.DiscardHandler)}

	streamClients.Store(streamMaxClients)
	t.Cleanup(func() { streamClients.Store(0) })

	rec := httptest.NewRecorder()
	web.handleStream(rec, httptest.NewRequest(http.MethodGet, "/control/stream", nil))

	require.Equal(t, http.StatusServiceUnavailable, rec.Code)
	assert.Equal(t, int32(streamMaxClients), streamClients.Load())
}

func TestSnapshotTick_rev(t *testing.T) {
	before := snapshotTick(context.Background()).Rev

	trafficStats.sampleBytes(time.Now())
	activityStats.writeBatch(nil)

	after := snapshotTick(context.Background()).Rev
	assert.Equal(t, before.Traffic+1, after.Traffic)
	assert.Equal(t, before.Activity+1, after.Activity)
}
