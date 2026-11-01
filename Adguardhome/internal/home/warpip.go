package home

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

// warpTraceURL is Cloudflare's trace page.  Sluice's own traffic leaves through
// the WARP tunnel, so it reports the address the internet sees.
const warpTraceURL = "https://1.1.1.1/cdn-cgi/trace"

// warpExitTTL is how long the exit IP is reused, so that the 5-second status
// poll does not hit the trace page every time.
const warpExitTTL = time.Minute

// warpExit caches the exit IP.
var warpExit = &warpExitCache{}

type warpExitCache struct {
	mu   sync.Mutex
	ip   string
	when time.Time
}

// forget drops the cached value after the tunnel changes.
func (c *warpExitCache) forget() {
	c.mu.Lock()
	defer c.mu.Unlock()

	c.ip, c.when = "", time.Time{}
}

// get returns the exit IP, or empty if it cannot be read.
func (c *warpExitCache) get(ctx context.Context) (ip string) {
	c.mu.Lock()
	defer c.mu.Unlock()

	if time.Since(c.when) < warpExitTTL {
		return c.ip
	}

	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()

	c.ip, c.when = fetchWarpExitIP(ctx), time.Now()

	return c.ip
}

// fetchWarpExitIP reads the ip= line of the trace page, but only if the page
// says warp=on, so a direct address is never shown as the WARP one.
func fetchWarpExitIP(ctx context.Context) (ip string) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, warpTraceURL, nil)
	if err != nil {
		return ""
	}

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()

	b, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<10))

	return parseWarpTraceIP(string(b))
}

// parseWarpTraceIP returns the ip= value of a trace page when warp is on or plus.
func parseWarpTraceIP(trace string) (ip string) {
	on := false
	for _, line := range strings.Split(trace, "\n") {
		k, v, _ := strings.Cut(strings.TrimSpace(line), "=")
		switch k {
		case "ip":
			ip = v
		case "warp":
			on = v == "on" || v == "plus"
		}
	}

	if !on {
		return ""
	}

	return ip
}

// parseWarpEndpoint returns the first address of the "Endpoints:" line of
// `warp-cli tunnel stats`, for example 162.159.198.2.
func parseWarpEndpoint(stats string) (ep string) {
	for _, line := range strings.Split(stats, "\n") {
		rest, ok := strings.CutPrefix(strings.TrimSpace(line), "Endpoints:")
		if !ok {
			continue
		}

		first, _, _ := strings.Cut(rest, ",")

		return strings.TrimSpace(first)
	}

	return ""
}

// warpRotateReq is the body of POST /control/warp/rotate.
type warpRotateReq struct {
	// Endpoint is an optional IP:PORT to force.  Empty removes any override and
	// reconnects, which asks Cloudflare for a new address.
	Endpoint string `json:"endpoint"`
}

// handleWarpRotate is the handler for the POST /control/warp/rotate HTTP API.
func (web *webAPI) handleWarpRotate(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	req := &warpRotateReq{}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(req); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "warp: reading req: %s", err)

		return
	}

	// The endpoint is parsed before use, so only a plain IP:PORT reaches warp-cli.
	args := []string{"tunnel", "endpoint", "reset"}
	if req.Endpoint != "" {
		ap, err := netip.ParseAddrPort(req.Endpoint)
		if err != nil {
			aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "warp: endpoint must be IP:PORT: %s", err)

			return
		}
		args = []string{"tunnel", "endpoint", "set", ap.String()}
	}

	if _, err := runWarpCLI(ctx, args...); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "warp: endpoint: %s", err)

		return
	}

	if _, err := runWarpCLI(ctx, "disconnect"); err == nil {
		err = warpConnectNow(ctx)
		if err != nil {
			aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "warp: reconnect: %s", err)

			return
		}
	}

	warpExit.forget()
	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, warpStatus(ctx))
}
