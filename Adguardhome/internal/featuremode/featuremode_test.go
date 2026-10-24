package featuremode_test

import (
	"testing"

	"github.com/AdguardTeam/AdGuardHome/internal/featuremode"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestParse(t *testing.T) {
	testCases := []struct {
		name    string
		in      string
		want    featuremode.Mode
		wantErr bool
	}{{
		name: "empty_is_standard",
		in:   "",
		want: featuremode.Standard,
	}, {
		name: "safe",
		in:   "safe",
		want: featuremode.Safe,
	}, {
		name: "lab",
		in:   "lab",
		want: featuremode.Lab,
	}, {
		name:    "unknown",
		in:      "turbo",
		wantErr: true,
	}, {
		name:    "wrong_case",
		in:      "Safe",
		wantErr: true,
	}}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := featuremode.Parse(tc.in)
			if tc.wantErr {
				require.Error(t, err)

				return
			}

			require.NoError(t, err)
			assert.Equal(t, tc.want, got)
		})
	}
}

func TestMode_Enabled(t *testing.T) {
	assert.False(t, featuremode.Safe.Enabled(featuremode.QueryLogLiveStream))
	assert.True(t, featuremode.Standard.Enabled(featuremode.QueryLogLiveStream))
	assert.True(t, featuremode.Lab.Enabled(featuremode.QueryLogLiveStream))

	// An unknown feature is never enabled.
	assert.False(t, featuremode.Standard.Enabled("no_such_feature"))
}
