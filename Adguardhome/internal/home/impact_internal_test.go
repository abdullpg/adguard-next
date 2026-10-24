package home

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const impactCurrentYAML = `clients:
  persistent:
    - name: kept
      ids: [10.0.0.1]
      use_global_settings: false
      filtering_enabled: true
    - name: removed
      ids: [10.0.0.2]
filters:
  - enabled: true
    url: https://example.org/one.txt
    name: One
  - enabled: true
    url: https://example.org/two.txt
    name: Two
user_rules:
  - "||a.example^"
dns:
  cache_size: 4194304
  upstream_dns:
    - 9.9.9.9
`

const impactProposedYAML = `clients:
  persistent:
    - name: kept
      ids: [10.0.0.1]
      use_global_settings: false
      filtering_enabled: false
    - name: added
      ids: [10.0.0.3]
filters:
  - enabled: false
    url: https://example.org/one.txt
    name: One
  - enabled: true
    url: https://example.org/three.txt
    name: Three
user_rules:
  - "||a.example^"
  - "||b.example^"
dns:
  cache_size: 1048576
  upstream_dns:
    - 9.9.9.9
features:
  mode: safe
`

func parseImpactTest(t *testing.T, data string) *configuration {
	t.Helper()

	c, err := parseConfigForImpact([]byte(data))
	require.NoError(t, err)

	return c
}

func TestAnalyzeConfigImpact(t *testing.T) {
	impact := analyzeConfigImpact(
		parseImpactTest(t, impactCurrentYAML),
		parseImpactTest(t, impactProposedYAML),
	)

	assert.True(t, impact.Valid)
	assert.Empty(t, impact.Errors)
	assert.True(t, impact.RestartRequired)

	assert.Equal(t, []string{"added"}, impact.Clients.Added)
	assert.Equal(t, []string{"removed"}, impact.Clients.Removed)
	require.Len(t, impact.Clients.Changed, 1)
	assert.Equal(t, "kept", impact.Clients.Changed[0].Name)
	assert.Equal(t, []string{"filtering_enabled"}, impact.Clients.Changed[0].Fields)

	assert.Equal(t, []string{"https://example.org/three.txt"}, impact.Filters.Added)
	assert.Equal(t, []string{"https://example.org/two.txt"}, impact.Filters.Removed)
	assert.Equal(t, []string{"One"}, impact.Filters.Toggled)

	assert.Equal(t, countChange{Before: 1, After: 2}, impact.UserRules)
	assert.Equal(t, []string{"cache_size"}, impact.DNS)
	assert.Equal(t, modeChange{Before: "standard", After: "safe"}, impact.Mode)
}

func TestAnalyzeConfigImpact_identicalChangesNothing(t *testing.T) {
	c := parseImpactTest(t, impactCurrentYAML)
	impact := analyzeConfigImpact(c, parseImpactTest(t, impactCurrentYAML))

	assert.True(t, impact.Valid)
	assert.False(t, impact.RestartRequired)
	assert.Empty(t, impact.Clients.Added)
	assert.Empty(t, impact.Clients.Removed)
	assert.Empty(t, impact.Clients.Changed)
	assert.Empty(t, impact.Filters.Toggled)
	assert.NotNil(t, impact.DNS, "DNS must be an empty array, not null")
	assert.Empty(t, impact.DNS)
	assert.Equal(t, impact.Mode.Before, impact.Mode.After)
}

func TestAnalyzeConfigImpact_emptyModeIsStandard(t *testing.T) {
	cur := parseImpactTest(t, "features:\n  mode: \"\"\n")
	next := parseImpactTest(t, "features:\n  mode: standard\n")

	impact := analyzeConfigImpact(cur, next)
	assert.False(t, impact.RestartRequired, "an empty mode is the same as standard")
}

func TestAnalyzeConfigImpact_noClientsSection(t *testing.T) {
	// A proposal without a clients section must not panic, and it removes the
	// clients that the current configuration has.
	impact := analyzeConfigImpact(
		parseImpactTest(t, impactCurrentYAML),
		parseImpactTest(t, "http:\n  address: 127.0.0.1:3000\n"),
	)

	assert.Equal(t, []string{"kept", "removed"}, impact.Clients.Removed)
}

func TestParseConfigForImpact_invalid(t *testing.T) {
	_, err := parseConfigForImpact([]byte("clients: [ : broken"))
	assert.Error(t, err)

	_, err = parseConfigForImpact([]byte("features:\n  mode: turbo\n"))
	assert.Error(t, err, "an unknown mode must be reported")
}
