package home

import (
	"net/http"
	"os"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

// perfBuckets is how many time slices the timeline has.
const perfBuckets = 30

// perfLatency are latency percentiles in milliseconds.
type perfLatency struct {
	Samples int     `json:"samples"`
	P50     float64 `json:"p50"`
	P95     float64 `json:"p95"`
	P99     float64 `json:"p99"`
	Max     float64 `json:"max"`
}

type perfBucket struct {
	At     int64   `json:"at"`
	Count  int     `json:"count"`
	P95    float64 `json:"p95"`
	Errors int     `json:"errors"`
}

type perfCache struct {
	// Known is the number of answered queries whose cache state was recorded.
	Known int `json:"known"`
	Hits  int `json:"hits"`
	// Ratio is Hits/Known, or -1 if Known is 0.
	Ratio float64 `json:"ratio"`
}

type perfProcess struct {
	HeapMB     float64 `json:"heap_mb"`
	RSSMB      float64 `json:"rss_mb"`
	Goroutines int     `json:"goroutines"`
	// CPUPercent is the CPU use since the previous request of this endpoint,
	// or -1 if it is not known yet (first request, or not available here).
	CPUPercent float64 `json:"cpu_percent"`
}

type perfResp struct {
	WindowSeconds int            `json:"window_seconds"`
	Queries       int            `json:"queries"`
	QPSAvg        float64        `json:"qps_avg"`
	QPSPeak       float64        `json:"qps_peak"`
	Resolved      perfLatency    `json:"resolved"`
	Uncached      perfLatency    `json:"uncached"`
	Cache         perfCache      `json:"cache"`
	Status        map[string]int `json:"status"`
	Timeline      []perfBucket   `json:"timeline"`
	Process       perfProcess    `json:"process"`
	Note          string         `json:"note"`
}

// percentile returns the nearest-rank percentile p (0-100) of sorted values.
func percentile(sorted []float64, p float64) float64 {
	if len(sorted) == 0 {
		return 0
	}

	rank := int(float64(len(sorted))*p/100 + 0.999999)
	if rank < 1 {
		rank = 1
	}
	if rank > len(sorted) {
		rank = len(sorted)
	}

	return sorted[rank-1]
}

func latencyOf(values []float64) perfLatency {
	sort.Float64s(values)
	l := perfLatency{Samples: len(values)}
	if len(values) == 0 {
		return l
	}

	l.P50 = percentile(values, 50)
	l.P95 = percentile(values, 95)
	l.P99 = percentile(values, 99)
	l.Max = values[len(values)-1]

	return l
}

// isErrorRcode reports whether the response code means a failure rather than a
// normal answer.  NXDOMAIN and NODATA are normal DNS results and are counted
// in Status but not as errors.
func isErrorRcode(rc string) bool {
	switch rc {
	case "SERVFAIL", "REFUSED", "FORMERR", "NOTIMP", "NONE", "OTHER":
		return true
	}

	return false
}

// summarizePerf computes the performance summary of records in [from, now].
// Blocked queries are answered locally and are left out of the latency
// figures, because they would hide how the upstream really behaves.
func summarizePerf(recs []*activityRecord, from, now time.Time) *perfResp {
	window := now.Sub(from)
	resp := &perfResp{
		WindowSeconds: int(window.Seconds()),
		Status:        map[string]int{},
		Timeline:      make([]perfBucket, perfBuckets),
		Cache:         perfCache{Ratio: -1},
	}

	bucketDur := window / perfBuckets
	if bucketDur <= 0 {
		bucketDur = time.Second
	}

	perBucket := make([][]float64, perfBuckets)
	for i := range resp.Timeline {
		resp.Timeline[i].At = from.Add(time.Duration(i) * bucketDur).UnixMilli()
	}

	var resolved, uncached []float64
	tenSec := map[int64]int{}

	for _, r := range recs {
		at := time.UnixMilli(r.At)
		if at.Before(from) || at.After(now) {
			continue
		}

		resp.Queries++
		tenSec[r.At/10_000]++

		idx := int(at.Sub(from) / bucketDur)
		if idx >= perfBuckets {
			idx = perfBuckets - 1
		}
		resp.Timeline[idx].Count++

		if r.Rcode != "" {
			resp.Status[r.Rcode]++
			if isErrorRcode(r.Rcode) {
				resp.Timeline[idx].Errors++
			}
		}

		if r.Blocked {
			continue
		}

		resolved = append(resolved, r.ElapsedMs)
		perBucket[idx] = append(perBucket[idx], r.ElapsedMs)

		if r.Rcode != "" {
			resp.Cache.Known++
			if r.Cached {
				resp.Cache.Hits++
			} else {
				uncached = append(uncached, r.ElapsedMs)
			}
		}
	}

	for i, v := range perBucket {
		sort.Float64s(v)
		resp.Timeline[i].P95 = percentile(v, 95)
	}

	resp.Resolved = latencyOf(resolved)
	resp.Uncached = latencyOf(uncached)

	if resp.Cache.Known > 0 {
		resp.Cache.Ratio = float64(resp.Cache.Hits) / float64(resp.Cache.Known)
	}

	if secs := window.Seconds(); secs > 0 {
		resp.QPSAvg = float64(resp.Queries) / secs
	}
	for _, n := range tenSec {
		if q := float64(n) / 10; q > resp.QPSPeak {
			resp.QPSPeak = q
		}
	}

	resp.Note = "Measured by Sluice from recorded queries. Blocked queries are answered locally and are excluded from latency. Cache and response-code figures only cover queries recorded after this feature was added."

	return resp
}

var (
	cpuMu       sync.Mutex
	cpuPrevAt   time.Time
	cpuPrevTick float64
)

// processStats reads memory and CPU use of this process.  CPU needs /proc and
// is reported as -1 where it is not available.
func processStats(now time.Time) perfProcess {
	var m runtime.MemStats
	runtime.ReadMemStats(&m)

	p := perfProcess{
		HeapMB:     float64(m.HeapAlloc) / (1 << 20),
		Goroutines: runtime.NumGoroutine(),
		CPUPercent: -1,
	}

	if b, err := os.ReadFile("/proc/self/statm"); err == nil {
		if f := strings.Fields(string(b)); len(f) > 1 {
			if pages, err := strconv.ParseFloat(f[1], 64); err == nil {
				p.RSSMB = pages * float64(os.Getpagesize()) / (1 << 20)
			}
		}
	}

	ticks, ok := procCPUSeconds()
	if !ok {
		return p
	}

	cpuMu.Lock()
	defer cpuMu.Unlock()

	if !cpuPrevAt.IsZero() && now.Sub(cpuPrevAt) >= time.Second {
		p.CPUPercent = (ticks - cpuPrevTick) / now.Sub(cpuPrevAt).Seconds() * 100
	}
	if cpuPrevAt.IsZero() || now.Sub(cpuPrevAt) >= time.Second {
		cpuPrevAt, cpuPrevTick = now, ticks
	}

	return p
}

// procCPUSeconds returns user+system CPU seconds of this process.  It assumes
// the usual 100 clock ticks per second of Linux.
func procCPUSeconds() (secs float64, ok bool) {
	b, err := os.ReadFile("/proc/self/stat")
	if err != nil {
		return 0, false
	}

	s := string(b)
	// The command name is in parentheses and may contain spaces.
	end := strings.LastIndexByte(s, ')')
	if end < 0 {
		return 0, false
	}

	f := strings.Fields(s[end+1:])
	if len(f) < 13 {
		return 0, false
	}

	ut, err1 := strconv.ParseFloat(f[11], 64)
	st, err2 := strconv.ParseFloat(f[12], 64)
	if err1 != nil || err2 != nil {
		return 0, false
	}

	return (ut + st) / 100, true
}

// handlePerformance is the handler for the GET /control/performance HTTP API.
// Query parameter: seconds (window, 60 to 86400, default 900).
func (web *webAPI) handlePerformance(w http.ResponseWriter, r *http.Request) {
	secs, _ := strconv.Atoi(r.URL.Query().Get("seconds"))
	if secs < 60 || secs > 86400 {
		secs = 900
	}

	now := time.Now()
	from := now.Add(-time.Duration(secs) * time.Second)

	resp := summarizePerf(activityStats.since(from.UnixMilli()), from, now)
	resp.Process = processStats(now)

	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, resp)
}
