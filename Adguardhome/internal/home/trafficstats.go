package home

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/AdGuardHome/internal/appnet"
)

const (
	// warpIfaceName is the network interface created by the WARP client.
	warpIfaceName = "CloudflareWARP"

	// trafficInterval is how often byte counters are sampled.
	trafficInterval = 5 * time.Second

	// liveInterval is how often the current rate is measured.  These samples
	// are not kept, so the history stays small.
	liveInterval = time.Second

	// warpInterval is how often `warp-cli tunnel stats` is read.
	warpInterval = 10 * time.Second

	// trafficKeep and warpKeep keep about one hour of samples in memory.
	trafficKeep = 720
	warpKeep    = 360
)

// byteSample is one reading of the interface byte counters.
type byteSample struct {
	at time.Time

	warpOK bool
	warpRx uint64
	warpTx uint64

	upName string
	upOK   bool
	upRx   uint64
	upTx   uint64
}

// warpSample is one reading of the WARP tunnel statistics.
type warpSample struct {
	at        time.Time
	latencyMs float64
	lossPct   float64
	colo      string
	protocol  string
	handshake string
}

// trafficPoint is a rate over one sampling interval, in bytes per second.
type trafficPoint struct {
	At        int64   `json:"at"`
	WarpRxBps float64 `json:"warp_rx_bps"`
	WarpTxBps float64 `json:"warp_tx_bps"`
	UpRxBps   float64 `json:"up_rx_bps"`
	UpTxBps   float64 `json:"up_tx_bps"`
}

// warpPoint is one WARP tunnel reading for the history view.
type warpPoint struct {
	At        int64   `json:"at"`
	LatencyMs float64 `json:"latency_ms"`
	LossPct   float64 `json:"loss_pct"`
	Colo      string  `json:"colo"`
	Protocol  string  `json:"protocol"`
	Handshake string  `json:"handshake"`
}

// trafficTotals are the cumulative byte counters since the interface was created.
type trafficTotals struct {
	WarpRx uint64 `json:"warp_rx"`
	WarpTx uint64 `json:"warp_tx"`
	UpRx   uint64 `json:"up_rx"`
	UpTx   uint64 `json:"up_tx"`
}

// trafficResp is the response of GET /control/traffic.
type trafficResp struct {
	Uplink      string         `json:"uplink"`
	WarpPresent bool           `json:"warp_present"`
	Current     trafficPoint   `json:"current"`
	Totals      trafficTotals  `json:"totals"`
	Warp        *warpPoint     `json:"warp"`
	History     []trafficPoint `json:"history"`
	WarpHistory []warpPoint    `json:"warp_history"`
	Alerts      []string       `json:"alerts"`
}

// alerts describes the conditions the user should look at.  It returns an empty
// slice when everything is within the thresholds.
func alerts(resp *trafficResp) []string {
	out := []string{}

	if !resp.WarpPresent {
		out = append(out, "WARP is not connected, so there is no tunnel traffic to show.")
	}

	if resp.Uplink == "" {
		out = append(out, "The network card cannot be read. Check your network connection.")
	}

	if resp.Warp != nil {
		if resp.Warp.LatencyMs > alertLatencyMs {
			out = append(out, fmt.Sprintf("WARP latency is high: %.0f ms.", resp.Warp.LatencyMs))
		}
		if resp.Warp.LossPct > alertLossPct {
			out = append(out, fmt.Sprintf("Estimated WARP loss is high: %.2f%%.", resp.Warp.LossPct))
		}
	}

	return out
}

// trafficSampler keeps the sampled history in memory.  The history is lost on
// restart, by design.
type trafficSampler struct {
	mu        sync.Mutex
	bytes     []byteSample
	live      [2]byteSample
	warp      []warpSample
	problems  []string
	startOnce sync.Once

	// rev increases with every stored sample, so stream clients know when to refetch.
	rev atomic.Uint64

	// path is the file the history is saved to.  Empty means no persistence.
	path string
}

// persistedBytes and persistedWarp are the JSON forms of the samples.  The
// in-memory types keep unexported fields, so they are converted here.
type persistedBytes struct {
	At     int64  `json:"at"`
	WarpOK bool   `json:"warp_ok"`
	WarpRx uint64 `json:"warp_rx"`
	WarpTx uint64 `json:"warp_tx"`
	UpName string `json:"up_name"`
	UpOK   bool   `json:"up_ok"`
	UpRx   uint64 `json:"up_rx"`
	UpTx   uint64 `json:"up_tx"`
}

