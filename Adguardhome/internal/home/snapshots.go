package home

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/AdGuardHome/internal/aghos"
	"github.com/AdguardTeam/AdGuardHome/internal/aghrenameio"
	agherrors "github.com/AdguardTeam/golibs/errors"
	"github.com/AdguardTeam/golibs/logutil/slogutil"
	"github.com/google/renameio/v2/maybe"
	yaml "go.yaml.in/yaml/v4"
)

// Snapshot settings.
const (
	// snapshotsDirName is the name of the directory under the data directory in
	// which the configuration snapshots are kept.
	snapshotsDirName = "snapshots"

	// snapshotExt is the extension of a snapshot file.
	snapshotExt = ".yaml"

	// maxSnapshots is the number of snapshots that are kept.  The oldest ones
	// are removed first.
	maxSnapshots = 20

	// redactedValue replaces the secret values in an exported configuration.
	redactedValue = "<redacted>"
)

// snapshotTimeLayout is the layout of a snapshot id.  It is UTC and sorts
// lexically in time order.
const snapshotTimeLayout = "20060102T150405.000000000Z"

// snapshotIDRe matches a valid snapshot id.  Validating the id prevents path
// traversal when reading a snapshot by id.
var snapshotIDRe = regexp.MustCompile(`^\d{8}T\d{6}\.\d{9}Z$`)

// snapshotInfo describes one saved configuration.
type snapshotInfo struct {
	// ID identifies the snapshot.  It is also the file name without the
	// extension.
	ID string `json:"id"`

	// Time is when the snapshot was taken.
	Time time.Time `json:"time"`

	// Size is the size of the snapshot in bytes.
	Size int64 `json:"size"`
}

// snapshotDir returns the directory in which snapshots are kept under workDir.
func snapshotDir(workDir string) (dir string) {
	return filepath.Join(workDir, dataDir, snapshotsDirName)
}

// saveSnapshot writes data as a new snapshot taken at now and returns its id.
// The file is written atomically with permissions 0600.
func saveSnapshot(dir string, now time.Time, data []byte) (id string, err error) {
	err = os.MkdirAll(dir, 0o700)
	if err != nil {
		return "", fmt.Errorf("creating snapshots directory: %w", err)
	}

	id = now.UTC().Format(snapshotTimeLayout)
	path := filepath.Join(dir, id+snapshotExt)

	f, err := aghrenameio.NewPendingFile(path, 0o600)
	if err != nil {
		return "", fmt.Errorf("creating pending snapshot: %w", err)
	}
	defer func() { err = aghrenameio.WithDeferredCleanup(err, f) }()

	_, err = f.Write(data)
	if err != nil {
		return "", fmt.Errorf("writing snapshot: %w", err)
	}

	// The deferred call finalizes the file with CloseReplace, see
	// [aghrenameio.WithDeferredCleanup].
	return id, nil
}

// listSnapshots returns the snapshots in dir, newest first.  A missing directory
// means there are no snapshots.
func listSnapshots(dir string) (infos []snapshotInfo, err error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil, nil
		}

		return nil, fmt.Errorf("reading snapshots directory: %w", err)
	}

	for _, e := range entries {
		name := e.Name()
		if e.IsDir() || !strings.HasSuffix(name, snapshotExt) {
			continue
		}

		id := strings.TrimSuffix(name, snapshotExt)
		if !snapshotIDRe.MatchString(id) {
			continue
		}

		info, err := e.Info()
		if err != nil {
			return nil, fmt.Errorf("reading snapshot info: %w", err)
		}

		t, err := time.Parse(snapshotTimeLayout, id)
		if err != nil {
			continue
		}

		infos = append(infos, snapshotInfo{ID: id, Time: t, Size: info.Size()})
	}

	slices.SortFunc(infos, func(a, b snapshotInfo) int {
		return strings.Compare(b.ID, a.ID)
	})

	return infos, nil
}

