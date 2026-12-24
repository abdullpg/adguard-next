package home

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/AdguardTeam/AdGuardHome/internal/configmgr"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/AdGuardHome/internal/aghrenameio"
	"github.com/AdguardTeam/AdGuardHome/internal/schedule"
)

// Profile store settings.
const (
	// profilesFileName is the name of the file, under the data directory, in
	// which the policy profiles are kept.
	profilesFileName = "profiles.json"

	// maxProfileNameLen is the longest accepted profile name.
	maxProfileNameLen = 64
)

// policyProfile is a named set of client settings that can be applied to
// clients.  Applying is done through the client update API; the profile store
// only keeps the settings and previews their impact.
type policyProfile struct {
	// Name identifies the profile.
	Name string `json:"name"`

	// FilteringEnabled is the filtering setting for the clients.
	FilteringEnabled bool `json:"filtering_enabled"`

	// FilteringSchedule forces filtering on in the given time ranges.  It is
	// omitted when there is no schedule.
	FilteringSchedule *schedule.Weekly `json:"filtering_schedule,omitempty"`
}

// validateProfileName returns an error if name cannot be used as a profile
// name.
func validateProfileName(name string) (err error) {
	switch {
	case strings.TrimSpace(name) == "":
		return errors.New("profile name is empty")
	case len(name) > maxProfileNameLen:
		return fmt.Errorf("profile name is longer than %d characters", maxProfileNameLen)
	case strings.ContainsAny(name, `/\`):
		return errors.New("profile name must not contain slashes")
	default:
		return nil
	}
}

// loadProfiles reads the profiles from dir.  A missing file means there are no
// profiles.
func loadProfiles(dir string) (profiles []policyProfile, err error) {
	b, err := os.ReadFile(filepath.Join(dir, profilesFileName))
	if errors.Is(err, fs.ErrNotExist) {
		return []policyProfile{}, nil
	} else if err != nil {
		return nil, fmt.Errorf("reading profiles: %w", err)
	}

	err = json.Unmarshal(b, &profiles)
	if err != nil {
		return nil, fmt.Errorf("parsing profiles: %w", err)
	}

	return profiles, nil
}

// saveProfiles writes the profiles to dir atomically with permissions 0600.
func saveProfiles(dir string, profiles []policyProfile) (err error) {
	b, err := json.Marshal(profiles)
	if err != nil {
		return fmt.Errorf("marshaling profiles: %w", err)
	}

	err = os.MkdirAll(dir, 0o700)
	if err != nil {
		return fmt.Errorf("creating directory: %w", err)
	}

	f, err := aghrenameio.NewPendingFile(filepath.Join(dir, profilesFileName), 0o600)
	if err != nil {
		return fmt.Errorf("creating pending file: %w", err)
	}
	defer func() { err = aghrenameio.WithDeferredCleanup(err, f) }()

	_, err = f.Write(b)
	if err != nil {
		return fmt.Errorf("writing pending file: %w", err)
	}

	return nil
}

// upsertProfile returns profiles with p added, or replaced if a profile with the
// same name exists.
func upsertProfile(profiles []policyProfile, p policyProfile) (out []policyProfile) {
	out = slices.DeleteFunc(slices.Clone(profiles), func(x policyProfile) bool {
		return x.Name == p.Name
	})

	return append(out, p)
}

// deleteProfile returns profiles without the profile called name.
func deleteProfile(profiles []policyProfile, name string) (out []policyProfile) {
	return slices.DeleteFunc(slices.Clone(profiles), func(x policyProfile) bool {
		return x.Name == name
	})
}

// findProfile returns the profile called name, if it exists.
func findProfile(profiles []policyProfile, name string) (p policyProfile, ok bool) {
	for _, x := range profiles {
		if x.Name == name {
			return x, true
		}
	}

	return policyProfile{}, false
}

// applyProfileToClients sets the profile's settings on the named clients of c.
// It returns an error if a name is not a persistent client.
func applyProfileToClients(c *configuration, p policyProfile, names []string) (err error) {
	byName := map[string]*configmgr.Client{}
	for _, o := range persistentClients(c) {
		byName[o.Name] = o
	}

	for _, name := range names {
		o, ok := byName[name]
		if !ok {
			return fmt.Errorf("unknown client %q", name)
		}

		o.UseGlobalSettings = false
		o.FilteringEnabled = p.FilteringEnabled
		o.FilteringSchedule = p.FilteringSchedule.Clone()
	}

	return nil
}

// registerProfileHandlers registers the profile handlers.  It is called only
// when the operating mode enables them.
func (web *webAPI) registerProfileHandlers() {
	web.httpReg.Register(http.MethodGet, "/control/profiles", web.handleProfilesList)
	web.httpReg.Register(http.MethodPost, "/control/profiles/save", web.handleProfilesSave)
	web.httpReg.Register(http.MethodPost, "/control/profiles/delete", web.handleProfilesDelete)
	web.httpReg.Register(http.MethodPost, "/control/profiles/preview", web.handleProfilesPreview)
}

// handleProfilesList is the handler for the GET /control/profiles HTTP API.
func (web *webAPI) handleProfilesList(w http.ResponseWriter, r *http.Request) {
	profiles, err := loadProfiles(filepath.Join(web.conf.workDir, dataDir))
	if err != nil {
		aghhttp.ErrorAndLog(r.Context(), web.logger, r, w, http.StatusInternalServerError, "%s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, profiles)
}

// handleProfilesSave is the handler for the POST /control/profiles/save HTTP
// API.  It creates or replaces a profile.
func (web *webAPI) handleProfilesSave(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	dir := filepath.Join(web.conf.workDir, dataDir)

	p := policyProfile{}
	err := json.NewDecoder(r.Body).Decode(&p)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "reading req: %s", err)

		return
	}

	err = validateProfileName(p.Name)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "%s", err)

		return
	}

	profiles, err := loadProfiles(dir)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "%s", err)

		return
	}

	err = saveProfiles(dir, upsertProfile(profiles, p))
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "%s", err)

		return
	}

	_, _ = w.Write([]byte("OK\n"))
}

// handleProfilesDelete is the handler for the POST /control/profiles/delete HTTP
// API.
func (web *webAPI) handleProfilesDelete(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	dir := filepath.Join(web.conf.workDir, dataDir)

	req := struct {
		Name string `json:"name"`
	}{}
	err := json.NewDecoder(r.Body).Decode(&req)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "reading req: %s", err)

		return
	}

	profiles, err := loadProfiles(dir)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "%s", err)

		return
	}

	err = saveProfiles(dir, deleteProfile(profiles, req.Name))
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "%s", err)

		return
	}

	_, _ = w.Write([]byte("OK\n"))
}

// profilePreviewReq is the body of POST /control/profiles/preview.
type profilePreviewReq struct {
	// Profile is the name of the profile to preview.
	Profile string `json:"profile"`

	// Clients are the names of the clients the profile would be applied to.
	Clients []string `json:"clients"`
}

// previewProfile returns the impact of applying p to names in the configuration
// file data.  Nothing is written.
func previewProfile(data []byte, p policyProfile, names []string) (configImpact, error) {
	cur, err := parseConfigForImpact(data)
	if err != nil {
		return configImpact{}, fmt.Errorf("current config: %w", err)
	}

	next, err := parseConfigForImpact(data)
	if err != nil {
		return configImpact{}, fmt.Errorf("current config: %w", err)
	}

	err = applyProfileToClients(next, p, names)
	if err != nil {
		return configImpact{}, err
	}

	return analyzeConfigImpact(cur, next), nil
}

// handleProfilesPreview is the handler for the POST /control/profiles/preview
// HTTP API.  It shows what applying a profile to the clients would change,
// without applying it.
func (web *webAPI) handleProfilesPreview(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	dir := filepath.Join(web.conf.workDir, dataDir)

	req := &profilePreviewReq{}
	err := json.NewDecoder(r.Body).Decode(req)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "reading req: %s", err)

		return
	}

	profiles, err := loadProfiles(dir)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "%s", err)

		return
	}

	p, ok := findProfile(profiles, req.Profile)
	if !ok {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusNotFound, "no profile %q", req.Profile)

		return
	}

	data, err := readCurrentConfigBytes(ctx, web)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "%s", err)

		return
	}

	impact, err := previewProfile(data, p, req.Clients)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "%s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, impact)
}

// readCurrentConfigBytes returns the content of the configuration file in use.
func readCurrentConfigBytes(ctx context.Context, web *webAPI) (data []byte, err error) {
	path := configFilePath(ctx, web.logger, web.conf.workDir, web.conf.confPath)
	data, err = os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("reading current config: %w", err)
	}

	return bytes.Clone(data), nil
}
