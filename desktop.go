// Hearth desktop serves the bundled app locally and account sync over pinned TLS.
package main

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"math/big"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

//go:embed www/*
var webFiles embed.FS

const maxBytes = 64 << 20

type slot struct {
	Desktop, Phone, Invite string
	Expires                int64
	Revision               int
	Digest                 string
}
type host struct {
	mu                                sync.Mutex
	dir, local, endpoint, fingerprint string
}
type request struct {
	Channel string `json:"channel"`
	Invite  string `json:"invite"`
	Base    int    `json:"base"`
	Payload string `json:"payload"`
}
type result map[string]any

func token(n int) string {
	b := make([]byte, n)
	if _, e := rand.Read(b); e != nil {
		panic(e)
	}
	return hex.EncodeToString(b)
}
func digest(body string) string { d := sha256.Sum256([]byte(body)); return hex.EncodeToString(d[:]) }
func writeAtomic(path string, b []byte) error {
	f, e := os.CreateTemp(filepath.Dir(path), ".pending-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	if _, e = f.Write(b); e == nil {
		e = f.Sync()
	}
	ce := f.Close()
	if e != nil {
		return e
	}
	if ce != nil {
		return ce
	}
	return os.Rename(f.Name(), path)
}
func identity(dir string) (tls.Certificate, string, error) {
	path := filepath.Join(dir, "identity.pem")
	data, e := os.ReadFile(path)
	if errors.Is(e, os.ErrNotExist) {
		key, e := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if e != nil {
			return tls.Certificate{}, "", e
		}
		serial, e := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
		if e != nil {
			return tls.Certificate{}, "", e
		}
		cert := x509.Certificate{SerialNumber: serial, Subject: pkix.Name{CommonName: "Hearth desktop"}, NotBefore: time.Now().Add(-24 * time.Hour), NotAfter: time.Now().AddDate(10, 0, 0), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
		der, e := x509.CreateCertificate(rand.Reader, &cert, &cert, &key.PublicKey, key)
		if e != nil {
			return tls.Certificate{}, "", e
		}
		priv, e := x509.MarshalECPrivateKey(key)
		if e != nil {
			return tls.Certificate{}, "", e
		}
		data = append(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: priv})...)
		if e = writeAtomic(path, data); e != nil {
			return tls.Certificate{}, "", e
		}
	} else if e != nil {
		return tls.Certificate{}, "", e
	}
	pair, e := tls.X509KeyPair(data, data)
	if e != nil {
		return pair, "", e
	}
	sum := sha256.Sum256(pair.Certificate[0])
	return pair, hex.EncodeToString(sum[:]), nil
}
func private(addr string) bool {
	ip, e := netip.ParseAddr(addr)
	if e != nil {
		return false
	}
	ip = ip.Unmap()
	return ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast()
}
func lanIP() string {
	addrs, _ := net.InterfaceAddrs()
	for _, addr := range addrs {
		ip, _, e := net.ParseCIDR(addr.String())
		if e == nil && ip.To4() != nil && ip.IsPrivate() && !ip.IsLoopback() {
			return ip.String()
		}
	}
	return ""
}
func (h *host) api(w http.ResponseWriter, r *http.Request, local bool) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if r.Method != "POST" || !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
		http.Error(w, "JSON POST required", 415)
		return
	}
	if local {
		if r.Host != h.local || r.Header.Get("Origin") != "http://"+h.local {
			http.Error(w, "Open the desktop app", 403)
			return
		}
	} else {
		addr, _, _ := net.SplitHostPort(r.RemoteAddr)
		if !private(addr) {
			http.Error(w, "Local network only", 403)
			return
		}
	}
	var q request
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes*2+4096)
	if e := json.NewDecoder(r.Body).Decode(&q); e != nil {
		http.Error(w, "Invalid or oversized request", 400)
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	action := strings.TrimPrefix(r.URL.Path, "/sync/")
	if action == "create" && local {
		q.Channel = token(16)
	}
	id, e := hex.DecodeString(q.Channel)
	if e != nil || len(id) != 16 {
		http.Error(w, "Unknown pairing", 404)
		return
	}
	dir := filepath.Join(h.dir, q.Channel)
	meta := filepath.Join(dir, "pair.json")
	var s slot
	if action != "create" {
		b, e := os.ReadFile(meta)
		if errors.Is(e, os.ErrNotExist) {
			http.Error(w, "Unknown pairing", 404)
			return
		}
		if e != nil || json.Unmarshal(b, &s) != nil {
			http.Error(w, "Could not read pairing", 500)
			return
		}
	}
	cred := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	owner := local && cred != "" && digest(cred) == s.Desktop
	phone := !local && cred != "" && digest(cred) == s.Phone
	out := result{}
	save := false
	switch action {
	case "create", "invite":
		if !local || action == "invite" && !owner {
			http.Error(w, "Desktop only", 403)
			return
		}
		if h.endpoint == "" {
			http.Error(w, "Connect the PC to a local network and restart Hearth", 409)
			return
		}
		if action == "create" {
			if e = os.Mkdir(dir, 0700); e != nil {
				http.Error(w, "Could not create pairing", 500)
				return
			}
			key := token(32)
			s.Desktop = digest(key)
			out["token"] = key
			out["channel"] = q.Channel
		}
		code := token(16)
		s.Invite = digest(code)
		s.Expires = time.Now().Add(10 * time.Minute).Unix()
		link, _ := json.Marshal(result{"endpoint": h.endpoint, "pin": h.fingerprint, "channel": q.Channel, "invite": code})
		out["link"] = "hearth1." + base64.RawURLEncoding.EncodeToString(link)
		save = true
	case "join":
		if local || q.Invite == "" || s.Invite != digest(q.Invite) || time.Now().Unix() >= s.Expires {
			http.Error(w, "Pairing link expired or already used", 403)
			return
		}
		key := token(32)
		s.Phone = digest(key)
		s.Invite = ""
		out["token"] = key
		save = true
	default:
		if !owner && !phone {
			http.Error(w, "Device is no longer paired", 403)
			return
		}
		switch action {
		case "status":
		case "read":
			if s.Revision == 0 {
				http.Error(w, "Waiting for first upload", 404)
				return
			}
			b, e := os.ReadFile(filepath.Join(dir, fmt.Sprintf("%d.json", s.Revision)))
			if e != nil {
				http.Error(w, "Could not read account", 500)
				return
			}
			out["payload"] = string(b)
		case "write":
			if len(q.Payload) > maxBytes || !json.Valid([]byte(q.Payload)) || !strings.HasPrefix(q.Payload, "{") {
				http.Error(w, "Invalid or oversized account", 400)
				return
			}
			next := digest(q.Payload)
			if next != s.Digest {
				if q.Base != s.Revision {
					http.Error(w, "Account changed on another device", 409)
					return
				}
				s.Revision++
				if e = writeAtomic(filepath.Join(dir, fmt.Sprintf("%d.json", s.Revision)), []byte(q.Payload)); e != nil {
					http.Error(w, "Could not save account", 500)
					return
				}
				s.Digest = next
				save = true
			}
		case "leave":
			s.Phone = ""
			s.Invite = ""
			if owner {
				s.Desktop = ""
			}
			save = true
		default:
			http.NotFound(w, r)
			return
		}
	}
	if save {
		b, _ := json.Marshal(s)
		if e = writeAtomic(meta, b); e != nil {
			http.Error(w, "Could not save pairing", 500)
			return
		}
		if action == "write" && s.Revision > 2 {
			os.Remove(filepath.Join(dir, fmt.Sprintf("%d.json", s.Revision-2)))
		}
	}
	out["rev"] = s.Revision
	out["digest"] = s.Digest
	w.Header().Set("Content-Type", "application/json")
	encoder := json.NewEncoder(w)
	encoder.SetEscapeHTML(false)
	encoder.Encode(out)
}

