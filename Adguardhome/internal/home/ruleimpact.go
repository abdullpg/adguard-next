package home

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/AdGuardHome/internal/filtering"
	"github.com/AdguardTeam/urlfilter"
	"github.com/AdguardTeam/urlfilter/filterlist"
	"github.com/miekg/dns"
)

const (
	// ruleImpactWindow is how far back recorded queries are replayed.
	ruleImpactWindow = 7 * 24 * time.Hour

	// ruleImpactMaxRules bounds the size of a proposed rule list.
	ruleImpactMaxRules = 50_000

	// ruleImpactMaxBody bounds the request body.
	ruleImpactMaxBody = 4 << 20

	ruleImpactTop = 10
)

type impactDomain struct {
	Domain  string `json:"domain"`
	Queries int    `json:"queries"`
	Clients int    `json:"clients"`
}

type impactGroup struct {
	Queries int            `json:"queries"`
	Domains int            `json:"domains"`
	Top     []impactDomain `json:"top"`
}

type ruleImpactResp struct {
	// Valid is false if the proposed rules could not be loaded.
	Valid  bool   `json:"valid"`
	Error  string `json:"error,omitempty"`
	Rules  int    `json:"rules"`
	Sample struct {
		Queries int   `json:"queries"`
		Domains int   `json:"domains"`
		Since   int64 `json:"since"`
	} `json:"sample"`
	// NewlyBlocked are queries that were allowed when recorded, but match a
	// blocking rule of the proposed list.
	NewlyBlocked impactGroup `json:"newly_blocked"`
	// AllowedAgain are queries that a removed custom rule blocked, and that no
	// proposed rule blocks.  A blocklist may still block them.
	AllowedAgain impactGroup `json:"allowed_again"`
	Duplicates   []string    `json:"duplicates"`
	Conflicts    []string    `json:"conflicts"`
	Note         string      `json:"note"`
}

// ruleLines returns the effective rules of a list: trimmed, without blank
// lines and comments.
func ruleLines(rules []string) (out []string) {
	for _, r := range rules {
		r = strings.TrimSpace(r)
		if r == "" || strings.HasPrefix(r, "!") || strings.HasPrefix(r, "#") {
			continue
		}
		out = append(out, r)
	}

	return out
}

// findDuplicatesAndConflicts reports repeated rules, and rules that are both
// blocked and excepted (@@) in the same list.
func findDuplicatesAndConflicts(rules []string) (dups, conflicts []string) {
	seen := map[string]int{}
	for _, r := range ruleLines(rules) {
		seen[strings.ToLower(r)]++
	}

	for r, n := range seen {
		if n > 1 {
			dups = append(dups, fmt.Sprintf("%s (x%d)", r, n))
		}
		if !strings.HasPrefix(r, "@@") {
			if _, ok := seen["@@"+r]; ok {
				conflicts = append(conflicts, r+" and @@"+r)
			}
		}
	}

	sort.Strings(dups)
	sort.Strings(conflicts)

	return dups, conflicts
}

// newDNSEngine builds a stand-alone matching engine for rules.  Only the rule
// text is used: client tags and per-client rules are not applied.
func newDNSEngine(rules []string) (*urlfilter.DNSEngine, error) {
	rs, err := filterlist.NewRuleStorage([]filterlist.Interface{
		filterlist.NewString(&filterlist.StringConfig{ID: 1, RulesText: strings.Join(rules, "\n"), IgnoreCosmetic: true}),
	})
	if err != nil {
		return nil, err
	}

	return urlfilter.NewDNSEngine(rs), nil
}

// engineBlocks reports whether the engine blocks host for an A query.
func engineBlocks(e *urlfilter.DNSEngine, host string) bool {
	res, ok := e.MatchRequest(&urlfilter.DNSRequest{Hostname: host, DNSType: dns.TypeA})
	if !ok || res == nil {
		return false
	}

	if res.NetworkRule != nil {
		return !res.NetworkRule.Whitelist
	}

	for _, hr := range res.HostRulesV4 {
		if hr.IP.IsUnspecified() {
			return true
		}
	}

	return false
}

type domainAgg struct {
	queries int
	clients map[string]struct{}
}

func topDomains(m map[string]*domainAgg) impactGroup {
	g := impactGroup{Domains: len(m)}
	all := make([]impactDomain, 0, len(m))
	for d, a := range m {
		g.Queries += a.queries
		all = append(all, impactDomain{Domain: d, Queries: a.queries, Clients: len(a.clients)})
	}

	sort.Slice(all, func(i, j int) bool {
		if all[i].Queries != all[j].Queries {
			return all[i].Queries > all[j].Queries
		}

		return all[i].Domain < all[j].Domain
	})

	if len(all) > ruleImpactTop {
		all = all[:ruleImpactTop]
	}
	g.Top = all

	return g
}

func add(m map[string]*domainAgg, domain, client string) {
	a := m[domain]
	if a == nil {
		a = &domainAgg{clients: map[string]struct{}{}}
		m[domain] = a
	}
	a.queries++
	a.clients[client] = struct{}{}
}

