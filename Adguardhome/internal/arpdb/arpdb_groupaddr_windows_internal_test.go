package arpdb

import (
	"net"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestIsGroupMAC(t *testing.T) {
	for mac, want := range map[string]bool{
		"ff:ff:ff:ff:ff:ff": true,
		"01:00:5e:00:00:fb": true,
		"33:33:00:00:00:fb": true,
		"aa:bb:cc:dd:ee:02": false,
	} {
		hw, err := net.ParseMAC(mac)
		assert.NoError(t, err)
		assert.Equal(t, want, isGroupMAC(hw), mac)
	}
}
