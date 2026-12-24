//go:build windows

package home

import "testing"

func TestReadDefaultIfaceBytes(t *testing.T) {
	name := defaultIface()
	if name == "" {
		t.Skip("no connected adapter with a gateway")
	}

	rx, tx, ok := readIfaceBytes(name)
	if !ok || rx == 0 || tx == 0 {
		t.Fatalf("%q: rx=%d tx=%d ok=%t", name, rx, tx, ok)
	}

	t.Logf("uplink %q: rx=%d tx=%d", name, rx, tx)

	wrx, wtx, wok := readIfaceBytes(warpIfaceName)
	t.Logf("warp: rx=%d tx=%d ok=%t", wrx, wtx, wok)
}

func TestWindowsProcAndWARP(t *testing.T) {
	if rss, peak := procMemory(); rss <= 0 || peak < rss {
		t.Fatalf("memory: rss=%d peak=%d", rss, peak)
	}

	if _, ok := procCPUSeconds(); !ok {
		t.Fatal("cpu time unavailable")
	}

	got := warpDiagnosis{installed: true, dnsLocal: true}.messages()
	if len(got) != 1 {
		t.Fatalf("stopped service: %q", got)
	}

	ok := warpDiagnosis{true, true, true, true, true}.messages()
	if len(ok) != 0 {
		t.Fatalf("healthy: %q", ok)
	}

	t.Logf("resolvers: %+v", systemResolvers())
	t.Logf("problems now: %q", warpProblems())
}

func TestIsLocalCatchAll(t *testing.T) {
	cases := []struct {
		name, servers string
		want          bool
	}{
		{".", "127.0.0.1", true},
		{".", "127.0.0.1; ::1", true},
		{".", "127.0.0.1;9.9.9.9", false},
		{".", "", false},
		{".corp", "127.0.0.1", false},
	}
	for _, c := range cases {
		if got := isLocalCatchAll([]string{c.name}, c.servers); got != c.want {
			t.Errorf("%q %q: got %t", c.name, c.servers, got)
		}
	}
}
