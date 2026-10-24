package home

import (
	"net/netip"
	"testing"

	"github.com/miekg/dns"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGeoCountry_nonPublicAndMissingDB(t *testing.T) {
	g := &geoCountryResolver{dir: t.TempDir()}

	for _, s := range []string{"10.0.0.1", "192.168.1.5", "127.0.0.1", "0.0.0.0", "169.254.1.1", "::1"} {
		assert.Empty(t, g.country(netip.MustParseAddr(s)), s)
	}

	// Public address, but no database on disk: no answer and no panic.
	assert.Empty(t, g.country(netip.MustParseAddr("8.8.8.8")))
}

func TestGeoCountry_answerParsing(t *testing.T) {
	g := &geoCountryResolver{dir: t.TempDir()}

	assert.Empty(t, g.answerCountry(nil))
	assert.Empty(t, g.answerCountry([]byte("not dns")))

	m := new(dns.Msg)
	m.SetQuestion("example.org.", dns.TypeA)
	a, err := dns.NewRR("example.org. 60 IN A 10.1.2.3")
	require.NoError(t, err)
	m.Answer = []dns.RR{a}
	packed, err := m.Pack()
	require.NoError(t, err)

	assert.Empty(t, g.answerCountry(packed), "private answer has no country")
}
