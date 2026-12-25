package home

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/appnet"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTempAllow(t *testing.T) {
	rules := []string{"||ads.example^", "@@||mine.example^"}
	s := &tempAllowStore{until: map[string]time.Time{}, update: func(_ context.Context, f func([]string) []string) {
		rules = f(rules)
	}}
	ctx, now := context.Background(), time.Now()

	require.True(t, s.add(ctx, "ads.example", time.Minute, now))
	require.True(t, s.add(ctx, "ads.example", time.Hour, now))
	assert.False(t, s.add(ctx, "mine.example", time.Minute, now))
	assert.Len(t, rules, 3)

	s.expire(ctx, now.Add(time.Minute))
	assert.Len(t, rules, 3)

	s.expire(ctx, now.Add(time.Hour))
	assert.Equal(t, []string{"||ads.example^", "@@||mine.example^"}, rules)
}

func TestPrivacyReport(t *testing.T) {
	now := time.Now()
	at := func(d time.Duration) int64 { return now.Add(-d).UnixMilli() }
	rep := buildPrivacyReport(
		[]*activityRecord{
			{At: at(time.Hour), Domain: "ads.example", Client: "a", Blocked: true},
			{At: at(25 * time.Hour), Domain: "ok.example", Client: "a"},
			{At: at(8 * 24 * time.Hour), Domain: "ok.example", Client: "a"},
			{At: at(20 * 24 * time.Hour), Domain: "old.example", Client: "a"},
		},
		[]appnet.AppQueries{{Name: "app.exe", Domains: map[string]int{"ads.example": 3, "ok.example": 1}}},
		func(host string) bool { return host == "ads.example" },
		now,
	)

	assert.Equal(t, reportWeek{Queries: 2, Blocked: 1}, rep.Week)
	assert.Equal(t, reportWeek{Queries: 1}, rep.Previous)
	assert.Equal(t, reportWeek{Queries: 1, Blocked: 1}, rep.Days[6])
	require.Len(t, rep.Apps, 1)
	assert.Equal(t, 50, rep.Apps[0].Score)
}

func TestGenerateCerts(t *testing.T) {
	dir := t.TempDir()
	require.NoError(t, generateCerts(dir, "sluice.lan", []net.IP{net.IPv4(127, 0, 0, 1)}, time.Now()))

	pair, err := tls.LoadX509KeyPair(filepath.Join(dir, "server.crt"), filepath.Join(dir, "server.key"))
	require.NoError(t, err)

	caPEM, err := os.ReadFile(filepath.Join(dir, "ca.crt"))
	require.NoError(t, err)

	roots := x509.NewCertPool()
	require.True(t, roots.AppendCertsFromPEM(caPEM))

	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	require.NoError(t, err)

	for _, name := range []string{"sluice.lan", "127.0.0.1"} {
		_, err = leaf.Verify(x509.VerifyOptions{Roots: roots, DNSName: name})
		assert.NoError(t, err, name)
	}
}