// pruneSnapshots removes the oldest snapshots in dir so that at most keep remain.
func pruneSnapshots(dir string, keep int) (err error) {
	infos, err := listSnapshots(dir)
	if err != nil {
		return err
	}

	for _, info := range infos[min(keep, len(infos)):] {
		err = os.Remove(filepath.Join(dir, info.ID+snapshotExt))
		if err != nil {
			return fmt.Errorf("removing snapshot %s: %w", info.ID, err)
		}
	}

	return nil
}

// readSnapshot returns the content of the snapshot with the given id.  It
// returns an error for an invalid id or a missing snapshot.
func readSnapshot(dir, id string) (data []byte, err error) {
	if !snapshotIDRe.MatchString(id) {
		return nil, fmt.Errorf("invalid snapshot id %q", id)
	}

	data, err = os.ReadFile(filepath.Join(dir, id+snapshotExt))
	if err != nil {
		return nil, fmt.Errorf("reading snapshot: %w", err)
	}

	return data, nil
}

// takeConfigSnapshot saves the current configuration file at confPath before it
// is replaced with next.  Nothing is saved if there is no file yet or if the
// content does not change.  Errors are logged and do not stop the write, so
// that a broken snapshot directory cannot block a configuration change.
func takeConfigSnapshot(
	ctx context.Context,
	l *slog.Logger,
	workDir string,
	confPath string,
	next []byte,
) {
	current, err := os.ReadFile(confPath)
	if err != nil {
		if !errors.Is(err, fs.ErrNotExist) {
			l.WarnContext(ctx, "reading config for snapshot", slogutil.KeyError, err)
		}

		return
	}

	if bytes.Equal(current, next) {
		return
	}

	dir := snapshotDir(workDir)
	id, err := saveSnapshot(dir, time.Now(), current)
	if err != nil {
		l.WarnContext(ctx, "saving config snapshot", slogutil.KeyError, err)

		return
	}

	err = pruneSnapshots(dir, maxSnapshots)
	if err != nil {
		l.WarnContext(ctx, "pruning config snapshots", "id", id, slogutil.KeyError, err)
	}
}

// redactConfigYAML returns data with the secret values replaced, so that the
// configuration can be shared.  The secrets are the password hashes of users and
// the TLS private keys.  The result is valid YAML.
func redactConfigYAML(data []byte) (out []byte, err error) {
	var doc yaml.Node
	err = yaml.Unmarshal(data, &doc)
	if err != nil {
		return nil, fmt.Errorf("parsing config: %w", err)
	}

	redactNode(&doc)

	buf := &bytes.Buffer{}
	enc := yaml.NewEncoder(buf)
	enc.SetIndent(2)

	err = enc.Encode(&doc)
	if err != nil {
		return nil, fmt.Errorf("encoding config: %w", err)
	}

	err = enc.Close()
	if err != nil {
		return nil, fmt.Errorf("closing encoder: %w", err)
	}

	return buf.Bytes(), nil
}

// redactNode replaces the values of secret keys in n and its children.
func redactNode(n *yaml.Node) {
	switch n.Kind {
	case yaml.MappingNode:
		for i := 0; i+1 < len(n.Content); i += 2 {
			k, v := n.Content[i], n.Content[i+1]
			if k.Value == "password" || k.Value == "private_key" {
				if v.Value != "" {
					v.Kind = yaml.ScalarNode
					v.Tag = "!!str"
					v.Style = 0
					v.Value = redactedValue
					v.Content = nil
				}

				continue
			}

			redactNode(v)
		}
	case yaml.DocumentNode, yaml.SequenceNode:
		for _, c := range n.Content {
			redactNode(c)
		}
	}
}

