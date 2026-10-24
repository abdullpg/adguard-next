package querylog

import (
	"net"
	"testing"

	"github.com/miekg/dns"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func packTestResponse(t *testing.T) []byte {
	t.Helper()

	req := &dns.Msg{}
	req.SetQuestion("example.com.", dns.TypeA)

	m := &dns.Msg{}
	m.SetReply(req)
	m.Compress = true
	m.RecursionAvailable = true
	m.Answer = []dns.RR{&dns.A{
		Hdr: dns.RR_Header{Name: "example.com.", Rrtype: dns.TypeA, Class: dns.ClassINET, Ttl: 300},
		A:   net.IPv4(93, 184, 216, 34),
	}}
	m.SetEdns0(1232, true)

	b, err := m.Pack()
	require.NoError(t, err)

	return b
}

func TestDecodePacket(t *testing.T) {
	b := packTestResponse(t)

	m, tree, err := decodePacket(b)
	require.NoError(t, err)
	require.Len(t, tree, 5)
	assert.Equal(t, "Header", tree[0].Label)
	assert.Equal(t, 12, tree[0].End)

	ans := tree[2]
	require.Len(t, ans.Children, 1)
	rr := ans.Children[0]

	// The answer name is a compression pointer to the question, 2 bytes, and
	// the data is the last 4 bytes of the record.
	assert.Equal(t, 2, rr.Children[0].End-rr.Children[0].Start)
	data := rr.Children[5]
	assert.Equal(t, []byte{93, 184, 216, 34}, b[data.Start:data.End])
	assert.Contains(t, rr.Label, "93.184.216.34")

	assert.Equal(t, "Additional records (1)", tree[4].Label)
	assert.Contains(t, tree[4].Children[0].Label, "OPT")
	assert.Equal(t, len(b), tree[4].End)
	assert.Equal(t, dns.RcodeSuccess, m.Rcode)
}

func TestDecodePacket_truncated(t *testing.T) {
	b := packTestResponse(t)

	_, _, err := decodePacket(b[:20])
	assert.Error(t, err)

	_, _, err = decodePacket(b[:5])
	assert.Error(t, err)
}

func TestPacketExperts(t *testing.T) {
	m := &dns.Msg{}
	m.SetQuestion("a.example.", dns.TypeA)
	m.Rcode = dns.RcodeNameError

	got := packetExperts(m, 900, true, true)
	var sev []string
	for _, e := range got {
		sev = append(sev, e.Severity)
	}

	assert.Contains(t, sev, "warning")
	assert.Contains(t, sev, "chat")
	assert.Len(t, got, 4)
}
