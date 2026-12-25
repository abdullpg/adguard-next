//go:build !(windows && (amd64 || arm64))

package appnet

import "errors"

// TODO: Linux, with eBPF for the bytes and /proc/net for the connections.
const sessionName = ""

func startTrace(_ string, _ *collector) (closeTrace func(), err error) {
	return nil, errors.New("per application traffic is only measured on 64-bit Windows for now")
}

func openConns() (conns []openConn) { return nil }

func lookupProc(_ uint32) (p proc) { return proc{name: "unknown"} }
