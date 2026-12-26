package panel

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

type marketTransport func(*http.Request) (*http.Response, error)

func (f marketTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestMarketSearchOffset(t *testing.T) {
	original := marketClient
	defer func() { marketClient = original }()
	for _, source := range []string{"modrinth", "hangar"} {
		t.Run(source, func(t *testing.T) {
			marketClient = &http.Client{Transport: marketTransport(func(r *http.Request) (*http.Response, error) {
				if r.URL.Query().Get("offset") != "24" || r.URL.Query().Get("limit") != "24" {
					t.Errorf("expected second page of 24 results, got %s", r.URL.RawQuery)
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"hits":[],"result":[]}`)), Header: make(http.Header)}, nil
			})}
			a := &App{}
			var err error
			if source == "modrinth" {
				_, err = a.modrinthSearch(context.Background(), &serverRow{Software: "paper", Version: "1.21.4"}, "plugin", "", 24)
			} else {
				_, err = a.hangarSearch(context.Background(), "", 24)
			}
			if err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestAddonUploadPermission(t *testing.T) {
	var found bool
	for _, rule := range proxyRules {
		if rule.path == "addons/upload" && rule.method == "POST" {
			found = true
		}
	}
	if !found {
		t.Fatal("addon upload must be allowlisted")
	}
	user := &User{Role: "user", Access: []ServerAccess{{ServerID: "a1b2c3d4", Permissions: []string{"plugins"}}}}
	if !user.can("a1b2c3d4", addonPermission("plugin")) || user.can("a1b2c3d4", "files") || user.can("a1b2c3d4", addonPermission("mod")) {
		t.Fatal("plugin upload needs only plugin permission, not general Files access")
	}
}

func TestModrinthVersionsCompatibleFilter(t *testing.T) {
	original := marketClient
	defer func() { marketClient = original }()
	marketClient = &http.Client{Transport: marketTransport(func(r *http.Request) (*http.Response, error) {
		q := r.URL.Query()
		if !strings.Contains(q.Get("loaders"), `"fabric"`) || q.Get("game_versions") != `["1.20.1"]` {
			t.Errorf("expected the server's loader and game version as filters, got %s", r.URL.RawQuery)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`[]`)), Header: make(http.Header)}, nil
	})}
	if _, err := (&App{}).modrinthVersions(context.Background(), &serverRow{Software: "fabric", Version: "1.20.1"}, "swbUV1cr", true); err != nil {
		t.Fatal(err)
	}
}
