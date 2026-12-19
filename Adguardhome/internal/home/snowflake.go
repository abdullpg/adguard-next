package home

// snowflake.go: proxy Snowflake (Tor Project) yang berjalan di dalam Sluice.
// Mati secara bawaan; hanya menyala kalau pengguna menyalakannya di panel.

import (
	"encoding/json"
	"log"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"gitlab.torproject.org/tpo/anti-censorship/pluggable-transports/ptutil/safelog"
	"gitlab.torproject.org/tpo/anti-censorship/pluggable-transports/snowflake/v2/common/event"
	sflib "gitlab.torproject.org/tpo/anti-censorship/pluggable-transports/snowflake/v2/proxy/lib"
)

const (
	snowflakeFile        = "snowflake.json"
	snowflakeDefaultCap  = 10
	snowflakeMaxCap      = 100
	snowflakeStatsPeriod = time.Minute
)

// snowflakeConfig is the persisted setting.
type snowflakeConfig struct {
	Enabled  bool `json:"enabled"`
	Capacity uint `json:"capacity"`
}

// snowflakeStatus is the JSON representation of the proxy state.  The counters
// cover the time since Sluice started.
type snowflakeStatus struct {
	snowflakeConfig

	Running   bool   `json:"running"`
	Ready     bool   `json:"ready"`
	NATType   string `json:"nat_type"`
	Active    int    `json:"active"`
	Served    int    `json:"served"`
	Failed    int    `json:"failed"`
	DownBytes int64  `json:"down_bytes"`
	UpBytes   int64  `json:"up_bytes"`
}

// snowflakeService starts and stops the proxy and counts its events.
type snowflakeService struct {
	logger *slog.Logger

	mu     sync.Mutex
	path   string
	status snowflakeStatus
	proxy  *sflib.SnowflakeProxy
	// stopping is true when the running proxy must stop as soon as it can.
	stopping bool

	scrub sync.Once
}

// snowflake is the only proxy instance; the library keeps global state.
var snowflake = &snowflakeService{}

// start loads the saved setting and starts the proxy if it was enabled.
func (s *snowflakeService) start(dataDir string, logger *slog.Logger) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.logger = logger
	s.path = filepath.Join(dataDir, snowflakeFile)
	s.status.snowflakeConfig = snowflakeConfig{Capacity: snowflakeDefaultCap}
	if b, err := os.ReadFile(s.path); err == nil {
		_ = json.Unmarshal(b, &s.status.snowflakeConfig)
	}

	s.applyLocked()
}

// set saves and applies a new setting.
func (s *snowflakeService) set(conf snowflakeConfig) (err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if conf.Capacity == 0 || conf.Capacity > snowflakeMaxCap {
		conf.Capacity = snowflakeDefaultCap
	}

	b, err := json.Marshal(conf)
	if err != nil {
		return err
	}

	err = os.WriteFile(s.path, b, 0o600)
	if err != nil {
		return err
	}

	// A running proxy cannot change its capacity, so restart it.
	restart := conf.Capacity != s.status.Capacity
	s.status.snowflakeConfig = conf
	if restart || !conf.Enabled {
		s.stopLocked()
	}
	s.applyLocked()

	return nil
}

// applyLocked starts the proxy if it is enabled and not running.  A proxy that
// is still shutting down is started again by run once it has returned.  s.mu
// must be locked.
func (s *snowflakeService) applyLocked() {
	if !s.status.Enabled || s.proxy != nil {
		return
	}

	// The library logs through the standard logger and may print addresses.
	s.scrub.Do(func() { log.SetOutput(&safelog.LogScrubber{Output: log.Writer()}) })

	dispatcher := event.NewSnowflakeEventDispatcher()
	dispatcher.AddSnowflakeEventListener(s)
	proxy := &sflib.SnowflakeProxy{
		Capacity:                   s.status.Capacity,
		ProxyType:                  "standalone",
		RelayDomainNamePattern:     "snowflake.torproject.net$",
		NATTypeMeasurementInterval: 24 * time.Hour,
		SummaryInterval:            snowflakeStatsPeriod,
		EventDispatcher:            dispatcher,
	}

	s.proxy, s.stopping = proxy, false
	s.status.Running, s.status.Ready, s.status.Active = true, false, 0

	go s.run(proxy)
}

// run blocks while the proxy works.
func (s *snowflakeService) run(proxy *sflib.SnowflakeProxy) {
	err := proxy.Start()

	s.mu.Lock()
	defer s.mu.Unlock()

	s.proxy = nil
	s.status.Running, s.status.Ready, s.status.Active = false, false, 0
	if err != nil {
		s.logger.Error("snowflake proxy stopped", "err", err)

		return
	}

	s.applyLocked()
}

// stopLocked asks the running proxy to stop.  Stop panics before Start has
// prepared the proxy, so an early request is remembered until then.  s.mu must
// be locked.
func (s *snowflakeService) stopLocked() {
	if s.proxy == nil || s.stopping {
		return
	}

	s.stopping = true
	if s.status.Ready {
		s.proxy.Stop()
	}
}

// type check
var _ event.SnowflakeEventReceiver = (*snowflakeService)(nil)

// OnNewSnowflakeEvent implements the [event.SnowflakeEventReceiver] interface.
func (s *snowflakeService) OnNewSnowflakeEvent(e event.SnowflakeEvent) {
	s.mu.Lock()
	defer s.mu.Unlock()

	switch e := e.(type) {
	case event.EventOnCurrentNATTypeDetermined:
		// The first of these comes after Start has prepared the proxy.
		s.status.NATType = e.CurNATType
		if !s.status.Ready {
			s.status.Ready = true
			if s.stopping {
				s.proxy.Stop()
			}
		}
	case event.EventOnProxyClientConnected:
		s.status.Active++
	case event.EventOnProxyConnectionOver:
		s.status.Active = max(s.status.Active-1, 0)
		s.status.Served++
	case event.EventOnProxyConnectionFailed:
		s.status.Failed++
	case event.EventOnProxyStats:
		s.status.DownBytes += toBytes(e.InboundBytes, e.InboundUnit)
		s.status.UpBytes += toBytes(e.OutboundBytes, e.OutboundUnit)
	}
}

// toBytes converts a traffic amount reported by the library.
func toBytes(n int64, unit string) (b int64) {
	switch unit {
	case "KB":
		return n * 1000
	case "MB":
		return n * 1000 * 1000
	case "GB":
		return n * 1000 * 1000 * 1000
	default:
		return n
	}
}

// snapshot returns the current state.
func (s *snowflakeService) snapshot() (status snowflakeStatus) {
	s.mu.Lock()
	defer s.mu.Unlock()

	return s.status
}

// handleSnowflakeStatus is the handler for the GET /control/snowflake/status
// HTTP API.
func (web *webAPI) handleSnowflakeStatus(w http.ResponseWriter, r *http.Request) {
	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, snowflake.snapshot())
}

// handleSnowflakeSet is the handler for the PUT /control/snowflake/config HTTP
// API.
func (web *webAPI) handleSnowflakeSet(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	conf := snowflakeConfig{}
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&conf)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "snowflake: reading req: %s", err)

		return
	}

	err = snowflake.set(conf)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "snowflake: %s", err)

		return
	}

	web.handleSnowflakeStatus(w, r)
}
