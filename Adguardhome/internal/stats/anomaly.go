package stats

import (
	"math"
	"net/http"
	"strings"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

// Thresholds for the DGA-like score.  A name whose second-level label is long,
// random-looking, and digit-heavy scores high.
const (
	// dgaMinLabelLen is the shortest label that is scored at all.  Short labels
	// are common in real names.
	dgaMinLabelLen = 10

	// dgaEntropyThreshold is the Shannon entropy in bits per character above
	// which a label looks random.
	dgaEntropyThreshold = 3.3

	// dgaFlagScore is the score from which a domain is reported.
	dgaFlagScore = 0.5
)

// anomalyKind is the reason why a domain is reported.
type anomalyKind string

// Kinds of anomalies.
const (
	// anomalyNewBlocked is a domain that is among the most blocked now and was
	// not before.
	anomalyNewBlocked anomalyKind = "new_blocked"

	// anomalyDGALike is a queried domain whose name looks generated.
	anomalyDGALike anomalyKind = "dga_like"
)

// anomaly is one reported domain.
type anomaly struct {
	// Domain is the domain name.
	Domain string `json:"domain"`

	// Kind is the reason why the domain is reported.
	Kind anomalyKind `json:"kind"`

	// Score is between 0 and 1.  It is 1 for the strongest signal.
	Score float64 `json:"score"`

	// SuggestedAction is the action that the user may approve.  Nothing is
	// applied automatically.
	SuggestedAction string `json:"suggested_action"`
}

// anomalyResp is the response of GET /control/anomalies.
type anomalyResp struct {
	// Anomalies are the reported domains, highest score first.
	Anomalies []anomaly `json:"anomalies"`

	// Note explains the limits of the analysis.
	Note string `json:"note"`
}

// anomalyNote explains the limits of the analysis.
const anomalyNote = "Scores are heuristics. Nothing is blocked automatically; " +
	"each suggestion needs approval."

// shannonEntropy returns the entropy of s in bits per character.
func shannonEntropy(s string) (e float64) {
	if s == "" {
		return 0
	}

	counts := map[rune]int{}
	var n int
	for _, r := range s {
		counts[r]++
		n++
	}

	for _, c := range counts {
		p := float64(c) / float64(n)
		e -= p * math.Log2(p)
	}

	return e
}

// dgaScore returns a score between 0 and 1 for how generated the domain looks.
// Every label except the top-level one is scored, and the highest score is
// returned.  Labels that are too short to judge score 0.
func dgaScore(domain string) (score float64) {
	labels := strings.Split(strings.TrimSuffix(domain, "."), ".")
	for _, label := range labels[:max(0, len(labels)-1)] {
		score = max(score, labelScore(label))
	}

	return score
}

// labelScore returns the score of one label.  See [dgaScore].
func labelScore(label string) (score float64) {
	if len(label) < dgaMinLabelLen {
		return 0
	}

	var digits int
	for _, r := range label {
		if r >= '0' && r <= '9' {
			digits++
		}
	}

	entropy := shannonEntropy(label)
	if entropy < dgaEntropyThreshold {
		return 0
	}

	// Entropy and digit share each add to the score.  The result is capped at 1.
	entropyPart := math.Min((entropy-dgaEntropyThreshold)/1.2, 1)
	digitPart := float64(digits) / float64(len(label))

	return math.Min(0.7*entropyPart+0.3*digitPart+0.1, 1)
}

// findAnomalies collects the anomalies from the comparison and the queried
// domains of the current window.  Domains that are already reported as new
// blocked are not repeated as DGA-like.
func findAnomalies(cmp *compareResp, queried []string) (out []anomaly) {
	// Never nil, so that the JSON response has [] and not null.
	out = []anomaly{}
	reported := map[string]bool{}
	for _, d := range cmp.Delta.NewBlockedDomains {
		reported[d] = true
		out = append(out, anomaly{
			Domain:          d,
			Kind:            anomalyNewBlocked,
			Score:           0.5,
			SuggestedAction: "review: this domain is newly among the most blocked",
		})
	}

	for _, d := range queried {
		if reported[d] {
			continue
		}

		if s := dgaScore(d); s >= dgaFlagScore {
			out = append(out, anomaly{
				Domain:          d,
				Kind:            anomalyDGALike,
				Score:           s,
				SuggestedAction: "block after review: the name looks generated",
			})
		}
	}

	// Stable order: highest score first, then by domain.
	sortAnomalies(out)

	return out
}

// sortAnomalies sorts by score, highest first, then by domain name.
func sortAnomalies(a []anomaly) {
	for i := 1; i < len(a); i++ {
		for j := i; j > 0 && lessAnomaly(a[j], a[j-1]); j-- {
			a[j], a[j-1] = a[j-1], a[j]
		}
	}
}

// lessAnomaly reports whether x comes before y.
func lessAnomaly(x, y anomaly) bool {
	if x.Score != y.Score {
		return x.Score > y.Score
	}

	return x.Domain < y.Domain
}

// handleAnomalies is the handler for the GET /control/anomalies HTTP API.  It
// uses the same recent parameter as GET /control/stats/compare.
func (s *StatsCtx) handleAnomalies(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	l := s.logger

	window, err := parseRecent(r.URL.Query().Get(queryKeyRecent), s.limitOrZero()/2)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, l, r, w, http.StatusBadRequest, "%s", err)

		return
	}

	units, curID := s.loadUnits(2 * uint32(window.Hours()))
	if units == nil {
		aghhttp.ErrorAndLog(ctx, l, r, w, http.StatusInternalServerError, "couldn't get statistics data")

		return
	}

	h := uint32(window.Hours())
	prev := s.dataFromUnits(units[:h], curID)
	cur := s.dataFromUnits(units[h:], curID)

	queried := make([]string, 0, len(cur.TopQueried))
	names, _ := flattenTop(cur.TopQueried)
	queried = append(queried, names...)

	out := findAnomalies(buildCompare(prev, cur), queried)

	aghhttp.WriteJSONResponseOK(ctx, l, w, r, anomalyResp{
		Anomalies: out,
		Note:      anomalyNote,
	})
}
