// minepanel-agent runs on a remote VPS and lets a MinePanel installation manage Minecraft
// servers on it. See docs/NODES.md.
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
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"flag"
	"fmt"
	"io"
	"log"
	"math/big"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"minepanel/internal/agent"
)

type config struct {
	Secret string `json:"secret"`
	Listen string `json:"listen"`
	Root   string `json:"root"`
}

const configDir = "/etc/minepanel-agent"

func main() {
	if len(os.Args) < 2 {
		fmt.Println("usage: minepanel-agent register --panel URL --token TOKEN [--host ADDRESS] | run")
		os.Exit(2)
	}
	switch os.Args[1] {
	case "register":
		register(os.Args[2:])
	case "run":
		run()
	default:
		log.Fatalf("unknown command %q", os.Args[1])
	}
}

func register(args []string) {
	fs := flag.NewFlagSet("register", flag.ExitOnError)
	panel := fs.String("panel", "", "panel URL, e.g. https://panel.example.com")
	token := fs.String("token", "", "one-time registration token from the panel")
	host := fs.String("host", "", "public address of this machine (defaults to the address the panel sees)")
	port := fs.Int("port", 8443, "port the agent listens on")
	_ = fs.Parse(args)
	if *panel == "" || *token == "" {
		log.Fatal("--panel and --token are required")
	}
	if err := os.MkdirAll(configDir, 0o700); err != nil {
		log.Fatal(err)
	}
	fingerprint, err := ensureCert()
	if err != nil {
		log.Fatal(err)
	}
	secretBytes := make([]byte, 32)
	if _, err := rand.Read(secretBytes); err != nil {
		log.Fatal(err)
	}
	cfg := config{Secret: hex.EncodeToString(secretBytes), Listen: fmt.Sprintf(":%d", *port), Root: "/var/lib/minepanel"}
	body, _ := json.Marshal(map[string]any{
		"token": *token, "secret": cfg.Secret, "fingerprint": fingerprint, "host": *host, "port": *port,
	})
	res, err := http.Post(strings.TrimRight(*panel, "/")+"/api/v1/agent/register", "application/json", bytes.NewReader(body))
	if err != nil {
		log.Fatalf("could not reach the panel: %v", err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(io.LimitReader(res.Body, 2048))
		log.Fatalf("the panel refused the registration: %s", strings.TrimSpace(string(msg)))
	}
	raw, _ := json.MarshalIndent(cfg, "", "  ")
	if err := os.WriteFile(filepath.Join(configDir, "config.json"), raw, 0o600); err != nil {
		log.Fatal(err)
	}
	fmt.Println("Registered with the panel. Start the agent with: systemctl enable --now minepanel-agent")
}

func run() {
	raw, err := os.ReadFile(filepath.Join(configDir, "config.json"))
	if err != nil {
		log.Fatalf("not registered yet: %v", err)
	}
	var cfg config
	if err := json.Unmarshal(raw, &cfg); err != nil || cfg.Secret == "" {
		log.Fatal("config.json is invalid")
	}
	a, err := agent.New(cfg.Root, cfg.Secret, "/var/run/docker.sock")
	if err != nil {
		log.Fatal(err)
	}
	a.Run()
	srv := &http.Server{
		Addr: cfg.Listen, Handler: a.Handler(), ReadHeaderTimeout: 10 * time.Second,
		TLSConfig: &tls.Config{MinVersion: tls.VersionTLS12},
	}
	log.Printf("minepanel-agent %s listening on %s", agent.Version, cfg.Listen)
	log.Fatal(srv.ListenAndServeTLS(filepath.Join(configDir, "cert.pem"), filepath.Join(configDir, "key.pem")))
}

// ensureCert creates a self-signed certificate once and returns its SHA-256 fingerprint,
// which the panel pins so the connection cannot be intercepted.
func ensureCert() (string, error) {
	certPath := filepath.Join(configDir, "cert.pem")
	if raw, err := os.ReadFile(certPath); err == nil {
		if block, _ := pem.Decode(raw); block != nil {
			sum := sha256.Sum256(block.Bytes)
			return hex.EncodeToString(sum[:]), nil
		}
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return "", err
	}
	serial, _ := rand.Int(rand.Reader, big.NewInt(1<<62))
	tpl := &x509.Certificate{
		SerialNumber: serial, Subject: pkix.Name{CommonName: "minepanel-agent"},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().AddDate(10, 0, 0),
		KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		DNSNames: []string{"minepanel-agent"},
	}
	der, err := x509.CreateCertificate(rand.Reader, tpl, tpl, &key.PublicKey, key)
	if err != nil {
		return "", err
	}
	keyDER, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(certPath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o644); err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(configDir, "key.pem"), pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER}), 0o600); err != nil {
		return "", err
	}
	sum := sha256.Sum256(der)
	return hex.EncodeToString(sum[:]), nil
}
