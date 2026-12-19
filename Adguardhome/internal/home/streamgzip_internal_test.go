package home

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGzipExceptStreams_flushReachesClient(t *testing.T) {
	release := make(chan struct{})
	srv := httptest.NewServer(gzipExceptStreams(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, ": hi\n\n")
		_ = http.NewResponseController(w).Flush()
		<-release
	})))
	t.Cleanup(srv.Close)
	t.Cleanup(func() { close(release) })

	client := &http.Client{Timeout: testTimeout}
	req, err := http.NewRequest(http.MethodGet, srv.URL+"/control/querylog/stream", nil)
	require.NoError(t, err)
	req.Header.Set("Accept-Encoding", "gzip")

	resp, err := client.Do(req)
	require.NoError(t, err)

	buf := make([]byte, 6)
	_, err = io.ReadFull(resp.Body, buf)
	require.NoError(t, err)
	assert.Equal(t, ": hi\n\n", string(buf))
}