// Browsers cannot pin a private PC's certificate. The desktop companion
// performs this request using the certificate fingerprint from the invitation.
func (h *host) peer(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Method != "POST" || r.Header.Get("Origin") != "http://"+h.local || !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
		http.Error(w, "Desktop only", 403)
		return
	}
	var q struct {
		Endpoint, Pin, Token, Action string
		Body                         json.RawMessage
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBytes*2+4096)).Decode(&q); err != nil {
		http.Error(w, "Invalid request", 400)
		return
	}
	switch q.Action {
	case "status", "read", "write", "join", "leave":
	default:
		http.Error(w, "Unknown operation", 400)
		return
	}
	u, err := url.Parse(q.Endpoint)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || !private(u.Hostname()) || len(q.Pin) != 64 {
		http.Error(w, "Invalid pairing address", 400)
		return
	}
	transport := &http.Transport{TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12, InsecureSkipVerify: true, VerifyConnection: func(cs tls.ConnectionState) error {
		if len(cs.PeerCertificates) == 0 {
			return errors.New("missing PC identity")
		}
		c := cs.PeerCertificates[0]
		now := time.Now()
		if digest(string(c.Raw)) != q.Pin || now.Before(c.NotBefore) || now.After(c.NotAfter) {
			return errors.New("PC identity changed")
		}
		return nil
	}}, DialContext: (&net.Dialer{Timeout: 4 * time.Second}).DialContext}
	defer transport.CloseIdleConnections()
	client := http.Client{Transport: transport, Timeout: 90 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	req, err := http.NewRequestWithContext(r.Context(), "POST", q.Endpoint+"/sync/"+q.Action, bytes.NewReader(q.Body))
	if err != nil {
		http.Error(w, "Invalid pairing", 400)
		return
	}
	req.Header.Set("Authorization", "Bearer "+q.Token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		http.Error(w, "PC unreachable or its identity changed", 502)
		return
	}
	defer resp.Body.Close()
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(resp.StatusCode)
	io.Copy(w, io.LimitReader(resp.Body, maxBytes*2+4096))
}

