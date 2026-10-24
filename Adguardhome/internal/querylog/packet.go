package querylog

import (
	"errors"
	"fmt"
	"strings"

	"github.com/miekg/dns"
)

// packetNode is one line of the decoded message tree.  Start and End are byte
// offsets into the wire message ([Start, End)), so a client can highlight the
// bytes that belong to the line.
type packetNode struct {
	Label    string       `json:"label"`
	Start    int          `json:"start"`
	End      int          `json:"end"`
	Children []packetNode `json:"children,omitempty"`
}

// packetExpert is an observation about the message, like Wireshark's expert
// information.
type packetExpert struct {
	Severity string `json:"severity"`
	Summary  string `json:"summary"`
}

var errShortPacket = errors.New("message is truncated")

// skipName returns the offset after the domain name that starts at off.
func skipName(b []byte, off int) (next int, err error) {
	for {
		if off >= len(b) {
			return 0, errShortPacket
		}

		l := int(b[off])
		switch {
		case l == 0:
			return off + 1, nil
		case l&0xC0 == 0xC0:
			if off+2 > len(b) {
				return 0, errShortPacket
			}

			return off + 2, nil
		case l&0xC0 != 0:
			return 0, fmt.Errorf("bad label byte %#x at %d", l, off)
		}

		off += 1 + l
	}
}

func be16(b []byte, off int) int { return int(b[off])<<8 | int(b[off+1]) }

func flagLine(on bool, yes, no string) string {
	if on {
		return yes
	}

	return no
}

func ttlText(ttl uint32) string {
	switch {
	case ttl == 0:
		return "0 (do not cache)"
	case ttl < 120:
		return fmt.Sprintf("%d (%d seconds)", ttl, ttl)
	case ttl < 7200:
		return fmt.Sprintf("%d (%d minutes)", ttl, ttl/60)
	default:
		return fmt.Sprintf("%d (%.1f hours)", ttl, float64(ttl)/3600)
	}
}

func headerNode(b []byte, m *dns.Msg) packetNode {
	flags := be16(b, 2)
	op := dns.OpcodeToString[m.Opcode]
	rc := dns.RcodeToString[m.Rcode]

	bit := func(mask int) bool { return flags&mask != 0 }
	fl := packetNode{
		Label: fmt.Sprintf("Flags: %#04x %s, %s", flags, flagLine(m.Response, "response", "query"), rc),
		Start: 2, End: 4,
		Children: []packetNode{
			{Label: flagLine(bit(0x8000), "1... .... .... .... = Response: message is a response", "0... .... .... .... = Response: message is a query"), Start: 2, End: 3},
			{Label: fmt.Sprintf("Opcode: %s (%d)", op, m.Opcode), Start: 2, End: 3},
			{Label: flagLine(bit(0x0400), "Authoritative: server is an authority for the domain", "Authoritative: no"), Start: 2, End: 3},
			{Label: flagLine(bit(0x0200), "Truncated: message was truncated", "Truncated: no"), Start: 2, End: 3},
			{Label: flagLine(bit(0x0100), "Recursion desired: do query recursively", "Recursion desired: no"), Start: 2, End: 3},
			{Label: flagLine(bit(0x0080), "Recursion available: server can do recursion", "Recursion available: no"), Start: 3, End: 4},
			{Label: flagLine(bit(0x0020), "Authenticated data: answer was validated (AD)", "Authenticated data: no"), Start: 3, End: 4},
			{Label: flagLine(bit(0x0010), "Checking disabled (CD): yes", "Checking disabled (CD): no"), Start: 3, End: 4},
			{Label: fmt.Sprintf("Reply code: %s (%d)", rc, m.Rcode), Start: 3, End: 4},
		},
	}

	return packetNode{
		Label: "Header", Start: 0, End: 12,
		Children: []packetNode{
			{Label: fmt.Sprintf("Transaction ID: %#04x", be16(b, 0)), Start: 0, End: 2},
			fl,
			{Label: fmt.Sprintf("Questions: %d", be16(b, 4)), Start: 4, End: 6},
			{Label: fmt.Sprintf("Answer RRs: %d", be16(b, 6)), Start: 6, End: 8},
			{Label: fmt.Sprintf("Authority RRs: %d", be16(b, 8)), Start: 8, End: 10},
			{Label: fmt.Sprintf("Additional RRs: %d", be16(b, 10)), Start: 10, End: 12},
		},
	}
}

func optNode(rr *dns.OPT, nameEnd, end, rdStart int) []packetNode {
	kids := []packetNode{
		{Label: fmt.Sprintf("UDP payload size: %d", rr.UDPSize()), Start: nameEnd + 2, End: nameEnd + 4},
		{Label: fmt.Sprintf("EDNS version: %d, DO bit: %t, extended rcode: %d", rr.Version(), rr.Do(), rr.ExtendedRcode()), Start: nameEnd + 4, End: nameEnd + 8},
	}

	for _, o := range rr.Option {
		kids = append(kids, packetNode{Label: "Option: " + o.String(), Start: rdStart, End: end})
	}

	return kids
}

