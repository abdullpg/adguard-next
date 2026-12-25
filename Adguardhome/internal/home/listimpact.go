package home

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

// maxListSize is the largest filter list that is tested.
const maxListSize = 16 << 20

// handleListImpact is the handler for the POST /control/filtering/list_impact
// HTTP API.  It downloads a filter list and replays recorded queries against
// it.  Nothing is added.
func (web *webAPI) handleListImpact(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	fail := func(code int, format string, args ...any) {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, code, "list impact: "+format, args...)
	}

	req := struct {
		URL string `json:"url"`
	}{}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&req); err != nil {
		fail(http.StatusBadRequest, "reading req: %s", err)

		return
	}

	u, err := url.Parse(req.URL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		fail(http.StatusBadRequest, "the address must start with http:// or https://")

		return
	}

	get, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		fail(http.StatusBadRequest, "%s", err)

		return
	}

	res, err := (&http.Client{Timeout: 30 * time.Second}).Do(get)
	if err != nil {
		fail(http.StatusBadGateway, "downloading: %s", err)

		return
	}
	defer func() { _ = res.Body.Close() }()

	body, err := io.ReadAll(io.LimitReader(res.Body, maxListSize+1))
	if res.StatusCode != http.StatusOK || err != nil || len(body) > maxListSize {
		fail(http.StatusBadGateway, "downloading: status %d, or the list is over 16 MB", res.StatusCode)

		return
	}

	recs := activityStats.since(time.Now().Add(-ruleImpactWindow).UnixMilli())
	resp := analyzeRuleImpact(recs, nil, strings.Split(string(body), "\n"))
	// Duplicates inside a third party list are not the user's to fix.
	resp.Duplicates, resp.Conflicts = []string{}, []string{}
	resp.Note = "Replays your recorded queries from the last 7 days against this list alone. " +
		"Your allow rules and allowlists are not applied, so fewer may really be blocked."

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, resp)
}
