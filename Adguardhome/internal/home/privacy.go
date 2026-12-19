package home

import (
	"net/http"
	"os"
	"strings"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

// systemDNSLockFile is the NetworkManager drop-in which points every
// connection, including new adapters, at Sluice.
const systemDNSLockFile = "/etc/NetworkManager/conf.d/90-sluice-dns.conf"

// privacySystemResp is the state of the machine's own DNS settings.
type privacySystemResp struct {
	Resolvers []string `json:"resolvers"`
	// Local is true if every system resolver is on this machine.
	Local  bool `json:"local"`
	Locked bool `json:"locked"`
}

// parseResolvConf returns the nameservers of a resolv.conf.
func parseResolvConf(data string) (resp privacySystemResp) {
	resp.Resolvers = []string{}
	resp.Local = true
	for _, line := range strings.Split(data, "\n") {
		f := strings.Fields(line)
		if len(f) < 2 || f[0] != "nameserver" {
			continue
		}

		resp.Resolvers = append(resp.Resolvers, f[1])
		resp.Local = resp.Local && (strings.HasPrefix(f[1], "127.") || f[1] == "::1")
	}
	resp.Local = resp.Local && len(resp.Resolvers) > 0

	return resp
}

// handlePrivacySystem is the handler for the GET /control/privacy/system HTTP
// API.
func (web *webAPI) handlePrivacySystem(w http.ResponseWriter, r *http.Request) {
	// A missing or unreadable file reports no resolvers.
	data, _ := os.ReadFile("/etc/resolv.conf")
	resp := parseResolvConf(string(data))
	_, err := os.Stat(systemDNSLockFile)
	resp.Locked = err == nil

	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, &resp)
}
