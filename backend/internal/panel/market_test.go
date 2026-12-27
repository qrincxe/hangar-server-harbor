package panel

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

type marketTransport func(*http.Request) (*http.Response, error)

func TestProjectIcon(t *testing.T) {
	original := marketClient
	defer func() { marketClient = original }()
	for _, source := range []string{"modrinth", "hangar"} {
		t.Run(source, func(t *testing.T) {
			marketClient = &http.Client{Transport: marketTransport(func(r *http.Request) (*http.Response, error) {
				want := modrinthAPI + "/project/LuckPerms"
				if source == "hangar" {
					want = hangarAPI + "/projects/LuckPerms"
				}
				if r.URL.String() != want {
					t.Fatalf("unexpected lookup: %s", r.URL)
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"icon_url":"https://cdn.modrinth.com/icon.png","avatarUrl":"https://hangarcdn.papermc.io/icon.png"}`)), Header: make(http.Header)}, nil
			})}
			icon, err := (&App{}).projectIcon(context.Background(), source, "LuckPerms")
			if err != nil || icon == nil || !strings.HasSuffix(*icon, "/icon.png") {
				t.Fatalf("missing project icon: %v %v", icon, err)
			}
		})
	}
	marketClient = &http.Client{Transport: marketTransport(func(r *http.Request) (*http.Response, error) {
		t.Fatal("invalid lookup must not reach the directory")
		return nil, nil
	})}
	for _, id := range []string{"", "..", "../private", "x?url=bad", "a%2fb"} {
		if _, err := (&App{}).projectIcon(context.Background(), "modrinth", id); err == nil {
			t.Fatalf("accepted invalid project ID %q", id)
		}
	}
	if _, err := (&App{}).projectIcon(context.Background(), "manual", "test"); err == nil {
		t.Fatal("accepted an unsupported directory")
	}
}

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

// One BlueMap release is several files; a Paper server must get the Paper one, not whichever
// was uploaded last.
func TestPreferOwnBuild(t *testing.T) {
	day := time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)
	v := func(name string, at time.Time, loaders ...string) *MarketVersion {
		return &MarketVersion{Name: name, PublishedAt: at, Loaders: loaders, Compatible: true}
	}
	names := func(list []*MarketVersion) string {
		out := []string{}
		for _, x := range list {
			out = append(out, x.Name)
		}
		return strings.Join(out, ",")
	}
	list := []*MarketVersion{
		v("5.31-spigot", day.Add(2*time.Minute), "spigot"),
		v("5.31-paper", day, "folia", "paper", "purpur"),
		v("5.30-spigot", day.Add(-7*24*time.Hour), "spigot"),
		v("5.30-paper", day.Add(-7*24*time.Hour-time.Minute), "folia", "paper", "purpur"),
	}
	preferOwnBuild(list, "paper")
	if got := names(list); got != "5.31-paper,5.31-spigot,5.30-paper,5.30-spigot" {
		t.Fatalf("paper server got %s", got)
	}
	preferOwnBuild(list, "spigot")
	if got := names(list); got != "5.31-spigot,5.31-paper,5.30-spigot,5.30-paper" {
		t.Fatalf("spigot server got %s", got)
	}
	// An older release never jumps ahead of a newer one.
	old := []*MarketVersion{v("2.0", day, "spigot", "bukkit"), v("1.0", day.Add(-30*24*time.Hour), "paper")}
	preferOwnBuild(old, "paper")
	if got := names(old); got != "2.0,1.0" {
		t.Fatalf("older release moved ahead: %s", got)
	}
}
