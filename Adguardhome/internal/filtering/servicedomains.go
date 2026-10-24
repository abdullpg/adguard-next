package filtering

import "strings"

// ServiceDomain maps one domain to the blocked-service catalog entry it
// belongs to.  It is derived from the same rule data as the blocked services
// feature, so a domain here is recognized whether or not blocking is enabled.
type ServiceDomain struct {
	// Domain is the lowercase domain or domain suffix, without a leading
	// wildcard or "||" rule syntax.
	Domain string

	// Service is the human-readable service name, for example "YouTube".
	Service string

	// GroupID is the ID of the service's group, for example
	// "video_streaming".
	GroupID string
}

// ServiceDomains returns the domain-to-service mapping for every known
// blocked service, built once from the generated catalog in
// servicelist.go.  Rules this package cannot parse as a plain domain (regular
// expressions, modifiers it doesn't understand) are skipped, so the result is
// a best-effort index, not a complete filter.
func ServiceDomains() (domains []ServiceDomain) {
	for _, svc := range blockedServices {
		for _, rule := range svc.Rules {
			d, ok := serviceRuleDomain(rule)
			if !ok {
				continue
			}

			domains = append(domains, ServiceDomain{
				Domain:  d,
				Service: svc.Name,
				GroupID: svc.GroupID,
			})
		}
	}

	return domains
}

// serviceRuleDomain extracts the domain from a "||domain^" style rule.  It
// returns false for anything else, including rules with options this simple
// parser does not need to understand, since those are a small minority of the
// catalog and skipping them only means a few domains aren't grouped.
func serviceRuleDomain(rule string) (domain string, ok bool) {
	rule = strings.TrimSpace(rule)
	if !strings.HasPrefix(rule, "||") {
		return "", false
	}

	rule = rule[len("||"):]
	if i := strings.IndexAny(rule, " ^$"); i >= 0 {
		rule = rule[:i]
	}

	rule = strings.TrimPrefix(rule, "*.")
	if rule == "" || strings.ContainsAny(rule, "*|") {
		return "", false
	}

	return strings.ToLower(rule), true
}
