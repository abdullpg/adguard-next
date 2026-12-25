package appnet

import (
	"path/filepath"
	"sync"
	"time"
)

var (
	startOnce sync.Once
	stopOnce  sync.Once
	stop      = make(chan struct{})
	done      = make(chan struct{})
	started   bool
)

// Start begins measuring.  dir is the Sluice work directory.  It never fails:
// a problem is reported in the snapshot instead.
func Start(dir string) {
	startOnce.Do(func() {
		path := filepath.Join(dir, "app-traffic.json")
		std.load(path)

		closeTrace, err := startTrace(sessionName, std)

		std.mu.Lock()
		std.on = err == nil
		std.event = time.Now()
		if err != nil {
			std.reason = err.Error()
		}
		std.mu.Unlock()

		if err != nil {
			return
		}

		started = true
		go run(path, closeTrace)
	})
}

func run(path string, closeTrace func()) {
	defer close(done)

	t := time.NewTicker(tick)
	defer t.Stop()

	last, saved := time.Now(), time.Now()
	for {
		select {
		case <-stop:
			closeTrace()
			std.save(path)

			return
		case now := <-t.C:
			std.roll(now, now.Sub(last), openConns())
			last = now

			if now.Sub(saved) >= time.Minute {
				std.save(path)
				saved = now
			}
		}
	}
}

// Close stops the trace session and saves the totals.  Windows keeps a trace
// session alive after the process, so this must run on shutdown.
func Close() {
	if !started {
		return
	}

	stopOnce.Do(func() { close(stop) })
	<-done
}

// Current returns the current state.
func Current() (s *Snapshot) { return std.snapshot(time.Now()) }
