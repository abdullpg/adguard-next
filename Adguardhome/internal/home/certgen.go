package home

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"encoding/pem"
	"math/big"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

// certLifetime is the longest a browser accepts.
const certLifetime = 397 * 24 * time.Hour

const certDirName = "certs"

// generateCerts writes a local CA and a server certificate for name into dir.
// The key of the CA is thrown away and the CA is constrained to name, so a
// device which trusts it can't be attacked with it for any other site.
func generateCerts(dir, name string, ips []net.IP, now time.Time) (err error) {
	caKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}

	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}

	serial := func() (n *big.Int) {
		// rand.Int only fails if the reader does, and crypto/rand doesn't.
		n, _ = rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 127))

		return n
	}

	var ranges []*net.IPNet
	for _, ip := range ips {
		if v4 := ip.To4(); v4 != nil {
			ip = v4
		}

		ranges = append(ranges, &net.IPNet{IP: ip, Mask: net.CIDRMask(8*len(ip), 8*len(ip))})
	}

	ca := &x509.Certificate{
		SerialNumber:                serial(),
		Subject:                     pkix.Name{CommonName: "Sluice local CA (" + name + ")"},
		NotBefore:                   now.Add(-time.Hour),
		NotAfter:                    now.Add(certLifetime),
		KeyUsage:                    x509.KeyUsageCertSign,
		BasicConstraintsValid:       true,
		IsCA:                        true,
		MaxPathLenZero:              true,
		PermittedDNSDomainsCritical: true,
		PermittedDNSDomains:         []string{name, "localhost"},
		PermittedIPRanges:           ranges,
	}
	leaf := &x509.Certificate{
		SerialNumber: serial(),
		Subject:      pkix.Name{CommonName: name},
		NotBefore:    ca.NotBefore,
		NotAfter:     ca.NotAfter,
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		DNSNames:     []string{name, "localhost"},
		IPAddresses:  ips,
	}

	caDER, err := x509.CreateCertificate(rand.Reader, ca, ca, &caKey.PublicKey, caKey)
	if err != nil {
		return err
	}

	leafDER, err := x509.CreateCertificate(rand.Reader, leaf, ca, &key.PublicKey, caKey)
	if err != nil {
		return err
	}

	keyDER, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return err
	}

	if err = os.MkdirAll(dir, 0o700); err != nil {
		return err
	}

	certPEM := func(der []byte) []byte { return pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}) }
	for file, data := range map[string][]byte{
		"ca.crt":     certPEM(caDER),
		"server.crt": append(certPEM(leafDER), certPEM(caDER)...),
		"server.key": pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: keyDER}),
	} {
		if err = os.WriteFile(filepath.Join(dir, file), data, 0o600); err != nil {
			return err
		}
	}

	return nil
}

// localIPs returns the loopback and private addresses of this computer.
func localIPs() (ips []net.IP) {
	ips = []net.IP{net.IPv4(127, 0, 0, 1).To4(), net.IPv6loopback}

	// The error only leaves the list at loopback.
	addrs, _ := net.InterfaceAddrs()
	for _, a := range addrs {
		if n, ok := a.(*net.IPNet); ok && n.IP.IsPrivate() {
			ips = append(ips, n.IP)
		}
	}

	return ips
}

// handleTLSGenerate is the handler for the POST /control/tls/generate HTTP API.
// It only writes files; the user still has to apply the configuration.
func (web *webAPI) handleTLSGenerate(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	req := struct {
		ServerName string `json:"server_name"`
	}{}

	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&req)
	if err != nil || !hostnameRe.MatchString(req.ServerName) {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusBadRequest, "tls: enter a server name such as sluice.lan")

		return
	}

	dir := filepath.Join(web.conf.workDir, certDirName)
	// Never overwrite files which the current configuration may point at.
	dir = filepath.Join(dir, time.Now().Format("20060102-150405"))
	if err = generateCerts(dir, req.ServerName, localIPs(), time.Now()); err != nil {
		aghhttp.ErrorAndLog(ctx, web.logger, r, w, http.StatusInternalServerError, "tls: generating: %s", err)

		return
	}

	aghhttp.WriteJSONResponseOK(ctx, web.logger, w, r, map[string]string{
		"certificate_path": filepath.Join(dir, "server.crt"),
		"private_key_path": filepath.Join(dir, "server.key"),
		"ca_path":          filepath.Join(dir, "ca.crt"),
	})
}

// handleTLSCA is the handler for the GET /control/tls/ca HTTP API.  It serves
// the newest generated CA certificate.
func (web *webAPI) handleTLSCA(w http.ResponseWriter, r *http.Request) {
	// Glob returns sorted names, and the directories are named by time.
	found, _ := filepath.Glob(filepath.Join(web.conf.workDir, certDirName, "*", "ca.crt"))
	if len(found) == 0 {
		aghhttp.ErrorAndLog(r.Context(), web.logger, r, w, http.StatusNotFound, "tls: no certificate was generated yet")

		return
	}

	w.Header().Set("Content-Type", "application/x-x509-ca-cert")
	w.Header().Set("Content-Disposition", `attachment; filename="sluice-ca.crt"`)
	http.ServeFile(w, r, found[len(found)-1])
}
