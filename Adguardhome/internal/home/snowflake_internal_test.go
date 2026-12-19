package home

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"gitlab.torproject.org/tpo/anti-censorship/pluggable-transports/snowflake/v2/common/event"
)

func TestSnowflakeService_counters(t *testing.T) {
	s := &snowflakeService{}
	s.status.Ready = true

	for _, e := range []event.SnowflakeEvent{
		event.EventOnProxyClientConnected{},
		event.EventOnProxyClientConnected{},
		event.EventOnProxyConnectionOver{},
		event.EventOnProxyConnectionFailed{},
		event.EventOnProxyStats{InboundBytes: 2, InboundUnit: "KB", OutboundBytes: 3, OutboundUnit: "MB"},
	} {
		s.OnNewSnowflakeEvent(e)
	}

	got := s.snapshot()
	assert.Equal(t, 1, got.Active)
	assert.Equal(t, 1, got.Served)
	assert.Equal(t, 1, got.Failed)
	assert.Equal(t, int64(2000), got.DownBytes)
	assert.Equal(t, int64(3_000_000), got.UpBytes)
}

func TestParseResolvConf(t *testing.T) {
	assert.True(t, parseResolvConf("nameserver 127.0.0.1\nnameserver ::1\n").Local)
	assert.False(t, parseResolvConf("nameserver 127.0.0.1\nnameserver 10.0.0.1\n").Local)
	assert.False(t, parseResolvConf("# kosong\n").Local)
}
