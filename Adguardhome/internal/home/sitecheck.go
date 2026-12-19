package home

// sitecheck.go: menguji apakah sebuah situs bisa dibuka lewat jalur yang sedang
// dipakai mesin ini, untuk menjawab "diblokir di mana".

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"syscall"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/golibs/errors"
	"github.com/AdguardTeam/golibs/netutil"
)

const siteCheckTimeout = 10 * time.Second

// blockPageHosts are parts of the addresses of Indonesian block pages.
var blockPageHosts = []string{"internetpositif", "trustpositif", "aduankonten", "internet-positif"}

// siteCheckResp is the result of one check.
type siteCheckResp struct {
	Addresses []string `json:"addresses"`
	FinalURL  string   `json:"final_url"`
	Error     string   `json:"error"`
	Status    int      `json:"status"`
	BlockPage bool     `json:"block_page"`
}

// isBlockPage reports whether a host is a known block page.
func isBlockPage(host string) (ok bool) {
	for _, part := range blockPageHosts {
		if strings.Contains(host, part) {
			return true
		}
	}

	return false
}

// refusePrivate stops the check from reaching this machine or its network.
func refusePrivate(_, address string, _ syscall.RawConn) (err error) {
	ap, err := netip.ParseAddrPort(address)
	if err != nil {
		return err
	}

	// Special purpose ranges include private, CGNAT, NAT64 and 6to4 addresses.
	if a := ap.Addr().Unmap(); !a.IsGlobalUnicast() || netutil.IsSpecialPurpose(a) {
		return errors.Error("address is local or reserved")
	}

	return nil
}

// checkSite resolves a domain and requests its front page over HTTPS.
func checkSite(ctx context.Context, domain string) (resp *siteCheckResp) {
	ctx, cancel := context.WithTimeout(ctx, siteCheckTimeout)
	defer cancel()

	resp = &siteCheckResp{Addresses: []string{}}
	addrs, err := net.DefaultResolver.LookupHost(ctx, domain)
	if err != nil {
		resp.Error = "DNS: " + err.Error()

		return resp
	}

	resp.Addresses = addrs

	client := &http.Client{Transport: &http.Transport{
		DialContext:       (&net.Dialer{Control: refusePrivate}).DialContext,
		DisableKeepAlives: true,
	}}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://"+domain+"/", nil)
	if err != nil {
		resp.Error = err.Error()

		return resp
	}

	req.Header.Set("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) Sluice-site-check")
	res, err := client.Do(req)
	if err != nil {
		resp.Error = err.Error()
		resp.BlockPage = isBlockPage(err.Error())

		return resp
	}
	defer func() { _ = res.Body.Close() }()

	resp.Status = res.StatusCode
	resp.FinalURL = res.Request.URL.String()
	resp.BlockPage = isBlockPage(res.Request.URL.Hostname())

	return resp
}

// handleSiteCheck is the handler for the POST /control/sitecheck HTTP API.
func (web *webAPI) handleSiteCheck(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	req := struct {
		Domain string `json:"domain"`
	}{}
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&req)
	if err == nil {
		err = netutil.ValidateHostname(req.Domain)
	}

	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "sitecheck: %s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, checkSite(ctx, req.Domain))
}
