package home

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

const (
	// speedtestDownURL serves a download of a given size.  The transfer goes
	// through whatever route the system uses, so with WARP on it is measured
	// through the tunnel.
	speedtestDownURL = "https://speed.cloudflare.com/__down"
	speedtestUpURL   = "https://speed.cloudflare.com/__up"

	speedtestDownBytes = 10 * 1000 * 1000
	speedtestUpBytes   = 2 * 1000 * 1000

	speedtestTimeout = 90 * time.Second
	speedtestKeep    = 100

	// speedtestCheckInterval is how often the scheduler checks whether a run is due.
	speedtestCheckInterval = time.Minute
)

// speedtestIntervals are the only allowed intervals, in minutes.  A fixed list
// keeps the schedule predictable and the load limited.
var speedtestIntervals = map[int]bool{30: true, 60: true, 360: true, 1440: true}

// speedtestConfig is the saved setting.  Enabled is false by default.
type speedtestConfig struct {
	Enabled         bool `json:"enabled"`
	IntervalMinutes int  `json:"interval_minutes"`
}

// speedtestResult is one measurement.
type speedtestResult struct {
	At       int64   `json:"at"`
	DownMbps float64 `json:"down_mbps"`
	UpMbps   float64 `json:"up_mbps"`
	Error    string  `json:"error,omitempty"`
}

// speedtestStore holds the setting and the results.  Both are saved to a file
// in the work directory.
type speedtestStore struct {
	mu      sync.Mutex
	cfg     speedtestConfig
	results []speedtestResult
	running bool
	path    string
	client  *http.Client
	once    sync.Once
}

// speedTests is the process-wide store.
var speedTests = &speedtestStore{
	cfg:    speedtestConfig{IntervalMinutes: 360},
	client: &http.Client{Timeout: speedtestTimeout},
}

// speedtestFile is the JSON form saved to disk.
type speedtestFile struct {
	Config  speedtestConfig   `json:"config"`
	Results []speedtestResult `json:"results"`
}

// start loads the saved state from dir and starts the scheduler once.
func (s *speedtestStore) start(dir string) {
	s.once.Do(func() {
		s.path = filepath.Join(dir, "speedtest.json")
		s.load()
		go s.schedule()
	})
}

func (s *speedtestStore) load() {
	b, err := os.ReadFile(s.path)
	if err != nil {
		return
	}

	var f speedtestFile
	if err = json.Unmarshal(b, &f); err != nil {
		return
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	if speedtestIntervals[f.Config.IntervalMinutes] {
		s.cfg = f.Config
	}
	s.results = f.Results
	if len(s.results) > speedtestKeep {
		s.results = s.results[len(s.results)-speedtestKeep:]
	}
}

// save writes the state atomically.  The caller must not hold s.mu.
func (s *speedtestStore) save() (err error) {
	if s.path == "" {
		return nil
	}

	s.mu.Lock()
	b, err := json.Marshal(speedtestFile{Config: s.cfg, Results: s.results})
	s.mu.Unlock()
	if err != nil {
		return err
	}

	tmp := s.path + ".tmp"
	if err = os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}

	return os.Rename(tmp, s.path)
}

// lastRun returns the time of the most recent result, or the zero time.
func (s *speedtestStore) lastRun() time.Time {
	if len(s.results) == 0 {
		return time.Time{}
	}

	return time.UnixMilli(s.results[len(s.results)-1].At)
}

// due reports whether a scheduled run should start now.
func (s *speedtestStore) due(now time.Time) bool {
	s.mu.Lock()
	defer s.mu.Unlock()

	if !s.cfg.Enabled || s.running {
		return false
	}

	interval := time.Duration(s.cfg.IntervalMinutes) * time.Minute

	return now.Sub(s.lastRun()) >= interval
}

// schedule checks once a minute whether a run is due.
func (s *speedtestStore) schedule() {
	t := time.NewTicker(speedtestCheckInterval)
	defer t.Stop()

	for now := range t.C {
		if s.due(now) {
			_, _ = s.run(context.Background())
		}
	}
}

