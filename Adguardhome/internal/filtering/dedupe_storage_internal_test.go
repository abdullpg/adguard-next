package filtering

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// A list must stay replaceable while the engines that read it are open.
func TestRuleStorage_updateWhileOpen(t *testing.T) {
	list := filepath.Join(t.TempDir(), "1.txt")
	update := func(text string) {
		require.NoError(t, os.WriteFile(list+".new", []byte(text), 0o600))
		require.NoError(t, os.Rename(list+".new", list))
	}
	open := func() (path string, closeFn func()) {
		filters := dedupeFilters([]Filter{{FilePath: list}})
		rs, err := newRuleStorage(filters)
		require.NoError(t, err)

		return filters[0].FilePath, func() { assert.NoError(t, rs.Close()) }
	}

	update("||one.example^\n")
	prev, closePrev := open()

	// As on refresh, the next engine is built while the previous one is open.
	for range 4 {
		update("||two.example^\n")
		next, closeNext := open()
		assert.True(t, isDedupeCopy(next), next)
		assert.True(t, isDedupeCopy(prev), prev)

		closePrev()
		prev, closePrev = next, closeNext
	}

	closePrev()
}
