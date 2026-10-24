package home

import (
	"bytes"
	"io"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCopyCapped(t *testing.T) {
	t.Parallel()

	var buf bytes.Buffer
	require.NoError(t, copyCapped(&buf, strings.NewReader("12345"), 5))
	assert.Equal(t, "12345", buf.String())

	err := copyCapped(io.Discard, strings.NewReader("123456"), 5)
	assert.Error(t, err)
}

func TestAssetManager_start_noWorkDir(t *testing.T) {
	m := &assetManager{}
	m.start("")

	assert.Nil(t, m.states, "an empty work directory must not start downloads")
}
