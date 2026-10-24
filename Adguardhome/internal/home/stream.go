package home

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sync/atomic"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/AdGuardHome/internal/stats"
)

const (
	streamInterval   = time.Second
	streamMaxClients = 8
)

var streamClients atomic.Int32

type totalsSource interface {
	Totals() (t stats.Totals, ok bool)
}

// streamTick is the payload of a "tick" event.  Totals is absent when
// statistics are unavailable.
type streamTick struct {
	Time                 int64         `json:"t"`
	ProtectionEnabled    bool          `json:"protection_enabled"`
	ProtectionDisabledMs int64         `json:"protection_disabled_ms"`
	Totals               *stats.Totals `json:"totals,omitempty"`

	// Rev holds counters that change when the data behind an endpoint
	// changes, so a client refetches it only then.
	Rev streamRev `json:"rev"`
}

type streamRev struct {
	Traffic  uint64 `json:"traffic"`
	Activity uint64 `json:"activity"`
}

func snapshotTick(ctx context.Context) (t streamTick) {
	now := time.Now()
	t = streamTick{
		Time: now.UnixMilli(),
		Rev:  streamRev{Traffic: trafficStats.rev.Load(), Activity: activityStats.rev.Load()},
	}

	if srv := globalContext.dnsServer; srv != nil {
		enabled, until := srv.UpdatedProtectionStatus(ctx)
		t.ProtectionEnabled = enabled
		if until != nil && until.After(now) {
			t.ProtectionDisabledMs = until.Sub(now).Milliseconds()
		}
	}

	if src, ok := globalContext.stats.(totalsSource); ok {
		if tot, okTot := src.Totals(); okTot {
			t.Totals = &tot
		}
	}

	return t
}

// handleStream is the handler for the GET /control/stream HTTP API.  It sends
// a "tick" server-sent event every second.  It carries no query data.
func (web *webAPI) handleStream(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	if streamClients.Add(1) > streamMaxClients {
		streamClients.Add(-1)
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusServiceUnavailable, "too many open streams")

		return
	}
	defer streamClients.Add(-1)

	rc := http.NewResponseController(w)

	_ = rc.SetWriteDeadline(time.Time{})

	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-cache")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	ticker := time.NewTicker(streamInterval)
	defer ticker.Stop()

	for {
		if err := writeStreamTick(w, rc, snapshotTick(ctx)); err != nil {
			web.logger.DebugContext(ctx, "writing stream", "err", err)

			return
		}

		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func writeStreamTick(w http.ResponseWriter, rc *http.ResponseController, t streamTick) (err error) {
	b, err := json.Marshal(t)
	if err != nil {
		return err
	}

	if _, err = fmt.Fprintf(w, "event: tick\ndata: %s\n\n", b); err != nil {
		return err
	}

	return rc.Flush()
}
