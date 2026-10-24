package home

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestValidateProfileName(t *testing.T) {
	assert.NoError(t, validateProfileName("Kids"))
	assert.Error(t, validateProfileName("  "))
	assert.Error(t, validateProfileName("a/b"))
	assert.Error(t, validateProfileName(string(make([]byte, maxProfileNameLen+1))))
}

func TestUpsertAndDeleteProfile(t *testing.T) {
	var ps []policyProfile
	ps = upsertProfile(ps, policyProfile{Name: "kids", FilteringEnabled: true})
	ps = upsertProfile(ps, policyProfile{Name: "kids", FilteringEnabled: false})

	require.Len(t, ps, 1, "same name must be replaced")
	assert.False(t, ps[0].FilteringEnabled)

	ps = deleteProfile(ps, "kids")
	assert.Empty(t, ps)
}

func TestPreviewProfile(t *testing.T) {
	const data = `clients:
  persistent:
    - name: child
      ids: [10.0.0.5]
      use_global_settings: false
      filtering_enabled: false
`
	p := policyProfile{Name: "kids", FilteringEnabled: true}

	impact, err := previewProfile([]byte(data), p, []string{"child"})
	require.NoError(t, err)
	require.Len(t, impact.Clients.Changed, 1)
	assert.Equal(t, "child", impact.Clients.Changed[0].Name)
	assert.Contains(t, impact.Clients.Changed[0].Fields, "filtering_enabled")
	assert.True(t, impact.Valid)

	_, err = previewProfile([]byte(data), p, []string{"missing"})
	assert.Error(t, err, "unknown clients must be refused")
}
