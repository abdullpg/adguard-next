package querylog

import (
	"context"
	"time"
)

const (
	replayPage = 500

	// replayMax bounds how many entries one replay reads.
	replayMax = 500000
)

// Replay calls fn for every stored entry with since <= Time < before, newest
// first.  It stops early when ctx is done or after replayMax entries.  It reads
// the memory buffer and the log files the same way the HTTP search does.
func (l *queryLog) Replay(ctx context.Context, since, before time.Time, fn func(*Entry)) {
	cursor := before

	for n := 0; n < replayMax && ctx.Err() == nil; {
		params := newSearchParams()
		params.olderThan = cursor
		params.limit = replayPage

		var entries []*logEntry
		func() {
			l.confMu.RLock()
			defer l.confMu.RUnlock()

			entries, _ = l.search(ctx, params)
		}()

		if len(entries) == 0 {
			return
		}

		for _, e := range entries {
			if e.Time.Before(since) {
				return
			}

			fn(toExtEntry(e))
			n++
		}

		next := entries[len(entries)-1].Time
		if !next.Before(cursor) {
			return
		}

		cursor = next
	}
}
