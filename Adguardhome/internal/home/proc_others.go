//go:build !windows

package home

import (
	"os"
)

// procCPUSeconds returns user+system CPU seconds of this process.  It assumes
// the usual 100 clock ticks per second of Linux.
func procCPUSeconds() (secs float64, ok bool) {
	b, err := os.ReadFile("/proc/self/stat")
	if err != nil {
		return 0, false
	}

	return float64(statTicks(string(b))) / 100, true
}

// procMemory returns the current and peak resident memory in bytes.
func procMemory() (rss, peak int64) {
	status, _ := os.ReadFile("/proc/self/status")

	return statusBytes(string(status), "VmRSS"), statusBytes(string(status), "VmHWM")
}

// systemResolvers returns the DNS servers the machine uses.
func systemResolvers() (resp privacySystemResp) {
	// A missing or unreadable file reports no resolvers.
	data, _ := os.ReadFile("/etc/resolv.conf")

	return parseResolvConf(string(data))
}

// warpProblems returns platform-specific causes to show on the Traffic page.
func warpProblems() (out []string) {
	return nil
}