type persistedWarp struct {
	At        int64   `json:"at"`
	LatencyMs float64 `json:"latency_ms"`
	LossPct   float64 `json:"loss_pct"`
	Colo      string  `json:"colo"`
	Protocol  string  `json:"protocol"`
	Handshake string  `json:"handshake"`
}

type persistedTraffic struct {
	Bytes []persistedBytes `json:"bytes"`
	Warp  []persistedWarp  `json:"warp"`
}

// trafficSaveInterval is how often the history is written to disk.
const trafficSaveInterval = time.Minute

// Thresholds for the alerts shown on the Traffic page.
const (
	alertLatencyMs = 250
	alertLossPct   = 2
)

// trafficStats is the process-wide sampler.  The sampler runs for the lifetime
// of the process, so its goroutine does not need to be stopped.
var trafficStats = &trafficSampler{}

// parseLeadingNumber reads a number such as "52ms", "0.02%", or "72s".  It
// returns 0 if the value has another shape.
func parseLeadingNumber(s string) (v float64) {
	s = strings.TrimSpace(s)
	for _, suf := range []string{"ms", "%", "s"} {
		s = strings.TrimSuffix(s, suf)
	}

	v, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil {
		return 0
	}

	return v
}

// readBytes reads the byte counters of the WARP interface and the default
// interface.  The default interface is the physical link, so its counters also
// include LAN traffic.
func readBytes(now time.Time) (s byteSample) {
	s = byteSample{at: now}

	if rx, tx, ok := readIfaceBytes(warpIfaceName); ok {
		s.warpOK, s.warpRx, s.warpTx = true, rx, tx
	}

	if up := defaultIface(); up != "" {
		if rx, tx, ok := readIfaceBytes(up); ok {
			s.upName, s.upOK, s.upRx, s.upTx = up, true, rx, tx
		}
	}

	return s
}

// pushLive keeps the last two readings, from which the current rate comes.
func (t *trafficSampler) pushLive(s byteSample) {
	t.mu.Lock()
	defer t.mu.Unlock()

	t.live[0], t.live[1] = t.live[1], s
	t.rev.Add(1)
}

// sampleBytes adds one reading to the history.
func (t *trafficSampler) sampleBytes(now time.Time) {
	s := readBytes(now)

	t.mu.Lock()
	defer t.mu.Unlock()

	t.bytes = append(t.bytes, s)
	if len(t.bytes) > trafficKeep {
		t.bytes = t.bytes[len(t.bytes)-trafficKeep:]
	}
	t.rev.Add(1)
}

// sampleWarp reads `warp-cli tunnel stats`.  It returns false if WARP is not
// installed or the command fails.
func sampleWarp(ctx context.Context) (s warpSample, ok bool) {
	if _, err := exec.LookPath(warpCLIName); err != nil {
		return s, false
	}

	out, err := runWarpCLI(ctx, "tunnel", "stats")
	if err != nil {
		return s, false
	}

	s.at = time.Now()
	for _, line := range strings.Split(out, "\n") {
		line = strings.TrimSpace(line)
		switch {
		case strings.HasPrefix(line, "Estimated latency:"):
			s.latencyMs = parseLeadingNumber(strings.TrimPrefix(line, "Estimated latency:"))
		case strings.HasPrefix(line, "Estimated loss:"):
			s.lossPct = parseLeadingNumber(strings.TrimPrefix(line, "Estimated loss:"))
		case strings.HasPrefix(line, "Colo:"):
			s.colo = strings.TrimSpace(strings.TrimPrefix(line, "Colo:"))
		case strings.HasPrefix(line, "Tunnel Protocol:"):
			s.protocol = strings.TrimSpace(strings.TrimPrefix(line, "Tunnel Protocol:"))
		case strings.HasPrefix(line, "Time since last handshake:"):
			s.handshake = strings.TrimSpace(strings.TrimPrefix(line, "Time since last handshake:"))
		}
	}

	return s, true
}

func (t *trafficSampler) pushWarp(s warpSample) {
	t.mu.Lock()
	defer t.mu.Unlock()

	t.warp = append(t.warp, s)
	if len(t.warp) > warpKeep {
		t.warp = t.warp[len(t.warp)-warpKeep:]
	}
	t.rev.Add(1)
}

