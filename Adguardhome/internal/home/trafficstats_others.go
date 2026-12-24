//go:build !windows

package home

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// defaultIface returns the interface of the default IPv4 route, or an empty
// string if there is none.  It reads /proc/net/route, so it needs no tools.
func defaultIface() (name string) {
	b, err := os.ReadFile("/proc/net/route")
	if err != nil {
		return ""
	}

	lines := strings.Split(string(b), "\n")
	for _, line := range lines[1:] {
		fields := strings.Fields(line)
		if len(fields) > 1 && fields[1] == "00000000" {
			return fields[0]
		}
	}

	return ""
}

// readIfaceBytes returns the rx and tx byte counters of an interface.
func readIfaceBytes(name string) (rx, tx uint64, ok bool) {
	base := filepath.Join("/sys/class/net", name, "statistics")

	rxb, err := os.ReadFile(filepath.Join(base, "rx_bytes"))
	if err != nil {
		return 0, 0, false
	}

	txb, err := os.ReadFile(filepath.Join(base, "tx_bytes"))
	if err != nil {
		return 0, 0, false
	}

	rx, err = strconv.ParseUint(strings.TrimSpace(string(rxb)), 10, 64)
	if err != nil {
		return 0, 0, false
	}

	tx, err = strconv.ParseUint(strings.TrimSpace(string(txb)), 10, 64)
	if err != nil {
		return 0, 0, false
	}

	return rx, tx, true
}