// analyzeRuleImpact replays recorded queries against a proposed custom-rule
// list.  current are the rules in force now.
func analyzeRuleImpact(recs []*activityRecord, current, proposed []string) *ruleImpactResp {
	resp := &ruleImpactResp{Valid: true, Duplicates: []string{}, Conflicts: []string{}}
	prop := ruleLines(proposed)
	resp.Rules = len(prop)
	resp.Duplicates, resp.Conflicts = findDuplicatesAndConflicts(proposed)
	if resp.Duplicates == nil {
		resp.Duplicates = []string{}
	}
	if resp.Conflicts == nil {
		resp.Conflicts = []string{}
	}

	resp.Note = "Replays your recorded queries from the last 7 days against the proposed custom rules only. " +
		"Blocklists, per-client settings and rule modifiers such as $client are not evaluated, so real results can differ. " +
		"Past traffic does not predict future traffic."

	engine, err := newDNSEngine(prop)
	if err != nil {
		resp.Valid = false
		resp.Error = err.Error()

		return resp
	}

	proposedSet := map[string]struct{}{}
	for _, r := range prop {
		proposedSet[r] = struct{}{}
	}
	removed := map[string]struct{}{}
	for _, r := range ruleLines(current) {
		if _, ok := proposedSet[r]; !ok {
			removed[r] = struct{}{}
		}
	}

	verdict := map[string]bool{}
	blocks := func(host string) bool {
		v, ok := verdict[host]
		if !ok {
			v = engineBlocks(engine, host)
			verdict[host] = v
		}

		return v
	}

	newly := map[string]*domainAgg{}
	again := map[string]*domainAgg{}
	domains := map[string]struct{}{}
	oldest := int64(0)

	for _, r := range recs {
		host := strings.ToLower(strings.TrimSuffix(r.Domain, "."))
		if host == "" {
			continue
		}

		resp.Sample.Queries++
		domains[host] = struct{}{}
		if oldest == 0 || r.At < oldest {
			oldest = r.At
		}

		if !r.Blocked && blocks(host) {
			add(newly, host, r.Client)
		}

		if _, ok := removed[r.Rule]; r.Blocked && r.Rule != "" && ok && !blocks(host) {
			add(again, host, r.Client)
		}
	}

	resp.Sample.Domains = len(domains)
	resp.Sample.Since = oldest
	resp.NewlyBlocked = topDomains(newly)
	resp.AllowedAgain = topDomains(again)

	return resp
}