// registerSnapshotHandlers registers the configuration export and snapshot
// handlers.  It is called only when the operating mode enables them.
func (web *webAPI) registerSnapshotHandlers() {
	web.httpReg.Register(http.MethodGet, "/control/config/export", web.handleConfigExport)
	web.httpReg.Register(http.MethodGet, "/control/snapshots", web.handleSnapshotsList)
	web.httpReg.Register(http.MethodPost, "/control/snapshots/rollback", web.handleSnapshotRollback)
	web.httpReg.Register(http.MethodGet, "/control/snapshots/diff", web.handleSnapshotsDiff)
}

// handleSnapshotsDiff is the handler for the GET /control/snapshots/diff HTTP
// API.  The query parameters from and to are snapshot ids, and to may also be
// "current" for the configuration in use.  The response has the same shape as
// the impact analysis, and nothing is changed.
func (web *webAPI) handleSnapshotsDiff(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	q := r.URL.Query()
	dir := snapshotDir(web.conf.workDir)

	fromData, err := readSnapshot(dir, q.Get("from"))
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "from: %s", err)

		return
	}

	var toData []byte
	if to := q.Get("to"); to == "current" {
		toData, err = os.ReadFile(configFilePath(ctx, web.logger, web.conf.workDir, web.conf.confPath))
	} else {
		toData, err = readSnapshot(dir, to)
	}
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "to: %s", err)

		return
	}

	cur, err := parseConfigForImpact(fromData)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "from is invalid: %s", err)

		return
	}

	next, err := parseConfigForImpact(toData)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "to is invalid: %s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, analyzeConfigImpact(cur, next))
}

// handleConfigExport is the handler for the GET /control/config/export HTTP API.
// It returns the configuration file with the secrets redacted.
func (web *webAPI) handleConfigExport(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	path := configFilePath(ctx, web.logger, web.conf.workDir, web.conf.confPath)
	data, err := os.ReadFile(path)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "reading config: %s", err)

		return
	}

	redacted, err := redactConfigYAML(data)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "redacting config: %s", err)

		return
	}

	w.Header().Set("Content-Type", "application/yaml")
	w.Header().Set("Content-Disposition", `attachment; filename="AdGuardHome.yaml"`)
	_, _ = w.Write(redacted)
}

// handleSnapshotsList is the handler for the GET /control/snapshots HTTP API.
func (web *webAPI) handleSnapshotsList(w http.ResponseWriter, r *http.Request) {
	infos, err := listSnapshots(snapshotDir(web.conf.workDir))
	if err != nil {
		aghhttp.ErrorAndLog(r.Context(), web.logger, r, w, http.StatusInternalServerError, "listing snapshots: %s", err)

		return
	}

	if infos == nil {
		infos = []snapshotInfo{}
	}

	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, infos)
}

// snapshotRollbackReq is the body of POST /control/snapshots/rollback.
type snapshotRollbackReq struct {
	// ID is the id of the snapshot to restore.
	ID string `json:"id"`
}

// snapshotRollbackResp is the response of POST /control/snapshots/rollback.
type snapshotRollbackResp struct {
	// RestartRequired is true because most settings are read only at start.
	RestartRequired bool `json:"restart_required"`
}

