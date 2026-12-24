//go:build windows

package home

import (
	"context"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

// warpServiceName is the Windows service of the WARP client.
const warpServiceName = "CloudflareWARP"

// init makes warp-cli findable.  A Windows service keeps the PATH from boot, so
// a WARP installed later would otherwise look missing.
func init() {
	dir := filepath.Join(os.Getenv("ProgramFiles"), "Cloudflare", "Cloudflare WARP")
	_ = os.Setenv("PATH", os.Getenv("PATH")+string(os.PathListSeparator)+dir)
}

// procCPUSeconds returns user+system CPU seconds of this process.
func procCPUSeconds() (secs float64, ok bool) {
	var created, exited, kernel, user windows.Filetime
	err := windows.GetProcessTimes(windows.CurrentProcess(), &created, &exited, &kernel, &user)
	if err != nil {
		return 0, false
	}

	// A FILETIME duration counts 100 ns units.
	ticks := func(f windows.Filetime) float64 {
		return float64(uint64(f.HighDateTime)<<32 | uint64(f.LowDateTime))
	}

	return (ticks(kernel) + ticks(user)) / 1e7, true
}

var procGetProcessMemoryInfo = windows.NewLazySystemDLL("psapi.dll").NewProc("GetProcessMemoryInfo")

// processMemoryCounters is PROCESS_MEMORY_COUNTERS from psapi.h.
type processMemoryCounters struct {
	cb                         uint32
	pageFaultCount             uint32
	peakWorkingSetSize         uintptr
	workingSetSize             uintptr
	quotaPeakPagedPoolUsage    uintptr
	quotaPagedPoolUsage        uintptr
	quotaPeakNonPagedPoolUsage uintptr
	quotaNonPagedPoolUsage     uintptr
	pagefileUsage              uintptr
	peakPagefileUsage          uintptr
}

// procMemory returns the current and peak working set in bytes.
func procMemory() (rss, peak int64) {
	var c processMemoryCounters
	c.cb = uint32(unsafe.Sizeof(c))

	r, _, _ := procGetProcessMemoryInfo.Call(
		uintptr(windows.CurrentProcess()),
		uintptr(unsafe.Pointer(&c)),
		uintptr(c.cb),
	)
	if r == 0 {
		return 0, 0
	}

	return int64(c.workingSetSize), int64(c.peakWorkingSetSize)
}

// systemResolvers returns the DNS servers of the connected adapters.
func systemResolvers() (resp privacySystemResp) {
	var lines []string
	size := uint32(15 * 1024)
	for range 3 {
		buf := make([]byte, size)
		first := (*windows.IpAdapterAddresses)(unsafe.Pointer(&buf[0]))

		err := windows.GetAdaptersAddresses(windows.AF_UNSPEC, 0, 0, first, &size)
		if err == windows.ERROR_BUFFER_OVERFLOW {
			continue
		} else if err != nil {
			break
		}

		for a := first; a != nil; a = a.Next {
			if a.OperStatus != windows.IfOperStatusUp || a.IfType == windows.IF_TYPE_SOFTWARE_LOOPBACK {
				continue
			}

			for d := a.FirstDnsServerAddress; d != nil; d = d.Next {
				ip, ok := netip.AddrFromSlice(d.Address.IP())
				// fec0::/10 are the placeholders Windows lists when none is set.
				if ok && !strings.HasPrefix(ip.Unmap().String(), "fec0:") {
					lines = append(lines, "nameserver "+ip.Unmap().String())
				}
			}
		}

		break
	}

	resp = parseResolvConf(strings.Join(lines, "\n"))
	resp.Locked = dnsPolicyLocksToLocal()
	// The policy rule overrides the servers of the adapters.
	resp.Local = resp.Local || resp.Locked

	return resp
}

// nrptKey holds the Name Resolution Policy Table rules of the machine.
const nrptKey = `SYSTEM\CurrentControlSet\Services\Dnscache\Parameters\DnsPolicyConfig`

// dnsPolicyLocksToLocal reports whether a policy rule sends every name to this
// machine, so that a new network adapter cannot bypass Sluice.
func dnsPolicyLocksToLocal() (ok bool) {
	root, err := registry.OpenKey(registry.LOCAL_MACHINE, nrptKey, registry.ENUMERATE_SUB_KEYS)
	if err != nil {
		return false
	}
	defer func() { _ = root.Close() }()

	names, err := root.ReadSubKeyNames(-1)
	if err != nil {
		return false
	}

	for _, n := range names {
		k, kErr := registry.OpenKey(root, n, registry.QUERY_VALUE)
		if kErr != nil {
			continue
		}

		spaces, _, _ := k.GetStringsValue("Name")
		servers, _, _ := k.GetStringValue("GenericDNSServers")
		_ = k.Close()

		if isLocalCatchAll(spaces, servers) {
			return true
		}
	}

	return false
}

// isLocalCatchAll reports whether a rule covers every name and lists only
// loopback servers, separated by semicolons.
func isLocalCatchAll(namespaces []string, servers string) (ok bool) {
	if !slices.Contains(namespaces, ".") || servers == "" {
		return false
	}

	for _, s := range strings.Split(servers, ";") {
		ip, err := netip.ParseAddr(strings.TrimSpace(s))
		if err != nil || !ip.IsLoopback() {
			return false
		}
	}

	return true
}

// warpServiceRunning reports whether the WARP service runs.  found is false if
// the service is not installed or cannot be queried.
func warpServiceRunning() (running, found bool) {
	m, err := windows.OpenSCManager(nil, nil, windows.SC_MANAGER_CONNECT)
	if err != nil {
		return false, false
	}
	defer func() { _ = windows.CloseServiceHandle(m) }()

	name, err := windows.UTF16PtrFromString(warpServiceName)
	if err != nil {
		return false, false
	}

	s, err := windows.OpenService(m, name, windows.SERVICE_QUERY_STATUS)
	if err != nil {
		return false, false
	}
	defer func() { _ = windows.CloseServiceHandle(s) }()

	var st windows.SERVICE_STATUS
	if err = windows.QueryServiceStatus(s, &st); err != nil {
		return false, false
	}

	return st.CurrentState == windows.SERVICE_RUNNING, true
}

// warpDiagnosis is what the Windows WARP checks found.
type warpDiagnosis struct {
	installed, serviceRunning, connected, tunnelOnly, dnsLocal bool
}

// messages returns the text to show for each problem, the cause first.
func (d warpDiagnosis) messages() (out []string) {
	switch {
	case !d.installed:
		out = append(out, "Cloudflare WARP is not installed.")
	case !d.serviceRunning:
		out = append(out, "The CloudflareWARP service is stopped. Start it in services.msc.")
	case !d.connected:
		out = append(out, "WARP is installed but not connected.")
	case !d.tunnelOnly:
		out = append(out, "WARP is not in tunnel_only mode, so DNS can bypass Sluice.")
	}

	if !d.dnsLocal {
		out = append(out, "Not all Windows DNS servers point to Sluice.")
	}

	return out
}

// warpProblems checks the WARP client and the system DNS.
func warpProblems() (out []string) {
	d := warpDiagnosis{dnsLocal: systemResolvers().Local}
	d.serviceRunning, d.installed = warpServiceRunning()
	if _, err := exec.LookPath(warpCLIName); err != nil {
		d.installed = false
	}

	if d.installed && d.serviceRunning {
		ctx := context.Background()
		status, _ := runWarpCLI(ctx, "status")
		d.connected = strings.Contains(status, "Status update: Connected")
		settings, _ := runWarpCLI(ctx, "settings")
		d.tunnelOnly = strings.Contains(settings, "Mode: TunnelOnly")
	}

	return d.messages()
}