// handleRuleImpact is the handler for the POST /control/filtering/impact HTTP
// API.  It only reads: nothing is changed.
func (web *webAPI) handleRuleImpact(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	var req struct {
		Rules []string `json:"rules"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, ruleImpactMaxBody)).Decode(&req); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "impact: reading req: %s", err)

		return
	}

	if len(req.Rules) > ruleImpactMaxRules {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "impact: too many rules (max %d)", ruleImpactMaxRules)

		return
	}

	var current []string
	if globalContext.filters != nil {
		var fc filtering.Config
		globalContext.filters.WriteDiskConfig(&fc)
		current = fc.UserRules
	}

	recs := activityStats.since(time.Now().Add(-ruleImpactWindow).UnixMilli())

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, analyzeRuleImpact(recs, current, req.Rules))
}

type threatRule struct {
	Rule        string `json:"rule"`
	ListID      int64  `json:"list_id"`
	ListName    string `json:"list_name"`
	ListUpdated int64  `json:"list_updated"`
	Queries     int    `json:"queries"`
}

type threatClient struct {
	Client  string `json:"client"`
	Queries int    `json:"queries"`
}

type domainContextResp struct {
	Domain    string         `json:"domain"`
	Queries   int            `json:"queries"`
	Blocked   int            `json:"blocked"`
	FirstSeen int64          `json:"first_seen"`
	LastSeen  int64          `json:"last_seen"`
	Clients   []threatClient `json:"clients"`
	Rules     []threatRule   `json:"rules"`
	Source    string         `json:"source"`
}

// listInfo is the display name and last update of a filter list.
type listInfo struct {
	name    string
	updated int64
}

// buildDomainContext summarizes what the local records say about one domain:
// how often it was requested, by whom, and which rules and lists matched.
// lists maps a list ID to its name; ID 0 is the custom rules.
func buildDomainContext(recs []*activityRecord, domain string, lists map[int64]listInfo) *domainContextResp {
	domain = strings.ToLower(strings.TrimSuffix(domain, "."))
	resp := &domainContextResp{
		Domain:  domain,
		Clients: []threatClient{},
		Rules:   []threatRule{},
		Source:  "Local query records and your own filter lists only. No external threat intelligence is used, so a block means a rule matched, not that the domain is confirmed malicious.",
	}

	clients := map[string]int{}
	type ruleKey struct {
		rule string
		id   int64
	}
	rules := map[ruleKey]int{}

	for _, r := range recs {
		if strings.ToLower(strings.TrimSuffix(r.Domain, ".")) != domain {
			continue
		}

		resp.Queries++
		if resp.FirstSeen == 0 || r.At < resp.FirstSeen {
			resp.FirstSeen = r.At
		}
		if r.At > resp.LastSeen {
			resp.LastSeen = r.At
		}

		clients[r.Client]++
		if r.Blocked {
			resp.Blocked++
			if r.Rule != "" {
				rules[ruleKey{r.Rule, r.ListID}]++
			}
		}
	}

	for c, n := range clients {
		resp.Clients = append(resp.Clients, threatClient{Client: c, Queries: n})
	}
	sort.Slice(resp.Clients, func(i, j int) bool { return resp.Clients[i].Queries > resp.Clients[j].Queries })
	if len(resp.Clients) > 5 {
		resp.Clients = resp.Clients[:5]
	}

	for k, n := range rules {
		li := lists[k.id]
		name := li.name
		if k.id == 0 && name == "" {
			name = "Custom rules"
		}
		resp.Rules = append(resp.Rules, threatRule{Rule: k.rule, ListID: k.id, ListName: name, ListUpdated: li.updated, Queries: n})
	}
	sort.Slice(resp.Rules, func(i, j int) bool { return resp.Rules[i].Queries > resp.Rules[j].Queries })

	return resp
}

// handleActivityDomain is the handler for the GET /control/activity/domain HTTP
// API.  Query parameter: name.
func (web *webAPI) handleActivityDomain(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimSpace(r.URL.Query().Get("name"))
	if name == "" || len(name) > 253 {
		aghhttp.ErrorAndLog(r.Context(), web.logger, r, w, http.StatusBadRequest, "domain: name is required")

		return
	}

	lists := map[int64]listInfo{}
	if globalContext.filters != nil {
		var fc filtering.Config
		globalContext.filters.WriteDiskConfig(&fc)
		for _, f := range append(append([]filtering.FilterYAML{}, fc.Filters...), fc.WhitelistFilters...) {
			lists[int64(f.ID)] = listInfo{name: f.Name, updated: f.LastUpdated.UnixMilli()}
		}
	}

	recs := activityStats.since(time.Now().Add(-activityRetentionDays * 24 * time.Hour).UnixMilli())

	aghhttp.WriteJSONResponseOK(r.Context(), web.logger, w, r, buildDomainContext(recs, name, lists))
}

// ruleTestMaxHosts bounds how many hosts one rule test checks.
const ruleTestMaxHosts = 20

type ruleTestHost struct {
	Host string `json:"host"`
	// Verdict is "blocked", "allowed" (matched an exception), or "no_match".
	Verdict string `json:"verdict"`
	// Rule is the matching rule, if any.
	Rule string `json:"rule,omitempty"`
}

type ruleTestResp struct {
	Valid bool           `json:"valid"`
	Error string         `json:"error,omitempty"`
	Hosts []ruleTestHost `json:"hosts"`
	Note  string         `json:"note"`
}

// testRules evaluates hosts against rules on their own.  It changes nothing.
func testRules(rules, hosts []string) *ruleTestResp {
	resp := &ruleTestResp{
		Valid: true,
		Hosts: []ruleTestHost{},
		Note:  "Tested against these rules alone. Your blocklists, per-client settings and rule modifiers are not applied. Nothing was saved.",
	}

	engine, err := newDNSEngine(ruleLines(rules))
	if err != nil {
		resp.Valid = false
		resp.Error = err.Error()

		return resp
	}

	for _, h := range hosts {
		h = strings.ToLower(strings.TrimSuffix(strings.TrimSpace(h), "."))
		if h == "" {
			continue
		}

		out := ruleTestHost{Host: h, Verdict: "no_match"}
		res, ok := engine.MatchRequest(&urlfilter.DNSRequest{Hostname: h, DNSType: dns.TypeA})
		if ok && res != nil && res.NetworkRule != nil {
			out.Rule = res.NetworkRule.Text()
			if res.NetworkRule.Whitelist {
				out.Verdict = "allowed"
			} else {
				out.Verdict = "blocked"
			}
		}

		resp.Hosts = append(resp.Hosts, out)
	}

	return resp
}

// handleRuleTest is the handler for the POST /control/filtering/test_rules HTTP
// API.  It is separate from the rule-saving API on purpose: it cannot change
// the configuration.
func (web *webAPI) handleRuleTest(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	var req struct {
		Rules []string `json:"rules"`
		Hosts []string `json:"hosts"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, ruleImpactMaxBody)).Decode(&req); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "test rules: reading req: %s", err)

		return
	}

	if len(req.Rules) > ruleImpactMaxRules || len(req.Hosts) == 0 || len(req.Hosts) > ruleTestMaxHosts {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest,
			"test rules: give 1 to %d hosts and at most %d rules", ruleTestMaxHosts, ruleImpactMaxRules)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, testRules(req.Rules, req.Hosts))
}
