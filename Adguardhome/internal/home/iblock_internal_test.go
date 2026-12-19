package home

import (
	"archive/zip"
	"bytes"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestIblockStore(t *testing.T) {
	s := &iblockStore{clients: map[string]*iblockClient{}}
	token, err := s.add("Brave", "admin")
	require.NoError(t, err)

	assert.Empty(t, s.snapshot(), "a copy which never reported is hidden")
	assert.ErrorIs(t, s.report("wrong", map[string]int{"a.com": 1}, time.Now()), errIblockToken)

	require.NoError(t, s.report(token, map[string]int{"ads.example": 3, "b.example": 1, "bad host!": 5, "x.example": -1}, time.Now()))

	got := s.snapshot()
	require.Len(t, got, 1)
	assert.Equal(t, 4, got[0].Blocked)
	assert.Equal(t, []iblockDomain{{Domain: "ads.example", Count: 3}, {Domain: "b.example", Count: 1}}, got[0].Top)
	assert.Equal(t, "admin", got[0].User)
	assert.Equal(t, 4, got[0].Hourly[iblockHours-1])

	require.NoError(t, s.clear())
	assert.Zero(t, s.snapshot()[0].Blocked)
}

func TestWriteIblockZip(t *testing.T) {
	buf := &bytes.Buffer{}
	require.NoError(t, writeIblockZip(buf, iblockZip, map[string]string{"token": "t"}))

	zr, err := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	require.NoError(t, err)

	for _, name := range []string{"manifest.json", "LICENSE.txt", "js/sluice-report.js", "sluice.json"} {
		_, err = zr.Open(name)
		assert.NoError(t, err, name)
	}
}

func TestIsLoopbackAddr(t *testing.T) {
	assert.True(t, isLoopbackAddr("127.0.0.1:3000"))
	assert.True(t, isLoopbackAddr("[::1]:3000"))
	assert.True(t, isLoopbackAddr("localhost"))
	assert.False(t, isLoopbackAddr("192.168.1.2:3000"))
	assert.False(t, isLoopbackAddr("evil.example:3000"))
}
