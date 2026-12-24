package home

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/AdguardTeam/AdGuardHome/internal/configmgr"
	"net/http"
	"os"
	"reflect"
	"slices"
	"strings"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/AdGuardHome/internal/featuremode"
	"github.com/AdguardTeam/AdGuardHome/internal/filtering"
	yaml "go.yaml.in/yaml/v4"
)

// maxImpactBodySize is the largest accepted body of POST /control/config/impact.
const maxImpactBodySize = 1 << 20

// configImpact is the result of comparing a proposed configuration with the
// current one.  Nothing is applied.
type configImpact struct {
	// Valid reports whether the proposed configuration can be parsed and its
	// settings are valid.
	Valid bool `json:"valid"`

	// Errors are the reasons why Valid is false.
	Errors []string `json:"errors"`

	// RestartRequired reports whether applying the change needs a restart.  It
	// is true when any setting changes, because most settings are read at start.
	RestartRequired bool `json:"restart_required"`

	// Clients describes the changes to the persistent clients.
	Clients clientsImpact `json:"clients"`

	// Filters describes the changes to the filter lists.
	Filters filtersImpact `json:"filters"`

	// UserRules is the number of custom rules before and after the change.
	UserRules countChange `json:"user_rules"`

	// DNS lists the names of the changed DNS settings.
	DNS []string `json:"dns"`

	// Mode is the operating mode before and after the change.
	Mode modeChange `json:"mode"`

	// Note explains what the analysis does not cover.
	Note string `json:"note"`
}

// clientsImpact describes the changes to the persistent clients.
type clientsImpact struct {
	// Added are the names of the clients that the change adds.
	Added []string `json:"added"`

	// Removed are the names of the clients that the change removes.
	Removed []string `json:"removed"`

	// Changed are the clients whose settings change.
	Changed []clientChange `json:"changed"`
}

// clientChange is one client whose settings change.
type clientChange struct {
	// Name is the name of the client.
	Name string `json:"name"`

	// Fields are the names of the changed settings.
	Fields []string `json:"fields"`
}

// filtersImpact describes the changes to the filter lists.  Filters are
// identified by their URL.
type filtersImpact struct {
	// Added are the URLs of the lists that the change adds.
	Added []string `json:"added"`

	// Removed are the URLs of the lists that the change removes.
	Removed []string `json:"removed"`

	// Toggled are the names of the lists whose enabled state changes.
	Toggled []string `json:"toggled"`
}

// modeChange is the operating mode before and after the change.
type modeChange struct {
	// Before is the mode in the current configuration.
	Before string `json:"before"`

	// After is the mode in the proposed configuration.
	After string `json:"after"`
}

// countChange is a value before and after the change.
type countChange struct {
	// Before is the value in the current configuration.
	Before int `json:"before"`

	// After is the value in the proposed configuration.
	After int `json:"after"`
}

// impactNote explains what the analysis does not estimate.
const impactNote = "The number of affected domains is not estimated. " +
	"It needs the filter lists to be downloaded and is not part of this analysis."

// invalidImpact returns the result for a proposal that cannot be parsed.  Every
// list is empty, not nil, so that the JSON has arrays.
func invalidImpact(err error) (impact configImpact) {
	impact = emptyImpact()
	impact.Valid = false
	impact.Errors = []string{err.Error()}

	return impact
}

// emptyImpact returns an impact with no changes and with all lists set.
func emptyImpact() (impact configImpact) {
	return configImpact{
		Valid:   true,
		Errors:  []string{},
		Clients: clientsImpact{Added: []string{}, Removed: []string{}, Changed: []clientChange{}},
		Filters: filtersImpact{Added: []string{}, Removed: []string{}, Toggled: []string{}},
		DNS:     []string{},
		Note:    impactNote,
	}
}

// parseConfigForImpact parses YAML into a fresh configuration.  The result is
// used only for comparison and never applied.
func parseConfigForImpact(data []byte) (c *configuration, err error) {
	c = &configuration{}
	err = yaml.Unmarshal(data, c)
	if err != nil {
		return nil, fmt.Errorf("parsing config: %w", err)
	}

	_, err = featuremode.Parse(c.Features.Mode)
	if err != nil {
		return nil, fmt.Errorf("features: %w", err)
	}

	return c, nil
}

// changedFields returns the yaml names of the fields of a and b that differ.
// a and b must be pointers to structs of the same type.
func changedFields(a, b any) (names []string) {
	av := reflect.ValueOf(a).Elem()
	bv := reflect.ValueOf(b).Elem()
	t := av.Type()

	for i := range t.NumField() {
		f := t.Field(i)
		if !f.IsExported() {
			continue
		}

		if !reflect.DeepEqual(av.Field(i).Interface(), bv.Field(i).Interface()) {
			names = append(names, yamlName(f))
		}
	}

	return names
}

// yamlName returns the name of the field in YAML, or its Go name if it has none.
func yamlName(f reflect.StructField) (name string) {
	tag, ok := f.Tag.Lookup("yaml")
	if ok {
		name, _, _ = strings.Cut(tag, ",")
	}

	if name == "" || name == "-" {
		return f.Name
	}

	return name
}