// start loads the saved history from dir, then launches the sampling goroutine
// once.  dir is the Sluice work directory.
func (t *trafficSampler) start(dir string) {
	t.startOnce.Do(func() {
		t.path = filepath.Join(dir, "traffic-history.json")
		t.load()
		go t.run()
	})
}

// load reads the saved history.  A missing or broken file starts an empty
// history, so the sampler never fails because of the file.
func (t *trafficSampler) load() {
	b, err := os.ReadFile(t.path)
	if err != nil {
		return
	}

	var p persistedTraffic
	if err = json.Unmarshal(b, &p); err != nil {
		return
	}

	t.mu.Lock()
	defer t.mu.Unlock()

	for _, pb := range p.Bytes {
		t.bytes = append(t.bytes, byteSample{
			at:     time.UnixMilli(pb.At),
			warpOK: pb.WarpOK,
			warpRx: pb.WarpRx,
			warpTx: pb.WarpTx,
			upName: pb.UpName,
			upOK:   pb.UpOK,
			upRx:   pb.UpRx,
			upTx:   pb.UpTx,
		})
	}

	for _, pw := range p.Warp {
		t.warp = append(t.warp, warpSample{
			at:        time.UnixMilli(pw.At),
			latencyMs: pw.LatencyMs,
			lossPct:   pw.LossPct,
			colo:      pw.Colo,
			protocol:  pw.Protocol,
			handshake: pw.Handshake,
		})
	}

	t.trim()
}

// trim keeps only the most recent samples.  The caller must hold t.mu.
func (t *trafficSampler) trim() {
	if len(t.bytes) > trafficKeep {
		t.bytes = t.bytes[len(t.bytes)-trafficKeep:]
	}

	if len(t.warp) > warpKeep {
		t.warp = t.warp[len(t.warp)-warpKeep:]
	}
}

// save writes the history atomically: to a temporary file, then rename.
func (t *trafficSampler) save() {
	if t.path == "" {
		return
	}

	t.mu.Lock()
	p := persistedTraffic{
		Bytes: make([]persistedBytes, 0, len(t.bytes)),
		Warp:  make([]persistedWarp, 0, len(t.warp)),
	}
	for _, b := range t.bytes {
		p.Bytes = append(p.Bytes, persistedBytes{
			At:     b.at.UnixMilli(),
			WarpOK: b.warpOK,
			WarpRx: b.warpRx,
			WarpTx: b.warpTx,
			UpName: b.upName,
			UpOK:   b.upOK,
			UpRx:   b.upRx,
			UpTx:   b.upTx,
		})
	}
	for _, w := range t.warp {
		p.Warp = append(p.Warp, persistedWarp{
			At:        w.at.UnixMilli(),
			LatencyMs: w.latencyMs,
			LossPct:   w.lossPct,
			Colo:      w.colo,
			Protocol:  w.protocol,
			Handshake: w.handshake,
		})
	}
	t.mu.Unlock()

	b, err := json.Marshal(p)
	if err != nil {
		return
	}

	tmp := t.path + ".tmp"
	if err = os.WriteFile(tmp, b, 0o600); err != nil {
		return
	}

	_ = os.Rename(tmp, t.path)
}

// checkProblems refreshes the platform checks shown as alerts.
func (t *trafficSampler) checkProblems() {
	p := warpProblems()

	t.mu.Lock()
	defer t.mu.Unlock()

	t.problems = p
}

func (t *trafficSampler) run() {
	ctx := context.Background()

	bt := time.NewTicker(trafficInterval)
	defer bt.Stop()

	wt := time.NewTicker(warpInterval)
	defer wt.Stop()

	lt := time.NewTicker(liveInterval)
	defer lt.Stop()

	st := time.NewTicker(trafficSaveInterval)
	defer st.Stop()

	t.sampleBytes(time.Now())
	t.checkProblems()
	if s, ok := sampleWarp(ctx); ok {
		t.pushWarp(s)
	}

	for {
		select {
		case now := <-lt.C:
			t.pushLive(readBytes(now))
		case now := <-bt.C:
			t.sampleBytes(now)
		case <-wt.C:
			t.checkProblems()
			if s, ok := sampleWarp(ctx); ok {
				t.pushWarp(s)
			}
		case <-st.C:
			t.save()
		}
	}
}

