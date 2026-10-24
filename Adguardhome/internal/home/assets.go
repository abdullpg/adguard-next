package home

import (
	"compress/gzip"
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

// assetCheckInterval is how often missing or failed assets are retried.  An
// asset that is already present and valid is never re-downloaded by this
// loop: this only self-heals a transient network failure, it is not an
// auto-update feature.
const assetCheckInterval = 6 * time.Hour

// assetDownloadTimeout bounds one file's download.  Sluice keeps working
// without any of these assets, so a stuck download must not hang forever.
const assetDownloadTimeout = 5 * time.Minute

// Size ceilings for fetched assets.  The sources are fixed HTTPS hosts, but a
// compromised or misbehaving host must not be able to fill the data disk, so
// both the download and the gzip expansion are bounded.
const (
	assetMaxDownload   = 512 << 20
	assetMaxDecompress = 1 << 30
)

// copyCapped copies src to dst and fails if src holds more than limit bytes.
func copyCapped(dst io.Writer, src io.Reader, limit int64) (err error) {
	n, err := io.Copy(dst, io.LimitReader(src, limit+1))
	if err != nil {
		return err
	}
	if n > limit {
		return fmt.Errorf("exceeds %d bytes", limit)
	}

	return nil
}

// assetStatusState is the state of one asset, for display.
type assetStatusState string

const (
	assetStatePresent   assetStatusState = "present"
	assetStateMissing   assetStatusState = "missing"
	assetStateFetching  assetStatusState = "fetching"
	assetStateFailed    assetStatusState = "failed"
	assetStateUnmanaged assetStatusState = "unmanaged"
)

// assetInfo describes one asset Sluice can use once it is present.
type assetInfo struct {
	// ID is a short, stable identifier, for example "geoip_city".
	ID string `json:"id"`
	// Name is the human-readable name.
	Name string `json:"name"`
	// Managed is true if Sluice can download this itself.  WARP is not
	// managed: installing a system package needs root, which Sluice's own
	// process never has, and this project only ever asks the user to run
	// privileged commands themselves.
	Managed bool `json:"managed"`
	// State is the current state.
	State assetStatusState `json:"state"`
	// Path is where the asset lives on disk, if Managed.
	Path string `json:"path,omitempty"`
	// SizeBytes is the file size, if present.
	SizeBytes int64 `json:"size_bytes,omitempty"`
	// Error is the last download error, if State is "failed".
	Error string `json:"error,omitempty"`
	// Note explains an unmanaged asset's state in one sentence.
	Note string `json:"note,omitempty"`
}

// assetFetcher downloads and verifies one managed asset into dir.  It returns
// the final file path on success.
type assetFetcher struct {
	id   string
	name string
	fn   func(ctx context.Context, dir string) (path string, err error)

	// present reports whether this asset already exists in dir, so run()
	// never re-downloads a file a fetcher itself knows how to find.
	present func(dir string) (path string, size int64, ok bool)
}

// assetManager checks for and downloads the external data files some Sluice
// features use.  Nothing here needs elevated privileges: every download is a
// plain HTTPS GET run as the same user Sluice already runs as.
type assetManager struct {
	mu      sync.Mutex
	dir     string
	states  map[string]*assetInfo
	once    sync.Once
	fetched sync.Once
}

var assetsMgr = &assetManager{}

// httpGetFile downloads url to a temporary file in dir with a timeout, then
// returns the temporary file's path.  The caller verifies the content and
// renames it into place; a half-downloaded file is never left at the final
// path.
func httpGetFile(ctx context.Context, url, dir, tmpName string) (tmpPath string, err error) {
	ctx, cancel := context.WithTimeout(ctx, assetDownloadTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return "", err
	}

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("%s: unexpected status %s", url, resp.Status)
	}

	tmpPath = filepath.Join(dir, tmpName)
	f, err := os.OpenFile(tmpPath, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return "", err
	}

	err = copyCapped(f, resp.Body, assetMaxDownload)
	closeErr := f.Close()
	if err != nil {
		_ = os.Remove(tmpPath)

		return "", err
	}
	if closeErr != nil {
		_ = os.Remove(tmpPath)

		return "", closeErr
	}

	return tmpPath, nil
}

// looksLikeMMDB does a cheap sanity check: a real MaxMind-format database
// carries this marker near the end of the file.  It is not full validation,
// but it is enough to reject a truncated or HTML-error download.
func looksLikeMMDB(path string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer func() { _ = f.Close() }()

	st, err := f.Stat()
	if err != nil || st.Size() < 1024 {
		return false
	}

	const tail = 128 * 1024
	size := st.Size()
	start := int64(0)
	if size > tail {
		start = size - tail
	}

	buf := make([]byte, size-start)
	if _, err = f.ReadAt(buf, start); err != nil && err != io.EOF {
		return false
	}

	return strings.Contains(string(buf), "MaxMind.com")
}

