//go:build windows && (amd64 || arm64)

package appnet

import (
	"encoding/binary"
	"fmt"
	"net/netip"
	"path/filepath"
	"sync/atomic"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	advapi32 = windows.NewLazySystemDLL("advapi32.dll")
	iphlpapi = windows.NewLazySystemDLL("iphlpapi.dll")

	procStartTrace     = advapi32.NewProc("StartTraceW")
	procControlTrace   = advapi32.NewProc("ControlTraceW")
	procEnableTraceEx2 = advapi32.NewProc("EnableTraceEx2")
	procOpenTrace      = advapi32.NewProc("OpenTraceW")
	procProcessTrace   = advapi32.NewProc("ProcessTrace")
	procCloseTrace     = advapi32.NewProc("CloseTrace")

	procGetExtendedTCPTable = iphlpapi.NewProc("GetExtendedTcpTable")
)

// kernelNetwork is the Microsoft-Windows-Kernel-Network provider.
var kernelNetwork = windows.GUID{
	Data1: 0x7dd42a49,
	Data2: 0x5329,
	Data3: 0x4832,
	Data4: [8]byte{0x8d, 0xfd, 0x43, 0xd9, 0x79, 0x15, 0x3a, 0x88},
}

// dnsClient is the Microsoft-Windows-DNS-Client provider.  Its events carry
// the process which asked, so lookups can be tied to applications even when
// they don't go through Sluice.
var dnsClient = windows.GUID{
	Data1: 0x1c95126e,
	Data2: 0x7eea,
	Data3: 0x49a9,
	Data4: [8]byte{0xa3, 0xfe, 0xa3, 0x78, 0xb0, 0x3d, 0xdb, 0x4d},
}

const (
	dnsQueryCalled    = 3006
	dnsQueryCompleted = 3008
)

// traceProperties is EVENT_TRACE_PROPERTIES followed by room for the session
// name, which Windows writes itself.
type traceProperties struct {
	BufferSize_       uint32 // Wnode.BufferSize
	ProviderID        uint32
	HistoricalContext uint64
	TimeStamp         int64
	GUID              windows.GUID
	ClientContext     uint32
	Flags             uint32

	BufferSize          uint32
	MinimumBuffers      uint32
	MaximumBuffers      uint32
	MaximumFileSize     uint32
	LogFileMode         uint32
	FlushTimer          uint32
	EnableFlags         uint32
	AgeLimit            int32
	NumberOfBuffers     uint32
	FreeBuffers         uint32
	EventsLost          uint32
	BuffersWritten      uint32
	LogBuffersLost      uint32
	RealTimeBuffersLost uint32
	LoggerThreadID      uintptr
	LogFileNameOffset   uint32
	LoggerNameOffset    uint32

	name [128]uint16
}

// traceLogfile is EVENT_TRACE_LOGFILEW on 64-bit Windows.
type traceLogfile struct {
	LogFileName         *uint16
	LoggerName          *uint16
	CurrentTime         int64
	BuffersRead         uint32
	ProcessTraceMode    uint32
	currentEvent        [88]byte
	logfileHeader       [280]byte
	BufferCallback      uintptr
	BufferSize          uint32
	Filled              uint32
	EventsLost          uint32
	_                   uint32
	EventRecordCallback uintptr
	IsKernelTrace       uint32
	_                   uint32
	Context             uintptr
}

// eventRecord is EVENT_RECORD on 64-bit Windows.
type eventRecord struct {
	_              [12]byte // Size, HeaderType, Flags, EventProperty, ThreadId
	ProcessID      uint32
	_              [8]byte // TimeStamp
	Provider       windows.GUID
	ID             uint16
	_              [38]byte // rest of EventHeader
	_              [6]byte  // BufferContext, ExtendedDataCount
	UserDataLength uint16
	_              uintptr // ExtendedData
	UserData       *byte
	_              uintptr // UserContext
}

const (
	wnodeFlagTracedGUID  = 0x00020000
	eventTraceRealTime   = 0x00000100
	processTraceRealTime = 0x00000100
	processTraceRecord   = 0x10000000
	controlTraceStop     = 1
	enableProvider       = 1
	levelInformation     = 4
	keywordIPv4And6      = 0x30
	invalidTraceHandle   = ^uintptr(0)
)

