//go:build windows && (amd64 || arm64)

package appnet

import (
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
	"unsafe"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestStructSizes(t *testing.T) {
	assert.EqualValues(t, 448, unsafe.Sizeof(traceLogfile{}))
	assert.EqualValues(t, 120, unsafe.Offsetof(traceProperties{}.name))
	assert.EqualValues(t, 86, unsafe.Offsetof(eventRecord{}.UserDataLength))
	assert.EqualValues(t, 96, unsafe.Offsetof(eventRecord{}.UserData))
}

// TestTrace_live downloads a known amount and checks that the trace counted it
// for this process.  It needs administrator rights and the internet.
func TestTrace_live(t *testing.T) {
	if os.Getenv("SLUICE_LIVE") != "1" {
		t.Skip("set SLUICE_LIVE=1 to run")
	}

	const size = 2_000_000

	c := newCollector(lookupProc)
	closeTrace, err := startTrace(sessionName+"Test", c)
	require.NoError(t, err)
	defer closeTrace()

	// A fresh lookup through the Windows resolver, as other applications do.
	require.NoError(t, exec.Command("powershell", "-NoProfile", "-Command",
		"Clear-DnsClientCache; Resolve-DnsName example.org -ErrorAction SilentlyContinue; [System.Net.Dns]::GetHostAddresses('speed.cloudflare.com')").Run())

	resp, err := http.Get("https://speed.cloudflare.com/__down?bytes=2000000")
	require.NoError(t, err)
	n, err := io.Copy(io.Discard, resp.Body)
	require.NoError(t, err)
	require.NoError(t, resp.Body.Close())
	require.EqualValues(t, size, n)

	// The session flushes once a second.
	time.Sleep(3 * time.Second)
	c.roll(time.Now(), 3*time.Second, openConns())

	self, err := os.Executable()
	require.NoError(t, err)

	s := c.snapshot(time.Now())
	for _, q := range c.appQueries() {
		t.Logf("lookups by %s: %v", q.Name, q.Domains)
	}
	assert.NotEmpty(t, c.appQueries())
	for _, a := range s.Apps {
		if a.Name != filepath.Base(self) {
			continue
		}

		t.Logf("downloaded %d, traced rx %d tx %d", size, a.Today.Rx, a.Today.Tx)
		// TLS records add a little on top of the body.
		assert.InEpsilon(t, size, a.Today.Rx, 0.05)
		for _, conn := range s.Conns {
			if conn.App == a.Name {
				t.Logf("%s %s:%d rx %d", conn.Proto, conn.RemoteIP, conn.RemotePort, conn.Rx)
			}
		}

		return
	}

	t.Fatalf("own process not found in %+v", s.Apps)
}
