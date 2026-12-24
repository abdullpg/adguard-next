package home

import (
	"cmp"
	"encoding/json"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// browserState is the secure DNS setting of one installed browser.
type browserState struct {
	Name string `json:"name"`
	Mode string `json:"mode"`
	// OK is true if the browser cannot send lookups past Sluice by itself.
	OK bool `json:"ok"`
}

// browserDataDirs are the profile folders of the Chromium browsers, relative to
// a Windows user's local application data.
var browserDataDirs = map[string]string{
	"Brave":  `BraveSoftware\Brave-Browser\User Data`,
	"Chrome": `Google\Chrome\User Data`,
	"Edge":   `Microsoft\Edge\User Data`,
}

// browserDNS reads the secure DNS setting from a Chromium "Local State" file.
// Only a forced resolver on another machine goes around Sluice: the automatic
// mode upgrades the system resolver only, which is Sluice.
func browserDNS(localState []byte) (mode string, ok bool) {
	var s struct {
		DoH struct {
			Mode      string `json:"mode"`
			Templates string `json:"templates"`
		} `json:"dns_over_https"`
	}
	if json.Unmarshal(localState, &s) != nil {
		return "unknown", false
	}

	mode = cmp.Or(s.DoH.Mode, "automatic")
	if mode != "secure" {
		return mode, true
	}

	for _, t := range strings.Fields(s.DoH.Templates) {
		u, err := url.Parse(strings.Split(t, "{")[0])
		if err != nil {
			return mode, false
		}

		if ip, ipErr := netip.ParseAddr(u.Hostname()); u.Hostname() != "localhost" && (ipErr != nil || !ip.IsLoopback()) {
			return mode, false
		}
	}

	return mode, s.DoH.Templates != ""
}

// installedBrowsers returns the browsers found under usersDir, which is the
// folder with all Windows user profiles.  A browser which any user has set to
// go around Sluice is reported as such.
func installedBrowsers(usersDir string) (found []browserState) {
	found = []browserState{}
	for name, dir := range browserDataDirs {
		paths, err := filepath.Glob(filepath.Join(usersDir, "*", "AppData", "Local", dir, "Local State"))
		if err != nil {
			continue
		}

		state := browserState{Name: name, OK: true}
		for _, p := range paths {
			data, readErr := os.ReadFile(p)
			if readErr != nil {
				continue
			}

			mode, ok := browserDNS(data)
			if state.Mode == "" || !ok {
				state.Mode, state.OK = mode, ok
			}
		}

		if state.Mode != "" {
			found = append(found, state)
		}
	}

	slices.SortFunc(found, func(a, b browserState) int { return cmp.Compare(a.Name, b.Name) })

	return found
}