// target receives the events.  The callback can only be a global function.
var target atomic.Pointer[collector]

// eventCallback is created once, since Go callbacks are never freed.
var eventCallback = windows.NewCallback(onEvent)

func onEvent(rec *eventRecord) (ret uintptr) {
	c := target.Load()
	if c == nil || rec.UserData == nil {
		return 0
	}

	data := unsafe.Slice(rec.UserData, rec.UserDataLength)
	if rec.Provider == dnsClient {
		onDNS(c, rec.ID, rec.ProcessID, data)

		return 0
	}

	if pid, proto, remote, n, recv, ok := parseEvent(rec.ID, data); ok {
		c.add(pid, proto, remote, n, recv, time.Now())
	}

	return 0
}

func onDNS(c *collector, id uint16, pid uint32, data []byte) {
	switch id {
	case dnsQueryCalled:
		host, _ := utf16String(data)
		c.queried(pid, host, time.Now())
	case dnsQueryCompleted:
		// QueryName, QueryType, QueryOptions, QueryStatus, QueryResults.
		host, rest := utf16String(data)
		if len(rest) > 16 {
			results, _ := utf16String(rest[16:])
			c.resolved(host, results)
		}
	}
}

// utf16String reads a null terminated UTF-16 string and returns what follows.
func utf16String(b []byte) (s string, rest []byte) {
	var u []uint16
	for len(b) >= 2 {
		r := binary.LittleEndian.Uint16(b)
		b = b[2:]
		if r == 0 {
			break
		}

		u = append(u, r)
	}

	return windows.UTF16ToString(u), b
}

// parseEvent decodes the send and receive events of the Kernel-Network
// provider.  The layout is PID, size, daddr, saddr, dport, sport, and daddr is
// the remote end in both directions.
func parseEvent(id uint16, data []byte) (pid uint32, proto string, remote netip.AddrPort, n uint32, recv, ok bool) {
	var addrLen int
	switch id {
	case 10, 11:
		proto, addrLen = "tcp", 4
	case 26, 27:
		proto, addrLen = "tcp", 16
	case 42, 43:
		proto, addrLen = "udp", 4
	case 58, 59:
		proto, addrLen = "udp", 16
	default:
		return 0, "", netip.AddrPort{}, 0, false, false
	}

	portOff := 8 + 2*addrLen
	if len(data) < portOff+4 {
		return 0, "", netip.AddrPort{}, 0, false, false
	}

	pid = binary.LittleEndian.Uint32(data)
	n = binary.LittleEndian.Uint32(data[4:])
	ip, _ := netip.AddrFromSlice(data[8 : 8+addrLen])
	remote = netip.AddrPortFrom(ip, binary.BigEndian.Uint16(data[portOff:]))

	// The receive events have the odd IDs.
	return pid, proto, remote, n, id%2 == 1, true
}

// sessionName is fixed on purpose.  A real-time session that nobody reads, left
// by a killed process, stalls the events of every other session on this
// provider, so the next start must take it over.
const sessionName = "SluiceAppNet"

func newProperties() (p *traceProperties) {
	return &traceProperties{
		BufferSize_:      uint32(unsafe.Sizeof(traceProperties{})),
		ClientContext:    1,
		Flags:            wnodeFlagTracedGUID,
		BufferSize:       64,
		MinimumBuffers:   8,
		MaximumBuffers:   64,
		LogFileMode:      eventTraceRealTime,
		FlushTimer:       1,
		LoggerNameOffset: uint32(unsafe.Offsetof(traceProperties{}.name)),
	}
}

