package home

import (
	"context"
	"encoding/json"
	"github.com/AdguardTeam/golibs/errors"
	"net/http"
	"net/netip"
	"os/exec"
	"slices"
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

// warpSplitHostsResp is the response of GET /control/warp/split/hosts.
type warpSplitHostsResp struct {
	Hosts []string `json:"hosts"`
}

// handleWarpSplitHosts lists the hostnames excluded from the WARP tunnel.
func (web *webAPI) handleWarpSplitHosts(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	out, err := runWarpCLI(ctx, "tunnel", "host", "list")
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "warp: split hosts list: %s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, &warpSplitHostsResp{Hosts: parseSplitList(out)})
}

// warpSplitHostReq is the body of POST /control/warp/split/hosts/add and
// POST /control/warp/split/hosts/remove.
type warpSplitHostReq struct {
	Host string `json:"host"`
}

// hostAllowed reports whether h is a safe hostname to pass to warp-cli.  It
// accepts bare domains and wildcard patterns like *.example.com, and rejects
// anything that could be a shell injection or an obviously wrong value.
func hostAllowed(h string) bool {
	if h == "" || len(h) > 253 {
		return false
	}

	// Strip a leading "*." wildcard.
	check := h
	if strings.HasPrefix(h, "*.") {
		check = h[2:]
	}

	// Each remaining label must be non-empty and contain only letters, digits,
	// hyphens, or dots.  We allow dots here because warp-cli wants the full name.
	for _, ch := range check {
		if !((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') ||
			(ch >= '0' && ch <= '9') || ch == '-' || ch == '.') {
			return false
		}
	}

	return strings.Contains(check, ".")
}

// handleWarpSplitHostAdd adds a hostname to the WARP split-tunnel list.
func (web *webAPI) handleWarpSplitHostAdd(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	req := &warpSplitHostReq{}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(req); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "warp: split host add: reading req: %s", err)

		return
	}

	if !hostAllowed(req.Host) {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "warp: split host add: invalid host %q", req.Host)

		return
	}

	var err error
	warpKeepConnected(ctx, func() { _, err = runWarpCLI(ctx, "tunnel", "host", "add", req.Host) })
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "warp: split host add: %s", err)

		return
	}

	splitIPPinner.kick()

	web.handleWarpSplitHosts(w, r)
}

// handleWarpSplitHostRemove removes a hostname from the WARP split-tunnel list.
func (web *webAPI) handleWarpSplitHostRemove(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	req := &warpSplitHostReq{}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(req); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "warp: split host remove: reading req: %s", err)

		return
	}

	if !hostAllowed(req.Host) {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "warp: split host remove: invalid host %q", req.Host)

		return
	}

	var err error
	warpKeepConnected(ctx, func() { _, err = runWarpCLI(ctx, "tunnel", "host", "remove", req.Host) })
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "warp: split host remove: %s", err)

		return
	}

	splitIPPinner.kick()

	web.handleWarpSplitHosts(w, r)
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

// handleWarpSplitIPs lists the IP prefixes the user or the pinner excluded from
// the WARP tunnel.
func (web *webAPI) handleWarpSplitIPs(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	out, err := runWarpCLI(ctx, "tunnel", "ip", "list")
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "warp: split ips list: %s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, &warpSplitHostsResp{Hosts: parseSplitList(out)})
}

// parseExclusion parses an IP address or CIDR into a canonical prefix.
func parseExclusion(v string) (prefix string, err error) {
	if addr, aErr := netip.ParseAddr(v); aErr == nil {
		return netip.PrefixFrom(addr, addr.BitLen()).String(), nil
	}

	p, err := netip.ParsePrefix(v)
	if err != nil {
		return "", err
	} else if p.Bits() == 0 {
		return "", errors.Error("excluding every address would turn the tunnel off")
	}

	return p.Masked().String(), nil
}

// handleWarpSplitIPChange returns the handler which adds or removes an excluded
// IP prefix.  verb is "add" or "remove".
func (web *webAPI) handleWarpSplitIPChange(verb string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()

		req := &warpSplitHostReq{}
		err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(req)
		var prefix string
		if err == nil {
			prefix, err = parseExclusion(req.Host)
		}
		if err != nil {
			aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "warp: split ip %s: %s", verb, err)

			return
		}

		warpKeepConnected(ctx, func() { _, err = runWarpCLI(ctx, ipArgs(verb, prefix)...) })
		if err != nil {
			aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "warp: split ip %s: %s", verb, err)

			return
		}

		web.handleWarpSplitIPs(w, r)
	}
}

// warpTunnel is the tunnel transport settings.  An empty field means the client
// default on read and "leave unchanged" on write.
type warpTunnel struct {
	Protocol string `json:"protocol"`
	Masque   string `json:"masque"`
}

// warpMasqueModes maps the HTTP version which "warp-cli settings" prints to the
// value which "warp-cli tunnel masque-options set" takes.
var warpMasqueModes = map[string]string{
	"HTTP/3 with HTTP/2 fallback": "h3-with-h2-fallback",
	"HTTP/3":                      "h3-only",
	"HTTP/2":                      "h2-only",
}

// parseWarpTunnel extracts the transport settings from "warp-cli settings".
func parseWarpTunnel(out string) (t warpTunnel) {
	for _, line := range strings.Split(out, "\n") {
		if _, v, ok := strings.Cut(line, "WARP tunnel protocol:"); ok {
			t.Protocol = strings.TrimSpace(v)
		} else if _, v, ok = strings.Cut(line, "HTTP Version: MASQUE ("); ok {
			t.Masque = warpMasqueModes[strings.TrimSuffix(strings.TrimSpace(v), ")")]
		}
	}

	return t
}

// handleWarpTunnel returns the current transport settings.
func (web *webAPI) handleWarpTunnel(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	out, err := runWarpCLI(ctx, "settings")
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "warp: settings: %s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, parseWarpTunnel(out))
}

// handleWarpTunnelSet changes the transport settings.
func (web *webAPI) handleWarpTunnelSet(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	req := &warpTunnel{}
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(req)
	if err != nil ||
		!slices.Contains([]string{"", "MASQUE", "WireGuard"}, req.Protocol) ||
		!slices.Contains([]string{"", "h3-only", "h2-only", "h3-with-h2-fallback"}, req.Masque) {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "warp: bad tunnel settings")

		return
	}

	warpKeepConnected(ctx, func() {
		if req.Protocol != "" {
			_, err = runWarpCLI(ctx, "tunnel", "protocol", "set", req.Protocol)
		}
		if err == nil && req.Masque != "" {
			_, err = runWarpCLI(ctx, "tunnel", "masque-options", "set", req.Masque)
		}
	})
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "warp: tunnel settings: %s", err)

		return
	}

	web.handleWarpTunnel(w, r)
}
