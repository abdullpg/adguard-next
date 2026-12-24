package filtering

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDedupeFilters(t *testing.T) {
	dir := t.TempDir()
	write := func(name, text string) (p string) {
		p = filepath.Join(dir, name)
		require.NoError(t, os.WriteFile(p, []byte(text), 0o600))

		return p
	}

	a := write("a.txt", "! comment\n||ads.example^\n||off.test^\n||off.test^$badfilter\n")
	b := write("b.txt", "||ads.example^\n||sub.ads.example^\n0.0.0.0 ads.example\n0.0.0.0 off.test\n"+
		"||ads.example^$client=1\n0.0.0.0 other.test\n@@||sub.ads.example^\n")

	res := dedupeFilters([]Filter{{FilePath: a}, {FilePath: b}})

	got, err := os.ReadFile(res[1].FilePath)
	require.NoError(t, err)

	assert.Equal(t, "0.0.0.0 off.test\n||ads.example^$client=1\n0.0.0.0 other.test\n@@||sub.ads.example^\n", string(got))
	assert.EqualValues(t, 3, SkippedRules())

	// A running engine holds the previous copy open while the next is written.
	held, err := os.Open(res[1].FilePath)
	require.NoError(t, err)
	defer func() { require.NoError(t, held.Close()) }()

	res = dedupeFilters([]Filter{{FilePath: a}, {FilePath: b}})
	assert.NotEqual(t, b, res[1].FilePath, "must still be deduplicated")
}
