package stats

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestDGAScore(t *testing.T) {
	testCases := []struct {
		name   string
		domain string
		flag   bool
	}{{
		name:   "random_label_flagged",
		domain: "x7kq9zpl2mvb8rtw.example.net",
		flag:   true,
	}, {
		name:   "common_name_not_flagged",
		domain: "www.example.com",
		flag:   false,
	}, {
		name:   "short_label_not_flagged",
		domain: "k7q9.example.com",
		flag:   false,
	}, {
		name:   "single_label_not_flagged",
		domain: "localhost",
		flag:   false,
	}}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			got := dgaScore(tc.domain) >= dgaFlagScore
			assert.Equal(t, tc.flag, got, "score %v", dgaScore(tc.domain))
		})
	}
}

func TestFindAnomalies(t *testing.T) {
	cmp := &compareResp{Delta: compareDelta{NewBlockedDomains: []string{"tracker.example"}}}
	queried := []string{"tracker.example", "x7kq9zpl2mvb8rtw.example.net", "www.example.com"}

	got := findAnomalies(cmp, queried)

	if assert.Len(t, got, 2) {
		assert.Equal(t, anomalyNewBlocked, got[1].Kind)
		assert.Equal(t, "tracker.example", got[1].Domain)
		assert.Equal(t, anomalyDGALike, got[0].Kind, "higher score comes first")
	}
}

func TestDGAScore_commonNamesStayBelowFlag(t *testing.T) {
	for _, d := range []string{"googleapis.example.com", "documentation-portal.example.org", "newsletter.example.net"} {
		assert.Less(t, dgaScore(d), dgaFlagScore, d)
	}
}