// analyzeConfigImpact compares the proposed configuration with the current one.
func analyzeConfigImpact(cur, next *configuration) (impact configImpact) {
	impact = emptyImpact()

	impact.Clients = diffClients(persistentClients(cur), persistentClients(next))
	impact.Filters = diffFilters(cur.Filters, next.Filters)

	impact.UserRules = countChange{Before: len(cur.UserRules), After: len(next.UserRules)}
	impact.Mode = modeChange{Before: modeName(cur.Features.Mode), After: modeName(next.Features.Mode)}

	impact.DNS = changedFields(&cur.DNS, &next.DNS)
	if impact.DNS == nil {
		// The JSON contract is an array, not null.
		impact.DNS = []string{}
	}

	impact.RestartRequired = len(impact.Clients.Added)+len(impact.Clients.Removed)+len(impact.Clients.Changed) > 0 ||
		len(impact.Filters.Added)+len(impact.Filters.Removed)+len(impact.Filters.Toggled) > 0 ||
		impact.UserRules.Before != impact.UserRules.After ||
		len(impact.DNS) > 0 ||
		impact.Mode.Before != impact.Mode.After

	return impact
}

// persistentClients returns the persistent clients of c.  A configuration
// without a clients section has none, and the section is a pointer.
func persistentClients(c *configuration) (clients []*configmgr.Client) {
	if c.Clients == nil {
		return nil
	}

	return c.Clients.Persistent
}

// modeName returns the canonical name of the operating mode m, so that an empty
// value and "standard" are the same.  An invalid value is returned as is.
func modeName(m string) (name string) {
	parsed, err := featuremode.Parse(m)
	if err != nil {
		return m
	}

	return string(parsed)
}

// diffClients compares the persistent clients by name.
func diffClients(cur, next []*configmgr.Client) (d clientsImpact) {
	d.Added = []string{}
	d.Removed = []string{}
	d.Changed = []clientChange{}

	curByName := map[string]*configmgr.Client{}
	for _, c := range cur {
		curByName[c.Name] = c
	}

	nextByName := map[string]*configmgr.Client{}
	for _, c := range next {
		nextByName[c.Name] = c
	}

	for _, c := range next {
		old, ok := curByName[c.Name]
		if !ok {
			d.Added = append(d.Added, c.Name)

			continue
		}

		fields := changedFields(old, c)
		if len(fields) > 0 {
			d.Changed = append(d.Changed, clientChange{Name: c.Name, Fields: fields})
		}
	}

	for _, c := range cur {
		if _, ok := nextByName[c.Name]; !ok {
			d.Removed = append(d.Removed, c.Name)
		}
	}

	slices.Sort(d.Added)
	slices.Sort(d.Removed)

	return d
}

// diffFilters compares the filter lists by URL.
func diffFilters(cur, next []filtering.FilterYAML) (d filtersImpact) {
	d.Added = []string{}
	d.Removed = []string{}
	d.Toggled = []string{}

	curByURL := map[string]filtering.FilterYAML{}
	for _, f := range cur {
		curByURL[f.URL] = f
	}

	nextByURL := map[string]filtering.FilterYAML{}
	for _, f := range next {
		nextByURL[f.URL] = f
	}

	for _, f := range next {
		old, ok := curByURL[f.URL]
		if !ok {
			d.Added = append(d.Added, f.URL)

			continue
		}

		if old.Enabled != f.Enabled {
			d.Toggled = append(d.Toggled, f.Name)
		}
	}

	for _, f := range cur {
		if _, ok := nextByURL[f.URL]; !ok {
			d.Removed = append(d.Removed, f.URL)
		}
	}

	slices.Sort(d.Added)
	slices.Sort(d.Removed)
	slices.Sort(d.Toggled)

	return d
}

// readCurrentConfig parses the configuration file that is in use now.
func (web *webAPI) readCurrentConfig(ctx context.Context) (c *configuration, err error) {
	path := configFilePath(ctx, web.logger, web.conf.workDir, web.conf.confPath)
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("reading current config: %w", err)
	}

	return parseConfigForImpact(data)
}

// impactRequest is the body of POST /control/config/impact.
type impactRequest struct {
	// Config is the proposed configuration file content.
	Config string `json:"config"`
}

// registerImpactHandlers registers the impact analysis handler.  It is called
// only when the operating mode enables it.
func (web *webAPI) registerImpactHandlers() {
	web.httpReg.Register(http.MethodPost, "/control/config/impact", web.handleConfigImpact)
}

// handleConfigImpact is the handler for the POST /control/config/impact HTTP
// API.  It analyzes a proposed configuration and returns the impact.  Nothing is
// applied.
func (web *webAPI) handleConfigImpact(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	req := &impactRequest{}
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxImpactBodySize)).Decode(req)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "reading req: %s", err)

		return
	}

	cur, err := web.readCurrentConfig(ctx)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "%s", err)

		return
	}

	next, err := parseConfigForImpact([]byte(req.Config))
	if err != nil {
		aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, invalidImpact(err))

		return
	}

	impact := analyzeConfigImpact(cur, next)
	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, impact)
}