// deltaRate returns the rate between two counter readings.  A counter that went
// backwards (interface recreated) gives 0 for that interval.
func deltaRate(prev, cur uint64, dt float64) float64 {
	if cur < prev || dt <= 0 {
		return 0
	}

	return float64(cur-prev) / dt
}

// pointBetween returns the rates between two readings.
func pointBetween(prev, cur byteSample) (p trafficPoint) {
	dt := cur.at.Sub(prev.at).Seconds()
	p = trafficPoint{At: cur.at.UnixMilli()}

	if prev.warpOK && cur.warpOK {
		p.WarpRxBps = deltaRate(prev.warpRx, cur.warpRx, dt)
		p.WarpTxBps = deltaRate(prev.warpTx, cur.warpTx, dt)
	}

	if prev.upOK && cur.upOK && prev.upName == cur.upName {
		p.UpRxBps = deltaRate(prev.upRx, cur.upRx, dt)
		p.UpTxBps = deltaRate(prev.upTx, cur.upTx, dt)
	}

	return p
}

// snapshot builds the response from the samples.
func (t *trafficSampler) snapshot() (resp *trafficResp) {
	t.mu.Lock()
	defer t.mu.Unlock()

	resp = &trafficResp{
		History:     []trafficPoint{},
		WarpHistory: []warpPoint{},
	}

	if n := len(t.bytes); n > 0 {
		last := t.bytes[n-1]
		resp.Uplink = last.upName
		resp.WarpPresent = last.warpOK
		resp.Totals = trafficTotals{
			WarpRx: last.warpRx,
			WarpTx: last.warpTx,
			UpRx:   last.upRx,
			UpTx:   last.upTx,
		}
	}

	for i := 1; i < len(t.bytes); i++ {
		prev, cur := t.bytes[i-1], t.bytes[i]
		// The saved history may hold samples from before a restart or a sleep.
		// Those are not the last hour, and a gap is not a sampling interval.
		gap := cur.at.Sub(prev.at)
		if gap > 3*trafficInterval || t.bytes[len(t.bytes)-1].at.Sub(cur.at) > time.Hour {
			continue
		}

		resp.History = append(resp.History, pointBetween(prev, cur))
	}

	if n := len(resp.History); n > 0 {
		resp.Current = resp.History[n-1]
	}

	// The live readings are newer than the history.
	if prev, cur := t.live[0], t.live[1]; !prev.at.IsZero() {
		resp.Current = pointBetween(prev, cur)
		resp.Uplink, resp.WarpPresent = cur.upName, cur.warpOK
		resp.Totals = trafficTotals{WarpRx: cur.warpRx, WarpTx: cur.warpTx, UpRx: cur.upRx, UpTx: cur.upTx}
	}

	for _, s := range t.warp {
		resp.WarpHistory = append(resp.WarpHistory, warpPoint{
			At:        s.at.UnixMilli(),
			LatencyMs: s.latencyMs,
			LossPct:   s.lossPct,
			Colo:      s.colo,
			Protocol:  s.protocol,
			Handshake: s.handshake,
		})
	}

	// An old reading says nothing about a tunnel which is down now.
	if n := len(resp.WarpHistory); n > 0 && resp.WarpPresent &&
		time.Since(t.warp[n-1].at) <= 3*warpInterval {
		latest := resp.WarpHistory[n-1]
		resp.Warp = &latest
	}

	// The platform checks name the cause, so they replace the generic message.
	resp.Alerts = alerts(resp)
	if slices.ContainsFunc(t.problems, func(p string) bool { return strings.Contains(p, "WARP") }) {
		resp.Alerts = slices.DeleteFunc(resp.Alerts, func(a string) bool {
			return strings.HasPrefix(a, "WARP is not connected")
		})
	}
	resp.Alerts = append(resp.Alerts, t.problems...)

	return resp
}

// handleTraffic is the handler for the GET /control/traffic HTTP API.
func (web *webAPI) handleTraffic(w http.ResponseWriter, r *http.Request) {
	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, trafficStats.snapshot())
}

// handleTrafficApps is the handler for the GET /control/traffic/apps HTTP API.
func (web *webAPI) handleTrafficApps(w http.ResponseWriter, r *http.Request) {
	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, appnet.Current())
}
