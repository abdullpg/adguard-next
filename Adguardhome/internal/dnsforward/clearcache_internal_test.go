package dnsforward

import "testing"

// TestServer_ClearCache_notStarted checks that clearing the cache on a server
// that has no proxy yet (or was closed) is a no-op rather than a panic.
func TestServer_ClearCache_notStarted(t *testing.T) {
	t.Parallel()

	s := &Server{}
	s.ClearCache()
}
