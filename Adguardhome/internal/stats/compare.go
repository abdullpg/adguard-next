package stats

import (
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

// compareTopLimit is the number of blocked domains that are listed for each
// window in the comparison.
const compareTopLimit = 10

// compareWindow is the summary of one time window.
type compareWindow struct {
	// DNSQueries is the number of queries in the window.
	DNSQueries uint64 `json:"dns_queries"`

	// Blocked is the number of queries blocked by filtering in the window.
	Blocked uint64 `json:"blocked"`

	// BlockRatePct is the share of blocked queries in percent.  It is 0 when
	// there are no queries.
	BlockRatePct float64 `json:"block_rate_pct"`

	// AvgProcessingTime is the average processing time in seconds, the same
	// unit as in GET /control/stats.
	AvgProcessingTime float64 `json:"avg_processing_time"`

	// TopBlocked lists the most blocked domains, most blocked first.
	TopBlocked []string `json:"top_blocked_domains"`
}

// compareDelta is the change from the previous window to the current one.
type compareDelta struct {
	// DNSQueriesPct is the change of DNSQueries in percent.  It is 0 when the
	// previous window has no queries.
	DNSQueriesPct float64 `json:"dns_queries_pct"`

	// BlockedPct is the change of Blocked in percent.  It is 0 when the
	// previous window has no blocked queries.
	BlockedPct float64 `json:"blocked_pct"`

	// BlockRatePoints is the change of BlockRatePct in percentage points.
	BlockRatePoints float64 `json:"block_rate_points"`

	// NewBlockedDomains are domains that are among the most blocked in the
	// current window but not in the previous one.
	NewBlockedDomains []string `json:"new_blocked_domains"`

	// GoneBlockedDomains are domains that were among the most blocked in the
	// previous window but not in the current one.
	GoneBlockedDomains []string `json:"gone_blocked_domains"`
}

// compareResp is the response of GET /control/stats/compare.
type compareResp struct {
	// Current is the summary of the most recent window.
	Current compareWindow `json:"current"`

	// Previous is the summary of the window before the current one, with the
	// same length.
	Previous compareWindow `json:"previous"`

	// Delta is the change from Previous to Current.
	Delta compareDelta `json:"delta"`

	// Note explains the limits of the comparison.
	Note string `json:"note"`
}

// compareNote explains the limits of the comparison.
const compareNote = "The top blocked domains are only among the most blocked " +
	"ones, so a domain that is new or gone may have a count just under the " +
	"limit.  Both windows have the same length."

// flattenTop returns the blocked domains of the top lists with their counts
// summed, most blocked first.
func flattenTop(tops []topAddrs) (names []string, counts map[string]uint64) {
	counts = map[string]uint64{}
	for _, m := range tops {
		for name, n := range m {
			counts[name] += n
		}
	}

	names = make([]string, 0, len(counts))
	for name := range counts {
		names = append(names, name)
	}

	slices.SortFunc(names, func(a, b string) int {
		if counts[a] != counts[b] {
			if counts[a] > counts[b] {
				return -1
			}

			return 1
		}

		return strings.Compare(a, b)
	})

	return names, counts
}

// summarizeWindow builds the summary of one window from its statistics.
func summarizeWindow(data *StatsResp) (w compareWindow, names []string) {
	names, _ = flattenTop(data.TopBlocked)

	w = compareWindow{
		DNSQueries:        data.NumDNSQueries,
		Blocked:           data.NumBlockedFiltering,
		AvgProcessingTime: data.AvgProcessingTime,
		TopBlocked:        slices.Clone(names[:min(compareTopLimit, len(names))]),
	}

	if w.DNSQueries > 0 {
		w.BlockRatePct = float64(w.Blocked) * 100 / float64(w.DNSQueries)
	}

	return w, names
}

// changePct returns the change from prev to cur in percent, or 0 when prev is
// 0.
func changePct(prev, cur uint64) (pct float64) {
	if prev == 0 {
		return 0
	}

	return (float64(cur) - float64(prev)) * 100 / float64(prev)
}

// buildCompare compares the statistics of the previous and the current window.
// It never returns nil slices, so that the JSON has arrays.
func buildCompare(prev, cur *StatsResp) (resp *compareResp) {
	prevSum, prevNames := summarizeWindow(prev)
	curSum, curNames := summarizeWindow(cur)

	prevSet := make(map[string]bool, len(prevNames))
	for _, n := range prevNames {
		prevSet[n] = true
	}

	curSet := make(map[string]bool, len(curNames))
	for _, n := range curNames {
		curSet[n] = true
	}

	delta := compareDelta{
		DNSQueriesPct:      changePct(prevSum.DNSQueries, curSum.DNSQueries),
		BlockedPct:         changePct(prevSum.Blocked, curSum.Blocked),
		BlockRatePoints:    curSum.BlockRatePct - prevSum.BlockRatePct,
		NewBlockedDomains:  []string{},
		GoneBlockedDomains: []string{},
	}

	for _, n := range curNames {
		if !prevSet[n] && len(delta.NewBlockedDomains) < compareTopLimit {
			delta.NewBlockedDomains = append(delta.NewBlockedDomains, n)
		}
	}

	for _, n := range prevNames {
		if !curSet[n] && len(delta.GoneBlockedDomains) < compareTopLimit {
			delta.GoneBlockedDomains = append(delta.GoneBlockedDomains, n)
		}
	}

	return &compareResp{
		Current:  curSum,
		Previous: prevSum,
		Delta:    delta,
		Note:     compareNote,
	}
}

// compareData loads two windows of window hours each, the current one and the
// one before it, and compares them.  It returns false if the data is not
// available.
func (s *StatsCtx) compareData(window uint32) (resp *compareResp, ok bool) {
	units, curID := s.loadUnits(2 * window)
	if units == nil {
		return nil, false
	}

	prev := s.dataFromUnits(units[:window], curID)
	cur := s.dataFromUnits(units[window:], curID)

	return buildCompare(prev, cur), true
}

// handleStatsCompare is the handler for the GET /control/stats/compare HTTP API.
// The recent parameter is the length of each window, in milliseconds.  Both
// windows must fit in the statistics limit, so the largest value is half of it.
func (s *StatsCtx) handleStatsCompare(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	l := s.logger

	var limit = s.limitOrZero()

	window, err := parseRecent(r.URL.Query().Get(queryKeyRecent), limit/2)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, l, r, w, http.StatusBadRequest, "%s", err)

		return
	}

	resp, ok := s.compareData(uint32(window.Hours()))
	if !ok {
		aghhttp.ErrorAndLog(ctx, l, r, w, http.StatusInternalServerError, "couldn't get statistics data")

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, l, w, r, resp)
}

// limitOrZero returns the statistics limit under the configuration lock.
func (s *StatsCtx) limitOrZero() (limit time.Duration) {
	s.confMu.RLock()
	defer s.confMu.RUnlock()

	return s.limit
}
