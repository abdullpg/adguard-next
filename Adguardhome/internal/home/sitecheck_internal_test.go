package home

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestRefusePrivate(t *testing.T) {
	for _, a := range []string{"127.0.0.1:443", "[::1]:443", "192.168.1.1:443", "10.0.0.1:443", "169.254.169.254:80", "[::ffff:127.0.0.1]:443", "100.64.0.1:443", "198.18.0.1:443", "[64:ff9b::7f00:1]:443", "[2002:7f00:1::]:443", "[fd00::1]:443", "224.0.0.1:443"} {
		assert.Error(t, refusePrivate("tcp", a, nil), a)
	}

	assert.NoError(t, refusePrivate("tcp", "1.1.1.1:443", nil))
}

func TestIsBlockPage(t *testing.T) {
	assert.True(t, isBlockPage("internetpositif.id"))
	assert.False(t, isBlockPage("example.org"))
}