// fetchGeoIPCity downloads the DB-IP City Lite database for the current
// month, falling back to last month if this month's file is not published
// yet.  DB-IP publishes a new file monthly under a predictable name; there is
// no index to query, so this tries the two most likely names.
func fetchGeoIPCity(ctx context.Context, dir string) (path string, err error) {
	sub := filepath.Join(dir, "dbip")
	if err = os.MkdirAll(sub, 0o700); err != nil {
		return "", err
	}

	for _, t := range []time.Time{time.Now(), time.Now().AddDate(0, -1, 0)} {
		month := t.Format("2006-01")
		url := fmt.Sprintf("https://download.db-ip.com/free/dbip-city-lite-%s.mmdb.gz", month)
		final := filepath.Join(sub, fmt.Sprintf("dbip-city-lite-%s.mmdb", month))

		tmpGz, gerr := httpGetFile(ctx, url, sub, ".dbip-download.gz.tmp")
		if gerr != nil {
			err = gerr

			continue
		}

		ok := gunzipTo(tmpGz, final+".tmp")
		_ = os.Remove(tmpGz)
		if !ok {
			err = fmt.Errorf("%s: could not decompress", url)

			continue
		}

		if !looksLikeMMDB(final + ".tmp") {
			_ = os.Remove(final + ".tmp")
			err = fmt.Errorf("%s: downloaded file is not a valid database", url)

			continue
		}

		if err = os.Rename(final+".tmp", final); err != nil {
			return "", err
		}

		return final, nil
	}

	return "", err
}

// gunzipTo decompresses src into dst.  It reports false on any error and
// removes a partial dst, so the caller never sees a half-written file.
func gunzipTo(src, dst string) (ok bool) {
	in, err := os.Open(src)
	if err != nil {
		return false
	}
	defer func() { _ = in.Close() }()

	gz, err := gzip.NewReader(in)
	if err != nil {
		return false
	}
	defer func() { _ = gz.Close() }()

	out, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return false
	}

	err = copyCapped(out, gz, assetMaxDecompress)
	closeErr := out.Close()
	if err != nil || closeErr != nil {
		_ = os.Remove(dst)

		return false
	}

	return true
}

// rirFile is one regional registry's delegation file: a plain-text list used
// to map an IP to its allocated country.  These files are small and have a
// stable "latest" URL, unlike the city database.
type rirFile struct {
	name string
	url  string
}

var rirFiles = []rirFile{
	{"delegated-apnic-latest", "https://ftp.apnic.net/stats/apnic/delegated-apnic-latest"},
	{"delegated-ripencc-latest", "https://ftp.ripe.net/ripe/stats/delegated-ripencc-latest"},
	{"delegated-arin-extended-latest", "https://ftp.arin.net/pub/stats/arin/delegated-arin-extended-latest"},
	{"delegated-lacnic-latest", "https://ftp.lacnic.net/pub/stats/lacnic/delegated-lacnic-latest"},
	{"delegated-afrinic-latest", "https://ftp.afrinic.net/pub/stats/afrinic/delegated-afrinic-latest"},
}

// fetchRIRFile downloads one registry delegation file.
func fetchRIRFile(ctx context.Context, dir string, f rirFile) (path string, err error) {
	sub := filepath.Join(dir, "rir")
	if err = os.MkdirAll(sub, 0o700); err != nil {
		return "", err
	}

	final := filepath.Join(sub, f.name)

	tmp, err := httpGetFile(ctx, f.url, sub, "."+f.name+".tmp")
	if err != nil {
		return "", err
	}

	st, err := os.Stat(tmp)
	if err != nil || st.Size() < 1024 {
		_ = os.Remove(tmp)

		return "", fmt.Errorf("%s: downloaded file is too small", f.url)
	}

	if err = os.Rename(tmp, final); err != nil {
		return "", err
	}

	return final, nil
}

// assetDir returns the directory assets are stored in: a "geoip" folder next
// to the Sluice work directory, which is also where this project's setup
// steps already placed these files by hand, so a fresh install and a hand-set
// one end up in the same place.
func assetDir(workDir string) string {
	return filepath.Join(filepath.Dir(workDir), "geoip")
}

// fetchers lists every managed asset.  Adding a new downloadable asset means
// adding one entry here.
func (m *assetManager) fetchers() []assetFetcher {
	fetchers := []assetFetcher{{
		id:      "geoip_city",
		name:    "GeoIP city database (DB-IP Lite)",
		fn:      fetchGeoIPCity,
		present: func(dir string) (string, int64, bool) { return existingGeoIPCity(dir) },
	}}

	for _, f := range rirFiles {
		f := f
		fetchers = append(fetchers, assetFetcher{
			id:   "geoip_rir_" + strings.TrimPrefix(f.name, "delegated-"),
			name: "Regional registry data: " + f.name,
			fn: func(ctx context.Context, dir string) (string, error) {
				return fetchRIRFile(ctx, dir, f)
			},
			present: func(dir string) (string, int64, bool) { return existingRIRFile(dir, f) },
		})
	}

	return fetchers
}

