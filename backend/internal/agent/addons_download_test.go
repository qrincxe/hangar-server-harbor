package agent

import (
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type addonTransport func(*http.Request) (*http.Response, error)

func (f addonTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestCurseForgeAuthenticatedDownload(t *testing.T) {
	old := downloadClient
	t.Cleanup(func() { downloadClient = old })
	content := "PK\x03\x04test-jar"
	sum := sha1.Sum([]byte(content))
	requests := 0
	client := *old
	client.Transport = addonTransport(func(r *http.Request) (*http.Response, error) {
		requests++
		if !curseforgeDownloadHost(r.URL.Hostname()) || r.Header.Get("x-api-key") == "" {
			t.Fatal("CDN request needs private header")
		}
		if r.URL.Hostname() == "edge.forgecdn.net" {
			return &http.Response{StatusCode: 302, Header: http.Header{"Location": []string{"https://mediafilez.forgecdn.net/files/1/2/Plugin.jar"}}, Body: io.NopCloser(strings.NewReader("")), Request: r}, nil
		}
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(content)), Request: r}, nil
	})
	downloadClient = &client
	f := addonFile{URL: "https://edge.forgecdn.net/files/1/2/Plugin.jar", FileName: "Plugin.jar", SHA1: hex.EncodeToString(sum[:]), DownloadKey: "test-only-credential", addonMeta: addonMeta{Source: "curseforge", ProjectID: "42"}}
	dir := t.TempDir()
	if err := (&Agent{}).downloadAddon(dir, f); err != nil {
		t.Fatal("authenticated download failed")
	}
	if requests != 2 {
		t.Fatal("official CDN redirect not followed")
	}
	if raw, err := os.ReadFile(filepath.Join(dir, "Plugin.jar")); err != nil || string(raw) != content {
		t.Fatal("downloaded JAR not saved")
	}
	raw, _ := json.Marshal(f.addonMeta)
	if strings.Contains(string(raw), "downloadKey") || strings.Contains(string(raw), f.DownloadKey) {
		t.Fatal("key persisted in addon metadata")
	}
	f.SHA1 = strings.Repeat("0", 40)
	f.FileName = "Bad.jar"
	if err := (&Agent{}).downloadAddon(dir, f); err == nil {
		t.Fatal("checksum mismatch accepted")
	}
	if _, err := os.Stat(filepath.Join(dir, "Bad.jar")); !os.IsNotExist(err) {
		t.Fatal("bad checksum replaced a file")
	}
}

func TestCurseForgeRedirectDoesNotLeakKey(t *testing.T) {
	initial, _ := http.NewRequest("GET", "https://edge.forgecdn.net/file.jar", nil)
	initial.Header.Set("x-api-key", "test-only-credential")
	for _, target := range []string{"https://cdn.modrinth.com/file.jar", "https://attacker.example/file.jar", "http://mediafilez.forgecdn.net/file.jar", "https://edge.forgecdn.net:444/file.jar"} {
		r, _ := http.NewRequest("GET", target, nil)
		if err := downloadClient.CheckRedirect(r, []*http.Request{initial}); err == nil {
			t.Fatal("key-bearing redirect escaped the official HTTPS CDN")
		}
	}
}

func TestCurseForgeDownloadRejectsMissingKeyAndOtherHosts(t *testing.T) {
	old := downloadClient
	t.Cleanup(func() { downloadClient = old })
	downloadClient = &http.Client{Transport: addonTransport(func(*http.Request) (*http.Response, error) {
		t.Fatal("invalid authenticated download must not make a request")
		return nil, nil
	})}
	for _, f := range []addonFile{
		{URL: "https://edge.forgecdn.net/a.jar", FileName: "Plugin.jar", addonMeta: addonMeta{Source: "curseforge"}},
		{URL: "https://cdn.modrinth.com/a.jar", FileName: "Plugin.jar", DownloadKey: "test-only-credential", addonMeta: addonMeta{Source: "curseforge"}},
	} {
		if err := (&Agent{}).downloadAddon(t.TempDir(), f); err == nil {
			t.Fatal("unsafe download accepted")
		}
	}
}