func startTrace(session string, c *collector) (closeTrace func(), err error) {
	name, err := windows.UTF16PtrFromString(session)
	if err != nil {
		return nil, err
	}

	stopSession := func() {
		_, _, _ = procControlTrace.Call(0, uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(newProperties())), controlTraceStop)
	}

	var handleID uint64
	start := func() (code uintptr) {
		code, _, _ = procStartTrace.Call(
			uintptr(unsafe.Pointer(&handleID)),
			uintptr(unsafe.Pointer(name)),
			uintptr(unsafe.Pointer(newProperties())),
		)

		return code
	}

	code := start()
	if code == uintptr(windows.ERROR_ALREADY_EXISTS) {
		// Left over from a run that didn't shut down.
		stopSession()
		code = start()
	}

	if code != 0 {
		return nil, fmt.Errorf("starting the trace needs administrator rights: %w", windows.Errno(code))
	}

	code, _, _ = procEnableTraceEx2.Call(
		uintptr(handleID),
		uintptr(unsafe.Pointer(&kernelNetwork)),
		enableProvider,
		levelInformation,
		keywordIPv4And6,
		0, 0, 0,
	)
	if code != 0 {
		stopSession()

		return nil, fmt.Errorf("enabling the network provider: %w", windows.Errno(code))
	}

	// Without it only the names are missing, so a failure is not fatal.
	_, _, _ = procEnableTraceEx2.Call(
		uintptr(handleID),
		uintptr(unsafe.Pointer(&dnsClient)),
		enableProvider,
		levelInformation,
		0, 0, 0, 0,
	)

	target.Store(c)

	logfile := &traceLogfile{
		LoggerName:          name,
		ProcessTraceMode:    processTraceRealTime | processTraceRecord,
		EventRecordCallback: eventCallback,
	}
	handle, _, callErr := procOpenTrace.Call(uintptr(unsafe.Pointer(logfile)))
	if handle == invalidTraceHandle {
		stopSession()

		return nil, fmt.Errorf("opening the trace: %w", callErr)
	}

	finished := make(chan struct{})
	go func() {
		defer close(finished)

		// Blocks until the session stops.
		h := uint64(handle)
		_, _, _ = procProcessTrace.Call(uintptr(unsafe.Pointer(&h)), 1, 0, 0)
	}()

	return func() {
		stopSession()
		_, _, _ = procCloseTrace.Call(handle)
		<-finished
	}, nil
}

// lookupProc returns the program of pid.
func lookupProc(pid uint32) (p proc) {
	switch pid {
	case 0:
		return proc{name: "Idle"}
	case 4:
		return proc{name: "System"}
	}

	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return proc{name: "Exited or protected process"}
	}
	defer func() { _ = windows.CloseHandle(h) }()

	buf := make([]uint16, windows.MAX_LONG_PATH)
	size := uint32(len(buf))
	if err = windows.QueryFullProcessImageName(h, 0, &buf[0], &size); err != nil {
		return proc{name: "Exited or protected process"}
	}

	path := windows.UTF16ToString(buf[:size])

	return proc{name: filepath.Base(path), path: path}
}

// openConns returns the established TCP connections.
func openConns() (conns []openConn) {
	// MIB_TCPROW_OWNER_PID and MIB_TCP6ROW_OWNER_PID as byte offsets.
	conns = tcpTable(conns, windows.AF_INET, 24, 0, 12, 16, 20, 4)

	return tcpTable(conns, windows.AF_INET6, 56, 48, 24, 44, 52, 16)
}

func tcpTable(conns []openConn, family uint32, rowSize, stateOff, addrOff, portOff, pidOff, addrLen int) []openConn {
	const (
		tableOwnerPIDAll = 5
		established      = 5
	)

	size := uint32(32 * 1024)
	for range 3 {
		buf := make([]byte, size)
		code, _, _ := procGetExtendedTCPTable.Call(
			uintptr(unsafe.Pointer(&buf[0])),
			uintptr(unsafe.Pointer(&size)),
			0,
			uintptr(family),
			tableOwnerPIDAll,
			0,
		)
		if code == uintptr(windows.ERROR_INSUFFICIENT_BUFFER) {
			continue
		} else if code != 0 {
			return conns
		}

		count := int(binary.LittleEndian.Uint32(buf))
		for i := range count {
			off := 4 + i*rowSize
			if off+rowSize > len(buf) {
				break
			}

			row := buf[off : off+rowSize]
			if binary.LittleEndian.Uint32(row[stateOff:]) != established {
				continue
			}

			ip, _ := netip.AddrFromSlice(row[addrOff : addrOff+addrLen])
			conns = append(conns, openConn{
				remote: netip.AddrPortFrom(ip, binary.BigEndian.Uint16(row[portOff:])),
				pid:    binary.LittleEndian.Uint32(row[pidOff:]),
			})
		}

		break
	}

	return conns
}
