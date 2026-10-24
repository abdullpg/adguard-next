package querylog

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sync/atomic"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

// liveBufferSize is the number of entries that a live subscriber may have
// pending.  New entries are dropped for a subscriber whose buffer is full, so
// that adding entries never blocks.
const liveBufferSize = 256

// liveHeartbeatIvl is the interval between SSE keep-alive comments.  It keeps
// proxies and clients from closing an idle stream.
const liveHeartbeatIvl = 15 * time.Second

// liveSubscriber receives entries as they are added to the query log.
type liveSubscriber struct {
	// entries delivers new entries.  It is never closed.
	entries chan *logEntry

	// dropped counts the entries that were not delivered because entries was
	// full.
	dropped atomic.Uint64
}

// subscribe registers a new live subscriber.  The returned function removes it.
// It must be called exactly once.
func (l *queryLog) subscribe() (sub *liveSubscriber, unsubscribe func()) {
	sub = &liveSubscriber{
		entries: make(chan *logEntry, liveBufferSize),
	}

	l.subsMu.Lock()
	defer l.subsMu.Unlock()

	l.subs[sub] = struct{}{}
	l.subsLen.Store(int64(len(l.subs)))

	return sub, func() {
		l.subsMu.Lock()
		defer l.subsMu.Unlock()

		delete(l.subs, sub)
		l.subsLen.Store(int64(len(l.subs)))
	}
}

// notify delivers entry to every live subscriber without blocking.  It is
// called from [queryLog.Add] and must stay cheap when nobody is subscribed.
func (l *queryLog) notify(entry *logEntry) {
	if l.subsLen.Load() == 0 {
		return
	}

	l.subsMu.RLock()
	defer l.subsMu.RUnlock()

	for sub := range l.subs {
		select {
		case sub.entries <- entry:
		default:
			sub.dropped.Add(1)
		}
	}
}

// handleQueryLogStream is the handler for the GET /control/querylog/stream HTTP
// API.  It streams newly added entries as server-sent events.  Each entry is
// sent as an "entry" event with the same JSON as an item of GET
// /control/querylog.  When entries are dropped for this client, a "dropped"
// event carries the total count.
func (l *queryLog) handleQueryLogStream(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	if !l.isEnabled() {
		aghhttp.ErrorAndLog(
			ctx,
			l.logger,
			r,
			w,
			http.StatusConflict,
			"query log is disabled",
		)

		return
	}

	rc := http.NewResponseController(w)

	// The server's WriteTimeout would end a long-lived stream.  Clear the
	// deadline for this request only.  The error is ignored because the writer
	// may not support deadlines, and the stream still works without them.
	_ = rc.SetWriteDeadline(time.Time{})

	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-cache")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	err := rc.Flush()
	if err != nil {
		l.logger.ErrorContext(ctx, "starting query log stream", "err", err)

		return
	}

	sub, unsubscribe := l.subscribe()
	defer unsubscribe()

	heartbeat := time.NewTicker(liveHeartbeatIvl)
	defer heartbeat.Stop()

	var lastDropped uint64
	for {
		select {
		case <-ctx.Done():
			return
		case <-l.stopLive:
			return
		case entry := <-sub.entries:
			// Read the anonymization setting for every entry, so that a change
			// takes effect for streams that are already open.
			jsonEntry := l.entryToJSON(ctx, entry, l.anonymizer.Load())
			err = writeSSE(w, rc, "entry", jsonEntry)
		case <-heartbeat.C:
			err = writeSSEComment(w, rc, "keep-alive")
		}

		if err != nil {
			l.logger.DebugContext(ctx, "writing query log stream", "err", err)

			return
		}

		dropped := sub.dropped.Load()
		if dropped != lastDropped {
			lastDropped = dropped
			err = writeSSE(w, rc, "dropped", jobject{"total": dropped})
			if err != nil {
				l.logger.DebugContext(ctx, "writing query log stream", "err", err)

				return
			}
		}
	}
}

// writeSSE writes a single server-sent event with the given name and JSON-encoded
// data, and flushes it.
func writeSSE(w io.Writer, rc *http.ResponseController, event string, data any) (err error) {
	b, err := json.Marshal(data)
	if err != nil {
		return fmt.Errorf("marshaling %s event: %w", event, err)
	}

	_, err = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, b)
	if err != nil {
		return fmt.Errorf("writing %s event: %w", event, err)
	}

	return rc.Flush()
}

