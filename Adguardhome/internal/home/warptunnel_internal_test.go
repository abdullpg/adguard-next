package home

import (
	"fmt"
	"testing"

	"github.com/stretchr/testify/assert"
)

// The output is that of warp-cli 2026.9: the mode is on the line below the
// heading of the MASQUE settings.
func TestParseWarpTunnel(t *testing.T) {
	const settings = "(network policy)\tWARP tunnel protocol: %s\r\n" +
		"(user set)\tMASQUE Protocol Settings: \r\n" +
		"  HTTP Version: MASQUE (%s)\r\n"

	for text, mode := range map[string]string{
		"HTTP/3 with HTTP/2 fallback": "h3-with-h2-fallback",
		"HTTP/3":                      "h3-only",
		"HTTP/2":                      "h2-only",
	} {
		got := parseWarpTunnel(fmt.Sprintf(settings, "MASQUE", text))
		assert.Equal(t, warpTunnel{Protocol: "MASQUE", Masque: mode}, got, text)
	}
}
