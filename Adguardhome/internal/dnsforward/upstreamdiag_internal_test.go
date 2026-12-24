package dnsforward

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"testing"
	"time"

	"github.com/AdguardTeam/dnsproxy/upstream"
	"github.com/miekg/dns"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/time/rate"
)

// fakeUpstream is an [upstream.Upstream] whose Exchange returns the scripted
// errors in order, and a nil error once the script is exhausted.
type fakeUpstream struct {
	errs  []error
	calls int
}

// Exchange implements the [upstream.Upstream] interface for *fakeUpstream.
func (u *fakeUpstream) Exchange(_ context.Context, req *dns.Msg) (*dns.Msg, error) {
	i := u.calls
	u.calls++
	if i < len(u.errs) && u.errs[i] != nil {
		return nil, u.errs[i]
	}

	return req.Copy(), nil
}

// Address implements the [upstream.Upstream] interface for *fakeUpstream.
func (u *fakeUpstream) Address() string { return "fake://resolver" }

// Close implements the [upstream.Upstream] interface for *fakeUpstream.
func (u *fakeUpstream) Close() error { return nil }

// Ensure fakeUpstream satisfies the interface.
var _ upstream.Upstream = (*fakeUpstream)(nil)

func TestClassifyDiagError(t *testing.T) {
	testCases := []struct {
		name string
		err  error
		want string
	}{{
		name: "nil",
		err:  nil,
		want: "",
	}, {
		name: "deadline",
		err:  context.DeadlineExceeded,
		want: diagFailTimeout,
	}, {
		name: "net_timeout",
		err:  &net.DNSError{Err: "i/o timeout", IsTimeout: true},
		want: diagFailTimeout,
	}, {
		name: "refused",
		err:  fmt.Errorf("dialing: %w", syscall.ECONNREFUSED),
		want: diagFailRefused,
	}, {
		name: "unknown_authority",
		err:  x509.UnknownAuthorityError{},
		want: diagFailTLS,
	}, {
		name: "cert_verification",
		err:  &tls.CertificateVerificationError{Err: errors.New("bad")},
		want: diagFailTLS,
	}, {
		name: "other",
		err:  errors.New("something else"),
		want: diagFailOther,
	}}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			assert.Equal(t, tc.want, classifyDiagError(tc.err))
		})
	}
}

func TestPercentile(t *testing.T) {
	assert.Equal(t, 0.0, percentile(nil, 50))

	sorted := []float64{1, 2, 3, 4, 5, 6, 7, 8, 9, 10}
	assert.Equal(t, 5.0, percentile(sorted, 50))
	assert.Equal(t, 10.0, percentile(sorted, 95))
	assert.Equal(t, 1.0, percentile(sorted, 1))
}

func newDiagQuery() *dns.Msg {
	q := &dns.Msg{}
	q.SetQuestion(dns.Fqdn(diagQueryName), dns.TypeA)

	return q
}

func TestProbeUpstream_counts(t *testing.T) {
	u := &fakeUpstream{errs: []error{
		nil,
		context.DeadlineExceeded,
		syscall.ECONNREFUSED,
		nil,
	}}

	r := probeUpstream(context.Background(), u, newDiagQuery(), 4)

	assert.Equal(t, "fake://resolver", r.Upstream)
	assert.Equal(t, 4, r.Attempts)
	assert.Equal(t, 2, r.Answered)
	assert.Equal(t, map[string]int{diagFailTimeout: 1, diagFailRefused: 1}, r.Failures)
	assert.Equal(t, 4, u.calls)
}

func TestProbeUpstream_noFailuresIsNil(t *testing.T) {
	u := &fakeUpstream{}

	r := probeUpstream(context.Background(), u, newDiagQuery(), 3)

	assert.Equal(t, 3, r.Answered)
	assert.Nil(t, r.Failures)
}

func TestProbeUpstream_cancelledContext(t *testing.T) {
	u := &fakeUpstream{}

	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	r := probeUpstream(ctx, u, newDiagQuery(), 2)

	assert.Equal(t, 0, r.Attempts, "no probe must be counted after cancel")
	assert.Equal(t, 0, r.Answered)
	assert.Nil(t, r.Failures, "cancellation is not an upstream failure")
	assert.Equal(t, 0, u.calls, "no probe must be sent after cancel")
}

func TestDiagHistory_bounded(t *testing.T) {
	var h diagHistory
	for i := range diagHistorySize + 5 {
		h.add(upstreamDiagReport{Attempts: i})
	}

	got := h.list()
	require.Len(t, got, diagHistorySize)
	assert.Equal(t, 5, got[0].Attempts, "oldest reports must be dropped")
	assert.Equal(t, diagHistorySize+4, got[len(got)-1].Attempts)
}

func TestProbeUpstream_timeIsSet(t *testing.T) {
	before := time.Now()
	r := probeUpstream(context.Background(), &fakeUpstream{}, newDiagQuery(), 1)

	assert.False(t, r.Time.Before(before))
}

func TestDiagHistory_persistsAcrossLoad(t *testing.T) {
	path := filepath.Join(t.TempDir(), DiagHistoryFileName)

	h1 := &diagHistory{path: path, logger: slog.New(slog.DiscardHandler)}
	h1.add(upstreamDiagReport{Upstream: "a:53", Attempts: 1})
	h1.add(upstreamDiagReport{Upstream: "b:53", Attempts: 2})

	// Saving must not report an error, so that a real problem is never hidden
	// behind the logged warning in add.
	h1.mu.Lock()
	err := h1.save()
	h1.mu.Unlock()
	require.NoError(t, err)

	info, err := os.Stat(path)
	require.NoError(t, err)
	// Windows has no Unix permission bits; the directory ACL protects the file.
	if runtime.GOOS != "windows" {
		assert.Equal(t, fs.FileMode(0o600), info.Mode().Perm(), "file must not be readable by others")
	}

	// A new history loads what the previous one saved.
	h2 := &diagHistory{path: path, logger: slog.New(slog.DiscardHandler)}
	h2.load()

	got := h2.list()
	require.Len(t, got, 2)
	assert.Equal(t, "a:53", got[0].Upstream)
	assert.Equal(t, "b:53", got[1].Upstream)
}

func TestDiagHistory_loadInvalidFileIsEmpty(t *testing.T) {
	path := filepath.Join(t.TempDir(), DiagHistoryFileName)
	require.NoError(t, os.WriteFile(path, []byte("not json"), 0o600))

	h := &diagHistory{path: path, logger: slog.New(slog.DiscardHandler)}
	h.load()

	assert.Empty(t, h.list())
}

func TestDiagHistory_allow(t *testing.T) {
	h := &diagHistory{limiter: rate.NewLimiter(rate.Every(time.Hour), 2)}

	assert.True(t, h.allow())
	assert.True(t, h.allow())
	assert.False(t, h.allow(), "third request in the burst must be refused")

	var unlimited diagHistory
	assert.True(t, unlimited.allow(), "a nil limiter must not limit")
}
