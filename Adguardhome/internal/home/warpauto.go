package home

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

const (
	// warpAutoFirstDelay gives warp-svc and the DNS listener time to come up.
	warpAutoFirstDelay = 5 * time.Second

	// warpAutoInterval is how often the watcher checks that WARP is connected.
	warpAutoInterval = 30 * time.Second
)

// warpAutoState keeps WARP connected: it connects when Sluice starts and again
// whenever the tunnel drops, unless the person turned it off on purpose.  The
// setting is saved; manualOff lives in memory, so a restart connects again.
type warpAutoState struct {
	mu        sync.Mutex
	path      string
	enabled   bool
	manualOff bool
	once      sync.Once
}

// warpAuto is the process-wide state.  Auto-connect is on by default.
var warpAuto = &warpAutoState{enabled: true}

// warpAutoFile is the saved setting.
type warpAutoFile struct {
	AutoConnect bool `json:"auto_connect"`
}

// shouldReconnectWarp reports whether the watcher must connect WARP now.  A
// timed pause and a manual disconnect both hold it back.
func shouldReconnectWarp(auto, manualOff bool, pausedUntil int64, installed, connected bool) bool {
	return auto && !manualOff && pausedUntil == 0 && installed && !connected
}

func (s *warpAutoState) start(dir string, l *slog.Logger) {
	s.once.Do(func() {
		s.path = filepath.Join(dir, "warp-auto.json")
		s.load()
		go s.watch(l)
	})
}

func (s *warpAutoState) load() {
	b, err := os.ReadFile(s.path)
	if err != nil {
		return
	}

	var f warpAutoFile
	if json.Unmarshal(b, &f) == nil {
		s.mu.Lock()
		s.enabled = f.AutoConnect
		s.mu.Unlock()
	}
}

func (s *warpAutoState) setEnabled(on bool) (err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	b, err := json.Marshal(warpAutoFile{AutoConnect: on})
	if err != nil {
		return err
	}

	if s.path != "" {
		tmp := s.path + ".tmp"
		if err = os.WriteFile(tmp, b, 0o600); err != nil {
			return err
		}
		if err = os.Rename(tmp, s.path); err != nil {
			return err
		}
	}

	s.enabled = on
	s.manualOff = false

	return nil
}

func (s *warpAutoState) setManualOff(v bool) {
	s.mu.Lock()
	s.manualOff = v
	s.mu.Unlock()
}

func (s *warpAutoState) snapshot() (enabled, manualOff bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	return s.enabled, s.manualOff
}

// watch connects WARP shortly after start and keeps it connected.
func (s *warpAutoState) watch(l *slog.Logger) {
	time.Sleep(warpAutoFirstDelay)

	failing := false
	for ; ; time.Sleep(warpAutoInterval) {
		auto, manualOff := s.snapshot()
		ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
		st := warpStatus(ctx)
		if !shouldReconnectWarp(auto, manualOff, st.PausedUntil, st.Installed, st.Connected) {
			cancel()
			failing = false

			continue
		}

		err := warpConnectNow(ctx)
		cancel()
		if err != nil && !failing {
			// Log once per streak: an unregistered client would fail every round.
			l.Warn("warp auto-connect failed", "err", err)
		}
		failing = err != nil
	}
}

// warpConnectNow sets the mode and connects WARP.  It uses tunnel_only so that
// WARP does not take over DNS from Sluice, and falls back to warp if this
// version has no tunnel_only mode.
func warpConnectNow(ctx context.Context) (err error) {
	warpPauser.stop()
	warpAuto.setManualOff(false)

	if _, err = runWarpCLI(ctx, "mode", "tunnel_only"); err != nil {
		if _, err = runWarpCLI(ctx, "mode", "warp"); err != nil {
			return err
		}
	}

	_, err = runWarpCLI(ctx, "connect")

	return err
}

// warpAutoReq is the body of PUT /control/warp/auto.
type warpAutoReq struct {
	Enabled bool `json:"enabled"`
}

// handleWarpAuto is the handler for the PUT /control/warp/auto HTTP API.
func (web *webAPI) handleWarpAuto(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	req := &warpAutoReq{}
	if err := json.NewDecoder(r.Body).Decode(req); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "warp: reading req: %s", err)

		return
	}

	if err := warpAuto.setEnabled(req.Enabled); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "warp: saving setting: %s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, warpStatus(ctx))
}
