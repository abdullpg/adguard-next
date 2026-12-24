package home

// resources.go: pemakaian RAM dan CPU proses Sluice untuk kartu di dashboard.

import (
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/AdGuardHome/internal/filtering"
)

// resourcesResp is the response of GET /control/sluice/resources.  The process
// figures are zero where the platform does not report them.
type resourcesResp struct {
	RSSBytes     int64   `json:"rss_bytes"`
	PeakBytes    int64   `json:"peak_bytes"`
	CPUPercent   float64 `json:"cpu_percent"`
	SkippedRules int64   `json:"skipped_rules"`
}

// cpuSample is the previous CPU reading, used to compute the current usage.
var cpuSample struct {
	sync.Mutex
	at      time.Time
	secs    float64
	percent float64
}

// statusBytes returns a "kB" field of /proc/self/status in bytes.
func statusBytes(status, key string) (n int64) {
	_, rest, ok := strings.Cut(status, "\n"+key+":")
	if !ok {
		return 0
	}

	line, _, _ := strings.Cut(rest, "\n")
	n, _ = strconv.ParseInt(strings.TrimSuffix(strings.TrimSpace(line), " kB"), 10, 64)

	return n * 1024
}

// statTicks returns the user plus system CPU time of a /proc/[pid]/stat line.
func statTicks(stat string) (ticks int64) {
	// The command name may hold spaces, so fields are counted after it.
	fields := strings.Fields(stat[strings.LastIndexByte(stat, ')')+1:])
	if len(fields) < 13 {
		return 0
	}

	utime, _ := strconv.ParseInt(fields[11], 10, 64)
	stime, _ := strconv.ParseInt(fields[12], 10, 64)

	return utime + stime
}

// cpuPercent returns the CPU usage since the previous call, in percent of one
// core.
func cpuPercent() (percent float64) {
	secs, ok := procCPUSeconds()
	if !ok {
		return 0
	}

	now := time.Now()

	cpuSample.Lock()
	defer cpuSample.Unlock()

	// Readings closer than a second apart are too coarse to use.
	if elapsed := now.Sub(cpuSample.at).Seconds(); elapsed >= 1 {
		if !cpuSample.at.IsZero() {
			cpuSample.percent = (secs - cpuSample.secs) / elapsed * 100
		}

		cpuSample.at, cpuSample.secs = now, secs
	}

	return cpuSample.percent
}

// handleSluiceResources is the handler for the GET /control/sluice/resources
// HTTP API.
func (web *webAPI) handleSluiceResources(w http.ResponseWriter, r *http.Request) {
	rss, peak := procMemory()

	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, &resourcesResp{
		RSSBytes:     rss,
		PeakBytes:    peak,
		CPUPercent:   cpuPercent(),
		SkippedRules: filtering.SkippedRules(),
	})
}
