package home

import (
	"context"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	yaml "go.yaml.in/yaml/v4"
)

func TestRedactConfigYAML(t *testing.T) {
	const input = `users:
  - name: admin
    password: $2a$10$secrethashvalue
tls:
  enabled: true
  private_key: "-----BEGIN PRIVATE KEY-----abc"
  certificate_chain: "public-cert"
http:
  address: 127.0.0.1:3000
`

	got, err := redactConfigYAML([]byte(input))
	require.NoError(t, err)

	out := string(got)
	assert.NotContains(t, out, "secrethashvalue", "password hash must not leak")
	assert.NotContains(t, out, "BEGIN PRIVATE KEY", "private key must not leak")
	assert.Contains(t, out, redactedValue)
	assert.Contains(t, out, "admin", "non-secret values must stay")
	assert.Contains(t, out, "public-cert", "certificates are public and stay")
	assert.Contains(t, out, "127.0.0.1:3000")

	// The result must still be valid YAML with the same structure.
	var parsed map[string]any
	require.NoError(t, yaml.Unmarshal(got, &parsed))
	assert.Contains(t, parsed, "users")
	assert.Contains(t, parsed, "http")
}

func TestSnapshots_saveListPrune(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "snapshots")
	base := time.Date(2026, 10, 22, 10, 0, 0, 0, time.UTC)

	var lastID string
	for i := range maxSnapshots + 5 {
		id, err := saveSnapshot(dir, base.Add(time.Duration(i)*time.Minute), []byte("v"))
		require.NoError(t, err)
		lastID = id
	}

	infos, err := listSnapshots(dir)
	require.NoError(t, err)
	require.Len(t, infos, maxSnapshots+5)
	assert.Equal(t, lastID, infos[0].ID, "newest must be first")

	require.NoError(t, pruneSnapshots(dir, maxSnapshots))

	infos, err = listSnapshots(dir)
	require.NoError(t, err)
	require.Len(t, infos, maxSnapshots)
	assert.Equal(t, lastID, infos[0].ID)

	// The file must be private.
	info, err := os.Stat(filepath.Join(dir, lastID+snapshotExt))
	require.NoError(t, err)
	// Windows has no Unix permission bits; the directory ACL protects the file.
	if runtime.GOOS != "windows" {
		assert.Equal(t, fs.FileMode(0o600), info.Mode().Perm())
	}
}

func TestSnapshots_listMissingDirIsEmpty(t *testing.T) {
	infos, err := listSnapshots(filepath.Join(t.TempDir(), "absent"))
	require.NoError(t, err)
	assert.Empty(t, infos)
}

func TestReadSnapshot_rejectsBadIDs(t *testing.T) {
	dir := t.TempDir()

	for _, id := range []string{"../secret", "a/b", "", "20260101T000000.000000000Z/../x", "absent"} {
		_, err := readSnapshot(dir, id)
		assert.Error(t, err, "id %q must be refused", id)
	}
}

func TestTakeConfigSnapshot(t *testing.T) {
	workDir := t.TempDir()
	confPath := filepath.Join(workDir, "AdGuardHome.yaml")
	require.NoError(t, os.WriteFile(confPath, []byte("a: 1\n"), 0o600))

	l := slog.New(slog.DiscardHandler)
	ctx := context.Background()
	dir := snapshotDir(workDir)

	// A change saves the previous content.
	takeConfigSnapshot(ctx, l, workDir, confPath, []byte("a: 2\n"))
	infos, err := listSnapshots(dir)
	require.NoError(t, err)
	require.Len(t, infos, 1)

	data, err := readSnapshot(dir, infos[0].ID)
	require.NoError(t, err)
	assert.Equal(t, "a: 1\n", string(data))

	// An unchanged write saves nothing.
	takeConfigSnapshot(ctx, l, workDir, confPath, []byte("a: 1\n"))
	infos, err = listSnapshots(dir)
	require.NoError(t, err)
	assert.Len(t, infos, 1)

	// A missing config file saves nothing and does not fail.
	takeConfigSnapshot(ctx, l, workDir, filepath.Join(workDir, "none.yaml"), []byte("x"))
	infos, err = listSnapshots(dir)
	require.NoError(t, err)
	assert.Len(t, infos, 1)

	assert.False(t, strings.HasSuffix(infos[0].ID, "x"))
}

func TestMergeCredentials_keepsCurrentUsersAndKey(t *testing.T) {
	const snapshot = `users:
  - name: old-admin
    password: $2a$10$oldhash
tls:
  enabled: true
  private_key: "old-key"
dns:
  cache_size: 1
`
	const current = `users:
  - name: admin
    password: $2a$10$currenthash
tls:
  enabled: true
  private_key: "current-key"
dns:
  cache_size: 2
`

	merged, err := mergeCredentials([]byte(snapshot), []byte(current))
	require.NoError(t, err)

	out, err := parseConfigForImpact(merged)
	require.NoError(t, err)

	require.Len(t, out.Users, 1)
	assert.Equal(t, "admin", out.Users[0].Name, "current users must be kept")
	assert.Equal(t, "current-key", out.TLS.PrivateKey, "current TLS key must be kept")
	assert.Equal(t, uint32(1), out.DNS.CacheSize, "non-secret settings come from the snapshot")
}