// setState records the current state of one asset.
func (m *assetManager) setState(info *assetInfo) {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.states[info.ID] = info
}

// existingGeoIPCity finds an already-downloaded city database for any month:
// the final path includes the month, so this globs rather than guessing which
// month succeeded.
func existingGeoIPCity(dir string) (path string, size int64, ok bool) {
	matches, err := filepath.Glob(filepath.Join(dir, "dbip", "dbip-city-lite-*.mmdb"))
	if err != nil || len(matches) == 0 {
		return "", 0, false
	}

	st, err := os.Stat(matches[0])
	if err != nil {
		return "", 0, false
	}

	return matches[0], st.Size(), true
}

// existingRIRFile reports whether f's delegation file is already on disk.
func existingRIRFile(dir string, f rirFile) (path string, size int64, ok bool) {
	p := filepath.Join(dir, "rir", f.name)

	st, err := os.Stat(p)
	if err != nil {
		return "", 0, false
	}

	return p, st.Size(), true
}

// run checks every managed asset once, downloading what is missing.  It
// updates m.states as it goes, so GET /control/assets/status reflects
// progress while a download is in flight.
func (m *assetManager) run(ctx context.Context) {
	for _, f := range m.fetchers() {
		path, size, present := f.present(m.dir)

		if present {
			m.setState(&assetInfo{
				ID: f.id, Name: f.name, Managed: true,
				State: assetStatePresent, Path: path, SizeBytes: size,
			})

			continue
		}

		m.setState(&assetInfo{ID: f.id, Name: f.name, Managed: true, State: assetStateFetching})

		got, err := f.fn(ctx, m.dir)
		if err != nil {
			m.setState(&assetInfo{
				ID: f.id, Name: f.name, Managed: true,
				State: assetStateFailed, Error: err.Error(),
			})

			continue
		}

		st, _ := os.Stat(got)
		var sz int64
		if st != nil {
			sz = st.Size()
		}

		m.setState(&assetInfo{
			ID: f.id, Name: f.name, Managed: true,
			State: assetStatePresent, Path: got, SizeBytes: sz,
		})
	}

	m.checkUnmanaged()
}

// checkUnmanaged records the read-only status of assets Sluice does not
// download itself, such as WARP: that is a system package, and installing it
// needs root, which this process never has.
func (m *assetManager) checkUnmanaged() {
	state := assetStateMissing
	note := "Not installed. Install the official WARP client yourself (needs sudo); Sluice never installs system packages on its own."
	if _, err := exec.LookPath("warp-cli"); err == nil {
		state = assetStateUnmanaged
		note = "Installed outside Sluice. Managed from the WARP card in Settings."
	}

	m.setState(&assetInfo{
		ID: "warp", Name: "Cloudflare WARP client", Managed: false,
		State: state, Note: note,
	})
}

// start launches the asset manager: an immediate check, then a periodic
// retry for anything still missing or failed.  dir is the Sluice work
// directory.
func (m *assetManager) start(dir string) {
	// No work directory means a test or an embedded use: never download into the
	// current directory.
	if dir == "" {
		return
	}

	m.once.Do(func() {
		m.dir = assetDir(dir)
		m.states = make(map[string]*assetInfo)

		go func() {
			ctx := context.Background()
			m.run(ctx)

			t := time.NewTicker(assetCheckInterval)
			defer t.Stop()

			for range t.C {
				m.run(ctx)
			}
		}()
	})
}

// status returns a snapshot of every asset's current state.
func (m *assetManager) status() []*assetInfo {
	m.mu.Lock()
	defer m.mu.Unlock()

	out := make([]*assetInfo, 0, len(m.states))
	for _, f := range m.fetchers() {
		if info, ok := m.states[f.id]; ok {
			out = append(out, info)
		} else {
			out = append(out, &assetInfo{ID: f.id, Name: f.name, Managed: true, State: assetStateMissing})
		}
	}
	if info, ok := m.states["warp"]; ok {
		out = append(out, info)
	}

	return out
}

// handleAssetsStatus is the handler for the GET /control/assets/status HTTP
// API.
func (web *webAPI) handleAssetsStatus(w http.ResponseWriter, r *http.Request) {
	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, assetsMgr.status())
}

// handleAssetsRefresh is the handler for the POST /control/assets/refresh
// HTTP API.  It re-checks every managed asset now, instead of waiting for the
// periodic retry.  A request that is already present and valid is not
// re-downloaded.
func (web *webAPI) handleAssetsRefresh(w http.ResponseWriter, r *http.Request) {
	go assetsMgr.run(context.Background())

	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, assetsMgr.status())
}
