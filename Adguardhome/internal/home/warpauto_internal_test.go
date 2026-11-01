package home

import (
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestShouldReconnectWarp(t *testing.T) {
	// auto, manualOff, pausedUntil, installed, connected
	assert.True(t, shouldReconnectWarp(true, false, 0, true, false))
	assert.False(t, shouldReconnectWarp(false, false, 0, true, false), "setting off")
	assert.False(t, shouldReconnectWarp(true, true, 0, true, false), "turned off on purpose")
	assert.False(t, shouldReconnectWarp(true, false, 123, true, false), "timed pause")
	assert.False(t, shouldReconnectWarp(true, false, 0, false, false), "not installed")
	assert.False(t, shouldReconnectWarp(true, false, 0, true, true), "already connected")
}

func TestWarpAutoState_persist(t *testing.T) {
	path := filepath.Join(t.TempDir(), "warp-auto.json")

	s := &warpAutoState{enabled: true, path: path}
	s.load()
	en, _ := s.snapshot()
	assert.True(t, en, "default is on when no file exists")

	s.setManualOff(true)
	require.NoError(t, s.setEnabled(false))

	loaded := &warpAutoState{enabled: true, path: path}
	loaded.load()
	en, off := loaded.snapshot()
	assert.False(t, en)
	assert.False(t, off, "saving the setting clears a manual disconnect")
}

func TestParseWarpTrace(t *testing.T) {
	assert.Equal(t, "104.28.1.2", parseWarpTraceIP("fl=1\nip=104.28.1.2\nwarp=on\n"))
	assert.Equal(t, "", parseWarpTraceIP("ip=203.0.113.9\nwarp=off\n"), "direct address is not shown")
	assert.Equal(t, "", parseWarpTraceIP(""))
}

func TestParseWarpEndpoint(t *testing.T) {
	assert.Equal(t, "162.159.198.2", parseWarpEndpoint("Tunnel Protocol: MASQUE\nEndpoints: 162.159.198.2, ::\nColo: SIN\n"))
	assert.Equal(t, "", parseWarpEndpoint("Colo: SIN\n"))
}
