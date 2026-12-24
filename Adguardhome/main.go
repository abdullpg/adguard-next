//go:build !next

package main

import (
	"embed"
	"os"
	"runtime/debug"
	// Embed tzdata in binary.
	//
	// See https://github.com/AdguardTeam/AdGuardHome/issues/6758
	_ "time/tzdata"

	"github.com/AdguardTeam/AdGuardHome/internal/home"
)

// Embed the prebuilt client here since we strive to keep .go files inside the
// internal directory and the embed package is unable to embed files located
// outside of the same or underlying directory.

//go:embed build
var clientBuildFS embed.FS

func main() {
	// The filtering engine is most of the heap.  The default of 100 lets the
	// process grow to twice that under load; 50 keeps it smaller for a little
	// more CPU.  The GOGC environment variable still wins.
	if os.Getenv("GOGC") == "" {
		debug.SetGCPercent(50)
	}

	home.Main(clientBuildFS)
}
