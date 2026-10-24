package querylog

import (
	"net/http"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

// packetResp is the response of GET /control/querylog/packet.
type packetResp struct {
	Time      string         `json:"time"`
	Source    string         `json:"source"`
	HasOrig   bool           `json:"has_original"`
	Length    int            `json:"length"`
	Bytes     []byte         `json:"bytes"`
	Tree      []packetNode   `json:"tree"`
	Expert    []packetExpert `json:"expert"`
	Upstream  string         `json:"upstream,omitempty"`
	Protocol  string         `json:"protocol"`
	Cached    bool           `json:"cached"`
	ElapsedMs float64        `json:"elapsed_ms"`
	ECS       string         `json:"ecs,omitempty"`
}

// handlePacket is the handler for the GET /control/querylog/packet HTTP API.
// It decodes the stored response of one query, found by its exact time.  Query
// parameters: time (RFC 3339 with nanoseconds, as in the log), which ("answer",
// the default, or "original" for the upstream response before filtering).
func (l *queryLog) handlePacket(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	q := r.URL.Query()

	at, err := time.Parse(time.RFC3339Nano, q.Get("time"))
	if err != nil {
		aghhttp.ErrorAndLog(ctx, l.logger, r, w, http.StatusBadRequest, "time: %s", err)

		return
	}

	params := newSearchParams()
	params.olderThan = at.Add(time.Nanosecond)
	params.limit = 1

	var entries []*logEntry
	func() {
		l.confMu.RLock()
		defer l.confMu.RUnlock()

		entries, _ = l.search(ctx, params)
	}()

	if len(entries) == 0 || !entries[0].Time.Equal(at) {
		aghhttp.ErrorAndLog(ctx, l.logger, r, w, http.StatusNotFound, "no query at this time")

		return
	}

	e := entries[0]
	source, wire := "answer", e.Answer
	if q.Get("which") == "original" && len(e.OrigAnswer) > 0 {
		source, wire = "original", e.OrigAnswer
	}

	if len(wire) == 0 {
		aghhttp.ErrorAndLog(ctx, l.logger, r, w, http.StatusNotFound, "no response is stored for this query")

		return
	}

	m, tree, err := decodePacket(wire)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, l.logger, r, w, http.StatusUnprocessableEntity, "decoding stored response: %s", err)

		return
	}

	elapsed := float64(e.Elapsed) / float64(time.Millisecond)
	aghhttp.WriteJSONResponseOK(ctx, l.logger, w, r, packetResp{
		Time:      e.Time.Format(time.RFC3339Nano),
		Source:    source,
		HasOrig:   len(e.OrigAnswer) > 0,
		Length:    len(wire),
		Bytes:     wire,
		Tree:      tree,
		Expert:    packetExperts(m, elapsed, e.Cached, len(e.OrigAnswer) > 0),
		Upstream:  e.Upstream,
		Protocol:  string(e.ClientProto),
		Cached:    e.Cached,
		ElapsedMs: elapsed,
		ECS:       e.ReqECS,
	})
}