func main() {
	advertised := flag.String("lan-ip", "", "private IPv4 address to advertise on a multi-network PC")
	uiPort := flag.Int("port", 8767, "desktop browser port")
	syncPort := flag.Int("sync-port", 8768, "encrypted local network sync port")
	dir := flag.String("data", "", "sync data directory")
	noBrowser := flag.Bool("no-browser", false, "run without opening a browser")
	flag.Parse()
	if *dir == "" {
		base, e := os.UserConfigDir()
		if e != nil {
			log.Fatal(e)
		}
		*dir = filepath.Join(base, "Hearth", "sync")
	}
	if e := os.MkdirAll(*dir, 0700); e != nil {
		log.Fatal(e)
	}
	local := fmt.Sprintf("127.0.0.1:%d", *uiPort)
	ui, e := net.Listen("tcp4", local)
	if e != nil {
		log.Fatal(e)
	}
	defer ui.Close()
	pair, pin, e := identity(*dir)
	if e != nil {
		log.Fatal(e)
	}
	if *advertised == "" {
		*advertised = lanIP()
	} else if !private(*advertised) {
		log.Fatal("Use a private local address")
	}
	endpoint := ""
	if *advertised != "" {
		endpoint = "https://" + net.JoinHostPort(*advertised, fmt.Sprint(*syncPort))
	}
	h := &host{dir: *dir, local: local, endpoint: endpoint, fingerprint: pin}
	assets, _ := fs.Sub(webFiles, "www")
	static := http.FileServer(http.FS(assets))
	localHandler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != local {
			http.Error(w, "Use the desktop loopback address", 403)
			return
		}
		if r.URL.Path == "/sync-peer" {
			h.peer(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/sync/") {
			h.api(w, r, true)
			return
		}
		if r.URL.Path == "/desktop-info" {
			w.Header().Set("Cache-Control", "no-store")
			fmt.Fprint(w, "hearth-desktop-1")
			return
		}
		w.Header().Set("X-Frame-Options", "DENY")
		static.ServeHTTP(w, r)
	})
	lan := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { h.api(w, r, false) }), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 2 * time.Minute, WriteTimeout: 2 * time.Minute, TLSConfig: &tls.Config{Certificates: []tls.Certificate{pair}, MinVersion: tls.VersionTLS12}}
	listen, e := net.Listen("tcp4", fmt.Sprintf(":%d", *syncPort))
	if e != nil {
		log.Fatal(e)
	}
	go func() {
		if e := lan.ServeTLS(listen, "", ""); e != nil {
			log.Print(e)
		}
	}()
	url := "http://" + local + "/"
	fmt.Println("Hearth is running at", url, "\nKeep this window open for sync.")
	if !*noBrowser {
		var cmd *exec.Cmd
		if runtime.GOOS == "windows" {
			cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
		} else {
			cmd = exec.Command("xdg-open", url)
		}
		if e := cmd.Start(); e == nil {
			go cmd.Wait()
		}
	}
	srv := http.Server{Handler: localHandler, ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(srv.Serve(ui))
}