// mergeCredentials returns the snapshot data with the current users and TLS
// private keys in place of the snapshot's.  Everything else stays as it is in
// the snapshot.  The result is parsed again, so that it is valid.  An error is
// returned if the current configuration has no users, because the rollback
// would then leave no account to sign in with.
func mergeCredentials(snapshot, current []byte) (merged []byte, err error) {
	var snapDoc, curDoc yaml.Node
	err = yaml.Unmarshal(snapshot, &snapDoc)
	if err != nil {
		return nil, fmt.Errorf("parsing snapshot: %w", err)
	}

	err = yaml.Unmarshal(current, &curDoc)
	if err != nil {
		return nil, fmt.Errorf("parsing current config: %w", err)
	}

	snapRoot := rootMapping(&snapDoc)
	curRoot := rootMapping(&curDoc)
	if snapRoot == nil || curRoot == nil {
		return nil, agherrors.Error("config is not a mapping")
	}

	curUsers := mapValue(curRoot, "users")
	if curUsers == nil {
		return nil, agherrors.Error("current config has no users, refusing rollback")
	}

	setMapValue(snapRoot, "users", curUsers)

	snapTLS := mapValue(snapRoot, "tls")
	curTLS := mapValue(curRoot, "tls")
	if snapTLS != nil && curTLS != nil {
		for _, key := range []string{"private_key", "private_key_path"} {
			if v := mapValue(curTLS, key); v != nil {
				setMapValue(snapTLS, key, v)
			} else {
				removeMapKey(snapTLS, key)
			}
		}
	}

	buf := &bytes.Buffer{}
	enc := yaml.NewEncoder(buf)
	enc.SetIndent(2)

	err = enc.Encode(&snapDoc)
	if err != nil {
		return nil, fmt.Errorf("encoding merged config: %w", err)
	}

	err = enc.Close()
	if err != nil {
		return nil, fmt.Errorf("closing encoder: %w", err)
	}

	_, err = parseConfigForImpact(buf.Bytes())
	if err != nil {
		return nil, fmt.Errorf("validating merged config: %w", err)
	}

	return buf.Bytes(), nil
}

// rootMapping returns the top-level mapping of a YAML document, or nil.
func rootMapping(doc *yaml.Node) (m *yaml.Node) {
	if doc.Kind == yaml.DocumentNode && len(doc.Content) == 1 && doc.Content[0].Kind == yaml.MappingNode {
		return doc.Content[0]
	}

	if doc.Kind == yaml.MappingNode {
		return doc
	}

	return nil
}

// mapValue returns the value of key in the mapping m, or nil.
func mapValue(m *yaml.Node, key string) (v *yaml.Node) {
	for i := 0; i+1 < len(m.Content); i += 2 {
		if m.Content[i].Value == key {
			return m.Content[i+1]
		}
	}

	return nil
}

// setMapValue replaces the value of key in the mapping m, or adds the key.
func setMapValue(m *yaml.Node, key string, v *yaml.Node) {
	for i := 0; i+1 < len(m.Content); i += 2 {
		if m.Content[i].Value == key {
			m.Content[i+1] = v

			return
		}
	}

	m.Content = append(m.Content, &yaml.Node{Kind: yaml.ScalarNode, Tag: "!!str", Value: key}, v)
}

// removeMapKey removes key and its value from the mapping m, if present.
func removeMapKey(m *yaml.Node, key string) {
	for i := 0; i+1 < len(m.Content); i += 2 {
		if m.Content[i].Value == key {
			m.Content = append(m.Content[:i], m.Content[i+2:]...)

			return
		}
	}
}

// handleSnapshotRollback is the handler for the POST /control/snapshots/rollback
// HTTP API.  It validates the snapshot, saves the current configuration as a new
// snapshot so that the rollback can be undone, and writes the snapshot as the
// configuration file.  The change takes effect after a restart.
func (web *webAPI) handleSnapshotRollback(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	req := &snapshotRollbackReq{}
	err := json.NewDecoder(r.Body).Decode(req)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "reading req: %s", err)

		return
	}

	data, err := readSnapshot(snapshotDir(web.conf.workDir), req.ID)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "%s", err)

		return
	}

	config.Lock()
	defer config.Unlock()

	path := configFilePath(ctx, web.logger, web.conf.workDir, web.conf.confPath)

	// Keep the credentials that are in use now.  A rollback must not bring back
	// old passwords or revoked users.
	current, err := os.ReadFile(path)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "reading config: %s", err)

		return
	}

	merged, err := mergeCredentials(data, current)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "snapshot is invalid: %s", err)

		return
	}

	takeConfigSnapshot(ctx, web.logger, web.conf.workDir, path, merged)

	err = maybe.WriteFile(path, merged, aghos.DefaultPermFile)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "writing config: %s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, snapshotRollbackResp{RestartRequired: true})
}
