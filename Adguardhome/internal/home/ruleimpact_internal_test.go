package home

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func rec(domain, client string, blocked bool, rule string) *activityRecord {
	return &activityRecord{At: time.Now().UnixMilli(), Domain: domain, Client: client, Blocked: blocked, Rule: rule}
}

func TestAnalyzeRuleImpact_newlyBlocked(t *testing.T) {
	recs := []*activityRecord{
		rec("ads.example.org.", "a", false, ""),
		rec("ads.example.org.", "b", false, ""),
		rec("sub.ads.example.org", "a", false, ""),
		rec("fine.example.com", "a", false, ""),
		rec("ads.example.org", "a", true, "||ads.example.org^"), // already blocked: not "new"
	}

	r := analyzeRuleImpact(recs, nil, []string{"||example.org^", "! comment", ""})

	require.True(t, r.Valid)
	assert.Equal(t, 1, r.Rules)
	assert.Equal(t, 5, r.Sample.Queries)
	assert.Equal(t, 3, r.NewlyBlocked.Queries)
	assert.Equal(t, 2, r.NewlyBlocked.Domains)
	assert.Equal(t, "ads.example.org", r.NewlyBlocked.Top[0].Domain)
	assert.Equal(t, 2, r.NewlyBlocked.Top[0].Clients)
	assert.Contains(t, r.Note, "not predict")
}

func TestAnalyzeRuleImpact_exceptionWins(t *testing.T) {
	recs := []*activityRecord{rec("ok.example.org", "a", false, "")}
	r := analyzeRuleImpact(recs, nil, []string{"||example.org^", "@@||ok.example.org^"})
	assert.Zero(t, r.NewlyBlocked.Queries)
}

func TestAnalyzeRuleImpact_allowedAgain(t *testing.T) {
	recs := []*activityRecord{
		rec("old.example.org", "a", true, "||old.example.org^"),
		rec("keep.example.org", "a", true, "||keep.example.org^"),
	}
	r := analyzeRuleImpact(recs, []string{"||old.example.org^", "||keep.example.org^"}, []string{"||keep.example.org^"})

	assert.Equal(t, 1, r.AllowedAgain.Queries)
	assert.Equal(t, "old.example.org", r.AllowedAgain.Top[0].Domain)
}

func TestFindDuplicatesAndConflicts(t *testing.T) {
	d, c := findDuplicatesAndConflicts([]string{"||a.com^", "||A.com^", "||b.com^", "@@||b.com^", "! x", "||c.com^"})
	assert.Equal(t, []string{"||a.com^ (x2)"}, d)
	assert.Equal(t, []string{"||b.com^ and @@||b.com^"}, c)

	d, c = findDuplicatesAndConflicts(nil)
	assert.Empty(t, d)
	assert.Empty(t, c)
}

func TestBuildDomainContext(t *testing.T) {
	now := time.Now().UnixMilli()
	recs := []*activityRecord{
		{At: now - 2000, Domain: "x.example.org.", Client: "tv", Blocked: true, Rule: "||x.example.org^", ListID: 7},
		{At: now - 1000, Domain: "X.example.org", Client: "tv", Blocked: true, Rule: "||x.example.org^", ListID: 7},
		{At: now, Domain: "x.example.org", Client: "phone"},
		{At: now, Domain: "other.org", Client: "phone", Blocked: true, Rule: "r", ListID: 7},
	}

	c := buildDomainContext(recs, "x.example.org", map[int64]listInfo{7: {name: "AdList", updated: 123}})

	assert.Equal(t, 3, c.Queries)
	assert.Equal(t, 2, c.Blocked)
	assert.Equal(t, now-2000, c.FirstSeen)
	assert.Equal(t, "tv", c.Clients[0].Client)
	require.Len(t, c.Rules, 1)
	assert.Equal(t, "AdList", c.Rules[0].ListName)
	assert.Equal(t, int64(123), c.Rules[0].ListUpdated)
	assert.Contains(t, c.Source, "No external threat intelligence")

	empty := buildDomainContext(nil, "none.org", nil)
	assert.Zero(t, empty.Queries)
	assert.NotNil(t, empty.Rules)
}

func TestTestRules(t *testing.T) {
	r := testRules(
		[]string{"||example.org^", "@@||ok.example.org^", "! note"},
		[]string{"ads.example.org.", "OK.example.org", "other.net", " "},
	)

	require.True(t, r.Valid)
	require.Len(t, r.Hosts, 3, "blank hosts are skipped")
	assert.Equal(t, "blocked", r.Hosts[0].Verdict)
	assert.Equal(t, "||example.org^", r.Hosts[0].Rule)
	assert.Equal(t, "allowed", r.Hosts[1].Verdict)
	assert.Equal(t, "@@||ok.example.org^", r.Hosts[1].Rule)
	assert.Equal(t, "no_match", r.Hosts[2].Verdict)
	assert.Contains(t, r.Note, "Nothing was saved")
}