// rrNode decodes the record that starts at off and returns the node and the
// offset after the record.
func rrNode(b []byte, off int, rr dns.RR) (n packetNode, next int, err error) {
	nameEnd, err := skipName(b, off)
	if err != nil {
		return n, 0, err
	}

	if nameEnd+10 > len(b) {
		return n, 0, errShortPacket
	}

	rdLen := be16(b, nameEnd+8)
	rdStart := nameEnd + 10
	end := rdStart + rdLen
	if end > len(b) {
		return n, 0, errShortPacket
	}

	h := rr.Header()
	typ := dns.TypeToString[h.Rrtype]
	data := strings.TrimSpace(strings.TrimPrefix(rr.String(), h.String()))

	if opt, ok := rr.(*dns.OPT); ok {
		return packetNode{
			Label: fmt.Sprintf("<Root>: type OPT, UDP payload size %d, DO %t", opt.UDPSize(), opt.Do()),
			Start: off, End: end,
			Children: optNode(opt, nameEnd, end, rdStart),
		}, end, nil
	}

	n = packetNode{
		Label: fmt.Sprintf("%s: type %s, class %s, %s", h.Name, typ, dns.ClassToString[h.Class], data),
		Start: off, End: end,
		Children: []packetNode{
			{Label: "Name: " + h.Name, Start: off, End: nameEnd},
			{Label: fmt.Sprintf("Type: %s (%d)", typ, h.Rrtype), Start: nameEnd, End: nameEnd + 2},
			{Label: fmt.Sprintf("Class: %s (%d)", dns.ClassToString[h.Class], h.Class), Start: nameEnd + 2, End: nameEnd + 4},
			{Label: "Time to live: " + ttlText(h.Ttl), Start: nameEnd + 4, End: nameEnd + 8},
			{Label: fmt.Sprintf("Data length: %d", rdLen), Start: nameEnd + 8, End: rdStart},
			{Label: "Data: " + data, Start: rdStart, End: end},
		},
	}

	return n, end, nil
}

func sectionNode(label string, b []byte, off int, rrs []dns.RR) (n packetNode, next int, err error) {
	n = packetNode{Label: label, Start: off}
	for _, rr := range rrs {
		var c packetNode
		c, off, err = rrNode(b, off, rr)
		if err != nil {
			return n, 0, err
		}

		n.Children = append(n.Children, c)
	}

	n.End = off

	return n, off, nil
}

// decodePacket builds the message tree from the wire bytes.
func decodePacket(b []byte) (m *dns.Msg, tree []packetNode, err error) {
	if len(b) < 12 {
		return nil, nil, errShortPacket
	}

	m = &dns.Msg{}
	if err = m.Unpack(b); err != nil {
		return nil, nil, fmt.Errorf("unpacking: %w", err)
	}

	tree = []packetNode{headerNode(b, m)}

	off := 12
	q := packetNode{Label: fmt.Sprintf("Questions (%d)", len(m.Question)), Start: off}
	for _, qu := range m.Question {
		nameEnd, nerr := skipName(b, off)
		if nerr != nil || nameEnd+4 > len(b) {
			return nil, nil, errShortPacket
		}

		q.Children = append(q.Children, packetNode{
			Label: fmt.Sprintf("%s: type %s, class %s", qu.Name, dns.TypeToString[qu.Qtype], dns.ClassToString[qu.Qclass]),
			Start: off, End: nameEnd + 4,
			Children: []packetNode{
				{Label: "Name: " + qu.Name, Start: off, End: nameEnd},
				{Label: fmt.Sprintf("Type: %s (%d)", dns.TypeToString[qu.Qtype], qu.Qtype), Start: nameEnd, End: nameEnd + 2},
				{Label: fmt.Sprintf("Class: %s (%d)", dns.ClassToString[qu.Qclass], qu.Qclass), Start: nameEnd + 2, End: nameEnd + 4},
			},
		})
		off = nameEnd + 4
	}

	q.End = off
	tree = append(tree, q)

	for _, s := range []struct {
		label string
		rrs   []dns.RR
	}{{"Answers", m.Answer}, {"Authority", m.Ns}, {"Additional records", m.Extra}} {
		var sn packetNode
		sn, off, err = sectionNode(fmt.Sprintf("%s (%d)", s.label, len(s.rrs)), b, off, s.rrs)
		if err != nil {
			return nil, nil, err
		}

		tree = append(tree, sn)
	}

	return m, tree, nil
}

// packetExperts reports notable things about a decoded response.
func packetExperts(m *dns.Msg, elapsedMs float64, cached, filtered bool) (out []packetExpert) {
	add := func(sev, s string) { out = append(out, packetExpert{sev, s}) }

	switch m.Rcode {
	case dns.RcodeSuccess:
	case dns.RcodeNameError:
		add("note", "NXDOMAIN: the name does not exist")
	default:
		add("warning", fmt.Sprintf("Reply code %s", dns.RcodeToString[m.Rcode]))
	}

	if m.Truncated {
		add("warning", "Message is truncated (TC): the client should retry over TCP")
	}

	if m.Rcode == dns.RcodeSuccess && len(m.Answer) == 0 && len(m.Question) > 0 {
		add("note", "NODATA: the name exists but has no record of this type")
	}

	for _, rr := range m.Answer {
		if rr.Header().Ttl == 0 && rr.Header().Rrtype != dns.TypeOPT {
			add("note", "A record has TTL 0, so it will not be cached")

			break
		}
	}

	if m.AuthenticatedData {
		add("chat", "Authenticated data (AD): the upstream validated this answer with DNSSEC")
	}

	if elapsedMs > 500 {
		add("warning", fmt.Sprintf("Slow response: %.0f ms", elapsedMs))
	}

	if cached {
		add("chat", "Answered from the cache")
	}

	if filtered {
		add("chat", "The answer sent to the client differs from the upstream answer (filtering or rewrite)")
	}

	return out
}
