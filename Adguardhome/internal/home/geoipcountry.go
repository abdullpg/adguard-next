package home

import (
	"net"
	"net/http"
	"net/netip"
	"sort"
	"sync"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/miekg/dns"
	"github.com/oschwald/maxminddb-golang/v2"
)

// geoCountryResolver maps a public IP to an ISO country code using the DB-IP
// city database that [assetManager] keeps in the geoip directory.  The
// database is opened on first use, so Sluice works the same when it is absent.
type geoCountryResolver struct {
	mu     sync.Mutex
	dir    string
	reader *maxminddb.Reader
	tried  bool
}

// geoCountry is the process-wide resolver.
var geoCountry = &geoCountryResolver{}

func (g *geoCountryResolver) setDir(dir string) {
	g.mu.Lock()
	g.dir = dir
	g.mu.Unlock()
}

func (g *geoCountryResolver) open() *maxminddb.Reader {
	g.mu.Lock()
	defer g.mu.Unlock()

	if g.reader != nil || g.tried || g.dir == "" {
		return g.reader
	}

	path, _, ok := existingGeoIPCity(g.dir)
	if !ok {
		// Not marked as tried: the asset manager may still download the file.
		return nil
	}

	g.tried = true
	if r, err := maxminddb.Open(path); err == nil {
		g.reader = r
	}

	return g.reader
}

// country returns the ISO 3166 code of ip, or "" if it is not a public
// address or the database has no answer.
func (g *geoCountryResolver) country(ip netip.Addr) string {
	if !ip.IsValid() || ip.IsPrivate() || ip.IsLoopback() || ip.IsUnspecified() || ip.IsLinkLocalUnicast() {
		return ""
	}

	r := g.open()
	if r == nil {
		return ""
	}

	var rec struct {
		Country struct {
			ISOCode string `maxminddb:"iso_code"`
		} `maxminddb:"country"`
	}
	if err := r.Lookup(ip).Decode(&rec); err != nil {
		return ""
	}

	return rec.Country.ISOCode
}

// answerCountry returns the country of the first public A or AAAA address in
// a packed DNS answer, or "".  This is where the connection will most likely go.
func (g *geoCountryResolver) answerCountry(packed []byte) string {
	if len(packed) == 0 {
		return ""
	}

	msg := &dns.Msg{}
	if msg.Unpack(packed) != nil {
		return ""
	}

	for _, rr := range msg.Answer {
		var ip net.IP
		switch v := rr.(type) {
		case *dns.A:
			ip = v.A
		case *dns.AAAA:
			ip = v.AAAA
		default:
			continue
		}

		if addr, ok := netip.AddrFromSlice(ip); ok {
			if c := g.country(addr.Unmap()); c != "" {
				return c
			}
		}
	}

	return ""
}

// activityCountryAgg is the running total for one destination country.
type activityCountryAgg struct {
	Country  string `json:"country"`
	Requests int64  `json:"requests"`
}

// countries returns the destination countries, most requests first.
func (s *activityStore) countries() []*activityCountryAgg {
	s.mu.Lock()
	defer s.mu.Unlock()

	out := make([]*activityCountryAgg, 0, len(s.agg.Countries))
	for _, c := range s.agg.Countries {
		cp := *c
		out = append(out, &cp)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Requests > out[j].Requests })

	return out
}

// handleActivityCountries is the handler for the GET /control/activity/countries
// HTTP API.  Only answers received after this feature started are counted.
func (web *webAPI) handleActivityCountries(w http.ResponseWriter, r *http.Request) {
	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, activityStats.countries())
}