// run measures download and upload once.  It returns an error if another run is
// already in progress.
func (s *speedtestStore) run(ctx context.Context) (res speedtestResult, err error) {
	s.mu.Lock()
	if s.running {
		s.mu.Unlock()

		return res, fmt.Errorf("a speed test is already running")
	}
	s.running = true
	s.mu.Unlock()

	defer func() {
		s.mu.Lock()
		s.running = false
		s.mu.Unlock()
	}()

	res = speedtestResult{At: time.Now().UnixMilli()}

	down, derr := s.measureDown(ctx)
	up, uerr := s.measureUp(ctx)

	res.DownMbps = down
	res.UpMbps = up
	if derr != nil {
		res.Error = fmt.Sprintf("download: %s", derr)
	} else if uerr != nil {
		res.Error = fmt.Sprintf("upload: %s", uerr)
	}

	s.mu.Lock()
	s.results = append(s.results, res)
	if len(s.results) > speedtestKeep {
		s.results = s.results[len(s.results)-speedtestKeep:]
	}
	s.mu.Unlock()

	s.save()

	return res, nil
}

// measureDown returns the download speed in Mbit/s.
func (s *speedtestStore) measureDown(ctx context.Context) (mbps float64, err error) {
	url := fmt.Sprintf("%s?bytes=%d", speedtestDownURL, speedtestDownBytes)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return 0, err
	}

	start := time.Now()
	resp, err := s.client.Do(req)
	if err != nil {
		return 0, err
	}
	defer func() { _ = resp.Body.Close() }()

	n, err := io.Copy(io.Discard, resp.Body)
	if err != nil {
		return 0, err
	}

	return mbpsOf(n, time.Since(start)), nil
}

// measureUp returns the upload speed in Mbit/s.
func (s *speedtestStore) measureUp(ctx context.Context) (mbps float64, err error) {
	body := bytes.NewReader(make([]byte, speedtestUpBytes))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, speedtestUpURL, body)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Content-Type", "application/octet-stream")

	start := time.Now()
	resp, err := s.client.Do(req)
	if err != nil {
		return 0, err
	}
	defer func() { _ = resp.Body.Close() }()

	_, _ = io.Copy(io.Discard, resp.Body)

	return mbpsOf(speedtestUpBytes, time.Since(start)), nil
}

// mbpsOf converts bytes over a duration to Mbit/s.
func mbpsOf(n int64, d time.Duration) float64 {
	if d <= 0 {
		return 0
	}

	return float64(n) * 8 / d.Seconds() / 1e6
}

// speedtestStateResp is the response of GET /control/speedtest.
type speedtestStateResp struct {
	Enabled         bool              `json:"enabled"`
	IntervalMinutes int               `json:"interval_minutes"`
	Running         bool              `json:"running"`
	Results         []speedtestResult `json:"results"`
}

func (s *speedtestStore) state() *speedtestStateResp {
	s.mu.Lock()
	defer s.mu.Unlock()

	return &speedtestStateResp{
		Enabled:         s.cfg.Enabled,
		IntervalMinutes: s.cfg.IntervalMinutes,
		Running:         s.running,
		Results:         append([]speedtestResult{}, s.results...),
	}
}

// handleSpeedtestGet is the handler for the GET /control/speedtest HTTP API.
func (web *webAPI) handleSpeedtestGet(w http.ResponseWriter, r *http.Request) {
	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, speedTests.state())
}

// speedtestConfigReq is the body of PUT /control/speedtest/config.
type speedtestConfigReq struct {
	Enabled         bool `json:"enabled"`
	IntervalMinutes int  `json:"interval_minutes"`
}

// handleSpeedtestConfig is the handler for the PUT /control/speedtest/config HTTP API.
func (web *webAPI) handleSpeedtestConfig(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	req := &speedtestConfigReq{}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(req); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "speedtest: reading req: %s", err)

		return
	}

	if !speedtestIntervals[req.IntervalMinutes] {
		aghhttp.ErrorAndLog(
			ctx,
			web.logger,
			r,
			w,
			http.StatusBadRequest,
			"speedtest: interval_minutes must be 30, 60, 360, or 1440",
		)

		return
	}

	speedTests.mu.Lock()
	speedTests.cfg = speedtestConfig{Enabled: req.Enabled, IntervalMinutes: req.IntervalMinutes}
	speedTests.mu.Unlock()

	if err := speedTests.save(); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "speedtest: saving: %s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, speedTests.state())
}

// handleSpeedtestRun is the handler for the POST /control/speedtest/run HTTP API.
// It runs one measurement now, even when the schedule is off.
func (web *webAPI) handleSpeedtestRun(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	res, err := speedTests.run(ctx)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusConflict, "speedtest: %s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, res)
}
