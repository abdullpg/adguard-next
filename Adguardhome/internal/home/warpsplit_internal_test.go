package home

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestWarpSplitParsing(t *testing.T) {
	assert.Equal(t, []string{"a.com", "*.a.com"}, parseSplitList("Excluded hosts:\n  a.com (CLI exclude)\n  *.a.com (CLI exclude)"))
	assert.Equal(t, []string{}, parseSplitList("Excluded hosts:"))
	assert.Equal(t, []string{"1.2.3.4/32"}, parseSplitList("Excluded routes:\n  10.0.0.0/8\n  1.2.3.4/32 (CLI exclude)"))

	// IP buatan pengguna (9.9.9.9) tidak boleh ikut terbuang.
	add, remove := pinDiff(
		nil,
		map[string]string{"1.1.1.1/32": "gone.com", "2.2.2.2/32": "kept.com"},
		[]string{"1.1.1.1/32", "2.2.2.2/32", "9.9.9.9/32"},
		[]string{"kept.com"},
	)
	assert.Empty(t, add)
	assert.Equal(t, []string{"1.1.1.1/32"}, remove)

	assert.Equal(t, []string{"tunnel", "ip", "add", "1.2.3.4"}, ipArgs("add", "1.2.3.4/32"))
	assert.Equal(t, []string{"tunnel", "ip", "remove-range", "10.0.0.0/8"}, ipArgs("remove", "10.0.0.0/8"))

	_, err := parseExclusion("0.0.0.0/0")
	assert.Error(t, err)

	assert.Equal(t, warpTunnel{Protocol: "MASQUE"}, parseWarpTunnel("(network policy)\tWARP tunnel protocol: MASQUE\n(not set)\tMASQUE Protocol Settings: "))
}
