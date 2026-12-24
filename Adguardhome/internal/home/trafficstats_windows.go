//go:build windows

package home

import (
	"net"
	"unsafe"

	"golang.org/x/sys/windows"
)

// defaultIface returns the name of the first connected adapter, other than
// WARP, that has a gateway, or an empty string if there is none.
func defaultIface() (name string) {
	const flags = windows.GAA_FLAG_INCLUDE_GATEWAYS

	size := uint32(15 * 1024)
	for range 3 {
		buf := make([]byte, size)
		first := (*windows.IpAdapterAddresses)(unsafe.Pointer(&buf[0]))

		err := windows.GetAdaptersAddresses(windows.AF_UNSPEC, flags, 0, first, &size)
		if err == windows.ERROR_BUFFER_OVERFLOW {
			continue
		} else if err != nil {
			return ""
		}

		for a := first; a != nil; a = a.Next {
			n := windows.UTF16PtrToString(a.FriendlyName)
			if n != warpIfaceName && a.OperStatus == windows.IfOperStatusUp && a.FirstGatewayAddress != nil {
				return n
			}
		}

		return ""
	}

	return ""
}

// readIfaceBytes returns the rx and tx byte counters of an interface.
func readIfaceBytes(name string) (rx, tx uint64, ok bool) {
	iface, err := net.InterfaceByName(name)
	if err != nil {
		return 0, 0, false
	}

	row := windows.MibIfRow2{InterfaceIndex: uint32(iface.Index)}
	err = windows.GetIfEntry2Ex(windows.MibIfEntryNormal, &row)
	if err != nil {
		return 0, 0, false
	}

	return row.InOctets, row.OutOctets, true
}