// writeSSEComment writes a server-sent comment, which clients ignore, and
// flushes it.  It keeps an idle connection alive.
func writeSSEComment(w io.Writer, rc *http.ResponseController, text string) (err error) {
	_, err = fmt.Fprintf(w, ": %s\n\n", text)
	if err != nil {
		return fmt.Errorf("writing comment: %w", err)
	}

	return rc.Flush()
}

// isEnabled returns true if the query log is enabled.
func (l *queryLog) isEnabled() (ok bool) {
	l.confMu.RLock()
	defer l.confMu.RUnlock()

	return l.conf.Enabled
}

// Entry is a minimal, stable view of a logged query for subscribers outside
// this package.  It intentionally omits everything that only makes sense
// inside the query log (raw DNS messages, internal rule objects, and so on).
type Entry struct {
	// Time is when the query was logged.
	Time time.Time

	// Domain is the queried host name, including the trailing dot DNS uses.
	Domain string

	// QType is the query type, for example "A" or "AAAA".
	QType string

	// Client identifies the requester: the client ID if the request carried
	// one, otherwise the client's IP address as text.
	Client string

	// Blocked is true if the request was filtered.
	Blocked bool

	// Reason is the filtering reason, as returned by
	// [filtering.Reason.String].
	Reason string

	// Service is the blocked-service name, set only when Reason is
	// "FilteredBlockedService".
	Service string

	// Elapsed is how long the request took to process.
	Elapsed time.Duration

	// Answer is the packed DNS response, or nil.  It is only read by
	// subscribers that need the resolved addresses.
	Answer []byte

	// Cached is true if the answer came from the DNS cache.
	Cached bool

	// Rule is the text of the first matching filtering rule, or empty.
	Rule string

	// ListID is the ID of the filter list that Rule came from.  0 means the
	// custom rules.
	ListID int64
}

// extSubscriber receives [Entry] values for a subscriber outside this
// package.  It mirrors liveSubscriber, but for the exported, decoupled type.
type extSubscriber struct {
	entries chan *Entry
	dropped atomic.Uint64
}

// Subscribe registers a new subscriber that receives every entry added to the
// query log from now on.  The returned function unregisters the subscriber
// and must be called exactly once.  Subscribe never blocks [queryLog.Add]: a
// subscriber that falls behind has entries dropped rather than delaying DNS
// traffic.
func (l *queryLog) Subscribe() (entries <-chan *Entry, unsubscribe func()) {
	sub := &extSubscriber{entries: make(chan *Entry, liveBufferSize)}

	l.extSubsMu.Lock()
	defer l.extSubsMu.Unlock()

	l.extSubs[sub] = struct{}{}
	l.extSubsLen.Store(int64(len(l.extSubs)))

	return sub.entries, func() {
		l.extSubsMu.Lock()
		defer l.extSubsMu.Unlock()

		delete(l.extSubs, sub)
		l.extSubsLen.Store(int64(len(l.extSubs)))
	}
}

// toExtEntry converts an internal log entry to the exported [Entry] shape.
func toExtEntry(entry *logEntry) (ext *Entry) {
	client := entry.ClientID
	if client == "" && entry.IP != nil {
		client = entry.IP.String()
	}

	var rule string
	var listID int64
	if len(entry.Result.Rules) > 0 && entry.Result.Rules[0] != nil {
		rule = entry.Result.Rules[0].Text
		listID = int64(entry.Result.Rules[0].FilterListID)
	}

	return &Entry{
		Time:    entry.Time,
		Cached:  entry.Cached,
		Rule:    rule,
		ListID:  listID,
		Domain:  entry.QHost,
		QType:   entry.QType,
		Client:  client,
		Blocked: entry.Result.IsFiltered,
		Reason:  entry.Result.Reason.String(),
		Service: entry.Result.ServiceName,
		Elapsed: entry.Elapsed,
		Answer:  entry.Answer,
	}
}

// notifyExt delivers entry to every external subscriber without blocking.  It
// is called from [queryLog.Add] and must stay cheap when nobody is
// subscribed.
func (l *queryLog) notifyExt(entry *logEntry) {
	if l.extSubsLen.Load() == 0 {
		return
	}

	ext := toExtEntry(entry)

	l.extSubsMu.RLock()
	defer l.extSubsMu.RUnlock()

	for sub := range l.extSubs {
		select {
		case sub.entries <- ext:
		default:
			sub.dropped.Add(1)
		}
	}
}
