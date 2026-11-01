package home

import (
	"context"
	"encoding/json"
	"net/http"
	"os/exec"
	"strings"
	"sync"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

// warpCLIName is the name of the WARP client binary looked up in PATH.
const warpCLIName = "warp-cli"

// warpStatusResp is the response of GET /control/warp/status.
type warpStatusResp struct {
	// Installed reports whether warp-cli is found in PATH.
	Installed bool `json:"installed"`
	// Connected reports whether the WARP tunnel is up.
	Connected bool `json:"connected"`
	// Version is the version reported by warp-cli, or empty if unknown.
	Version string `json:"version"`
	// Status is the first line of `warp-cli status`, for display only.
	Status string `json:"status"`
	// AutoConnect reports whether Sluice connects WARP by itself.
	AutoConnect bool `json:"auto_connect"`
	// Endpoint is the Cloudflare address the tunnel is connected to.
	Endpoint string `json:"endpoint"`
	// ExitIP is the address the internet sees while WARP is on, or empty.
	ExitIP string `json:"exit_ip"`
	// PausedUntil is the Unix time in milliseconds when a timed pause ends, or 0.
	PausedUntil int64 `json:"paused_until"`
}

// warpPauseMaxMinutes bounds a timed pause so that a mistake cannot leave WARP
// off for a long time.
const warpPauseMaxMinutes = 240

// warpPauser keeps the timer of a timed pause.  The pause lives in memory, so a
// restart of Sluice ends it, and the drop-in starts WARP again.
var warpPauser = &warpPauseState{}

type warpPauseState struct {
	mu    sync.Mutex
	timer *time.Timer
	until time.Time
}

// stop cancels a running pause.  It is called before any manual change.
func (p *warpPauseState) stop() {
	p.mu.Lock()
	defer p.mu.Unlock()

	if p.timer != nil {
		p.timer.Stop()
		p.timer = nil
	}
	p.until = time.Time{}
}

// start pauses WARP for d and reconnects it afterwards.
func (p *warpPauseState) start(d time.Duration) {
	p.stop()

	p.mu.Lock()
	defer p.mu.Unlock()

	p.until = time.Now().Add(d)
	p.timer = time.AfterFunc(d, func() {
		p.mu.Lock()
		p.timer = nil
		p.until = time.Time{}
		p.mu.Unlock()

		_, _ = runWarpCLI(context.Background(), "connect")
	})
}

// pausedUntil returns the end of the pause in Unix milliseconds, or 0.
func (p *warpPauseState) pausedUntil() int64 {
	p.mu.Lock()
	defer p.mu.Unlock()

	if p.until.IsZero() {
		return 0
	}

	return p.until.UnixMilli()
}

// runWarpCLI runs warp-cli with the given fixed arguments.  The arguments never
// come from a request, so the request cannot choose what is executed.
func runWarpCLI(ctx context.Context, args ...string) (out string, err error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, warpCLIName, append([]string{"--accept-tos"}, args...)...)
	b, err := cmd.CombinedOutput()

	return strings.TrimSpace(string(b)), err
}

// warpStatus collects the WARP state.  If warp-cli is missing, it reports
// Installed as false and nothing else.
func warpStatus(ctx context.Context) (resp *warpStatusResp) {
	auto, _ := warpAuto.snapshot()
	resp = &warpStatusResp{PausedUntil: warpPauser.pausedUntil(), AutoConnect: auto}

	if _, err := exec.LookPath(warpCLIName); err != nil {
		return resp
	}
	resp.Installed = true

	if ver, err := runWarpCLI(ctx, "--version"); err == nil {
		if first, _, _ := strings.Cut(ver, "\n"); first != "" {
			fields := strings.Fields(first)
			resp.Version = fields[len(fields)-1]
		}
	}

	out, _ := runWarpCLI(ctx, "status")
	first, _, _ := strings.Cut(out, "\n")
	resp.Status = strings.TrimSpace(first)
	resp.Connected = strings.Contains(out, "Status update: Connected")

	if resp.Connected {
		stats, _ := runWarpCLI(ctx, "tunnel", "stats")
		resp.Endpoint = parseWarpEndpoint(stats)
		resp.ExitIP = warpExit.get(ctx)
	}

	return resp
}

// handleWarpStatus is the handler for the GET /control/warp/status HTTP API.
func (web *webAPI) handleWarpStatus(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, warpStatus(ctx))
}

// handleWarpConnect is the handler for the POST /control/warp/connect HTTP API.
// It uses tunnel_only so that WARP does not take over DNS from Sluice, and it
// falls back to warp if this version has no tunnel_only mode.
func (web *webAPI) handleWarpConnect(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	if _, err := exec.LookPath(warpCLIName); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusConflict, "warp: warp-cli is not installed")

		return
	}

	if err := warpConnectNow(ctx); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "warp: connect: %s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, warpStatus(ctx))
}

// handleWarpDisconnect is the handler for the POST /control/warp/disconnect HTTP API.
func (web *webAPI) handleWarpDisconnect(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	warpPauser.stop()
	warpAuto.setManualOff(true)

	if _, err := runWarpCLI(ctx, "disconnect"); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "warp: disconnect: %s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, warpStatus(ctx))
}

// warpPauseReq is the body of POST /control/warp/pause.
type warpPauseReq struct {
	Minutes int `json:"minutes"`
}

// handleWarpPause is the handler for the POST /control/warp/pause HTTP API.  It
// disconnects WARP now and reconnects it after the given number of minutes.
func (web *webAPI) handleWarpPause(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	req := &warpPauseReq{}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(req); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "warp: reading req: %s", err)

		return
	}

	if req.Minutes < 1 || req.Minutes > warpPauseMaxMinutes {
		aghhttp.ErrorAndLog(
			ctx,
			web.logger,
			r,
			w,
			http.StatusBadRequest,
			"warp: minutes must be between 1 and %d",
			warpPauseMaxMinutes,
		)

		return
	}

	if _, err := runWarpCLI(ctx, "disconnect"); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "warp: pause: %s", err)

		return
	}

	warpPauser.start(time.Duration(req.Minutes) * time.Minute)

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, warpStatus(ctx))
}
