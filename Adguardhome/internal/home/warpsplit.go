package home

// warpsplit.go: IP pinning untuk split tunnel hostname.
//
// Cloudflare WARP di mode tunnel_only tidak menangani DNS, sehingga exclusion
// berbasis hostname tidak pernah memicu pembaruan tabel routing.  Solusinya:
// setiap kali daftar hostname berubah, resolve masing-masing nama ke IP dan
// tambahkan via "warp-cli tunnel ip add".  Goroutine background menyegarkan
// IP tiap refreshInterval supaya CDN (Akamai, Cloudflare) tetap ter-bypass
// meski IP-nya berganti.

import (
	"context"
	"encoding/json"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
)

const splitIPRefreshInterval = 5 * time.Minute

// splitPinnedFile menyimpan IP yang ditambahkan oleh penyegar, supaya IP milik
// host yang sudah dihapus bisa dibuang tanpa menyentuh IP buatan pengguna.
const splitPinnedFile = "warp-pinned.json"

// splitIPPinner menyimpan status goroutine penyegar IP.
var splitIPPinner = &splitPinState{}

type splitPinState struct {
	path    string
	trigger chan struct{}
	once    sync.Once
}

// start memulai goroutine penyegar (dipanggil satu kali saat Sluice nyala).
func (s *splitPinState) start(dataDir string) {
	s.once.Do(func() {
		s.path = filepath.Join(dataDir, splitPinnedFile)
		s.trigger = make(chan struct{}, 1)
		go s.loop()
	})
}

// kick meminta refresh segera (non-blocking).
func (s *splitPinState) kick() {
	select {
	case s.trigger <- struct{}{}:
	default:
	}
}

func (s *splitPinState) loop() {
	ticker := time.NewTicker(splitIPRefreshInterval)
	defer ticker.Stop()

	// Jalan sekali di awal supaya IP langsung ter-pin setelah start.
	s.refresh()

	for {
		select {
		case <-s.trigger:
			s.refresh()
		case <-ticker.C:
			s.refresh()
		}
	}
}

// refresh menambahkan IP host yang dikecualikan dan membuang IP buatan penyegar
// yang hostnya sudah dihapus.  WARP hanya terputus kalau memang ada perubahan.
//
// ponytail: IP lama CDN dari host yang masih ada tidak dibuang sampai hostnya
// dihapus; tambahkan masa kedaluwarsa bila daftarnya membengkak.
func (s *splitPinState) refresh() {
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	out, err := runWarpCLI(ctx, "tunnel", "host", "list")
	if err != nil {
		return
	}
	hosts := parseSplitList(out)

	out, err = runWarpCLI(ctx, "tunnel", "ip", "list")
	if err != nil {
		return
	}
	existing := parseSplitList(out)

	wanted := map[string]string{} // prefix -> host pemiliknya
	for _, host := range hosts {
		// Wildcard: apex saja.  IP CDN dipakai bersama banyak situs.
		addrs, lErr := net.DefaultResolver.LookupHost(ctx, strings.TrimPrefix(host, "*."))
		if lErr != nil {
			continue
		}
		for _, a := range addrs {
			if ip, pErr := netip.ParseAddr(a); pErr == nil && ip.IsGlobalUnicast() && !ip.IsPrivate() {
				wanted[netip.PrefixFrom(ip, ip.BitLen()).String()] = host
			}
		}
	}

	pinned := map[string]string{}
	if b, rErr := os.ReadFile(s.path); rErr == nil {
		_ = json.Unmarshal(b, &pinned)
	}

	add, remove := pinDiff(wanted, pinned, existing, hosts)
	if len(add)+len(remove) == 0 {
		return
	}

	warpKeepConnected(ctx, func() {
		for _, p := range remove {
			if _, cErr := runWarpCLI(ctx, ipArgs("remove", p)...); cErr == nil {
				delete(pinned, p)
			}
		}
		for _, p := range add {
			if _, cErr := runWarpCLI(ctx, ipArgs("add", p)...); cErr == nil {
				pinned[p] = wanted[p]
			}
		}
	})

	if b, mErr := json.Marshal(pinned); mErr == nil {
		_ = os.WriteFile(s.path, b, 0o600)
	}
}

// pinDiff menghitung IP yang harus ditambah dan dibuang.  Yang dibuang hanya
// IP buatan penyegar yang host pemiliknya sudah tidak ada; IP buatan pengguna
// tidak pernah disentuh.
func pinDiff(wanted, pinned map[string]string, existing, hosts []string) (add, remove []string) {
	for p := range wanted {
		if !slices.Contains(existing, p) {
			add = append(add, p)
		}
	}

	for p, host := range pinned {
		if !slices.Contains(hosts, host) && wanted[p] == "" && slices.Contains(existing, p) {
			remove = append(remove, p)
		}
	}

	slices.Sort(add)
	slices.Sort(remove)

	return add, remove
}

// ipArgs menyusun argumen warp-cli untuk menambah atau menghapus satu prefix.
func ipArgs(verb, prefix string) (args []string) {
	p, err := netip.ParsePrefix(prefix)
	if err == nil && p.Bits() < p.Addr().BitLen() {
		return []string{"tunnel", "ip", verb + "-range", prefix}
	}

	addr, _, _ := strings.Cut(prefix, "/")

	return []string{"tunnel", "ip", verb, addr}
}

// warpKeepConnected menjalankan change.  warp-cli memutus tunnel saat setelan
// berubah, jadi tunnel disambung lagi bila sebelumnya tersambung.
func warpKeepConnected(ctx context.Context, change func()) {
	before, _ := runWarpCLI(ctx, "status")
	change()
	if strings.Contains(before, "Connected") {
		_ = warpConnectNow(ctx)
	}
}

// parseSplitList mengambil entri buatan CLI dari output "warp-cli tunnel
// host|ip list".  Format baris: "  tokopedia.com (CLI exclude)".
func parseSplitList(out string) (entries []string) {
	entries = []string{}
	for _, line := range strings.Split(out, "\n") {
		if name, ok := strings.CutSuffix(strings.TrimSpace(line), " (CLI exclude)"); ok {
			entries = append(entries, name)
		}
	}

	return entries
}
