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

func TestSpigotBrowseAndLookup(t *testing.T) {
	original := marketClient
	defer func() { marketClient = original }()
	const resource = `{"id":28140,"title":"LuckPerms","tag":"Permissions","last_update":1748210400,"author":{"username":"Luck"},"stats":{"downloads":"1466009"}}`
	for _, q := range []string{"", "28140"} {
		marketClient = &http.Client{Transport: marketTransport(func(r *http.Request) (*http.Response, error) {
			params := r.URL.Query()
			body := resource
			if q == "" {
				if params.Get("action") != "listResources" || params.Get("page") != "2" || params.Get("limit") != "20" || params.Get("category") != "4" {
					t.Errorf("wrong browse params: %s", r.URL.RawQuery)
				}
				body = "[" + resource + "]"
			} else if params.Get("action") != "getResource" || params.Get("id") != q {
				t.Errorf("wrong lookup params: %s", r.URL.RawQuery)
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
		})}
		projects, err := (&App{}).spigotSearch(context.Background(), q, 20)
		if err != nil || len(projects) != 1 {
			t.Fatalf("search failed: %v", err)
		}
		if projects[0].Source != "spigot" || projects[0].Downloads != 1466009 || projects[0].URL != "https://www.spigotmc.org/resources/28140/" {
			t.Fatalf("wrong project: %+v", projects[0])
		}
	}
	if _, err := (&App{}).spigotSearch(context.Background(), "LuckPerms", 0); err == nil {
		t.Fatal("name search must not silently browse unrelated resources")
	}
}

func TestSpigotVersionsStayExternal(t *testing.T) {
	original := marketClient
	defer func() { marketClient = original }()
	marketClient = &http.Client{Transport: marketTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Query().Get("action") != "getResourceVersions" || r.URL.Query().Get("id") != "28140" {
			t.Error("wrong version request")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`[{"id":"590885","resource_id":28140,"version":"5.5.0","release_date":"1748251261","external_download_url":"http://127.0.0.1/private"}]`)), Header: make(http.Header)}, nil
	})}
	versions, err := (&App{}).spigotVersions(context.Background(), "28140")
	if err != nil || len(versions) != 1 {
		t.Fatalf("versions failed: %v", err)
	}
	v := versions[0]
	if v.ExternalURL == nil || *v.ExternalURL != "https://www.spigotmc.org/resources/28140/" || v.downloadURL != "" || v.Compatible {
		t.Fatal("Spigot metadata must never become a direct download or an invented compatibility claim")
	}
	compatible, err := (&App{}).versionsOf(context.Background(), &serverRow{}, "spigot", "28140", true)
	if err != nil || len(compatible) != 0 {
		t.Fatal("Spigot must not supply automatic-install dependencies")
	}
}
