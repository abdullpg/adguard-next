package home

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestBrowserDNS(t *testing.T) {
	for _, c := range []struct {
		state string
		mode  string
		ok    bool
	}{
		{`{}`, "automatic", true},
		{`{"dns_over_https":{"mode":"off"}}`, "off", true},
		{`{"dns_over_https":{"mode":"secure","templates":"https://127.0.0.1/dns-query"}}`, "secure", true},
		{`{"dns_over_https":{"mode":"secure","templates":"https://dns.google/dns-query{?dns}"}}`, "secure", false},
	} {
		mode, ok := browserDNS([]byte(c.state))
		assert.Equal(t, c.mode, mode, c.state)
		assert.Equal(t, c.ok, ok, c.state)
	}
}
