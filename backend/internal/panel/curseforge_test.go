package panel

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
)

const cfProjectFixture = `{"id":42,"gameId":432,"classId":5,"slug":"test-plugin","name":"Test plugin","isAvailable":true,"allowModDistribution":true,"logo":{"url":"https://media.forgecdn.net/icon.png"}}`
const cfFileFixture = `{"id":99,"modId":42,"displayName":"v2","fileName":"Plugin.jar","fileLength":100,"isAvailable":true,"fileDate":"2026-12-01T00:00:00Z","downloadUrl":"https://edge.forgecdn.net/files/1/2/Plugin.jar","gameVersions":["1.21.4"],"hashes":[{"algo":1,"value":"published-file-checksum"}],"dependencies":[{"modId":43,"relationType":3},{"modId":44,"relationType":2}]}`

func cfMock(t *testing.T, handler func(*http.Request) (int, string)) *App {
	t.Helper()
	previous := marketClient
	t.Cleanup(func() { marketClient = previous })
	marketClient = &http.Client{Transport: marketTransport(func(r *http.Request) (*http.Response, error) {
		if r.Header.Get("x-api-key") == "" || r.URL.Scheme != "https" || r.URL.Host != "api.curseforge.com" || r.URL.Query().Has("api-key") {
			t.Fatal("API authentication must be a private header sent only to the official host")
		}
		status, body := handler(r)
		return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	// A synthetic credential, never an actual user's key.
	return &App{cfg: Config{CurseForgeKey: "test-only-credential"}}
}

func TestCurseForgeSearch(t *testing.T) {
	a := cfMock(t, func(r *http.Request) (int, string) {
		q := r.URL.Query()
		if r.URL.Path != "/v1/mods/search" || q.Get("gameId") != "432" || q.Get("classId") != "5" || q.Get("gameVersion") != "1.21.4" || q.Get("index") != "24" || q.Get("pageSize") != "24" || q.Get("searchFilter") != "test & query" {
			t.Fatal("wrong search filters or pagination")
		}
		return 200, `{"data":[` + cfProjectFixture + `]}`
	})
	list, err := a.curseforgeSearch(context.Background(), &serverRow{Software: "paper", Version: "1.21.4"}, "test & query", 24)
	if err != nil || len(list) != 1 || list[0].Source != "curseforge" || list[0].ID != "42" || list[0].URL != "https://www.curseforge.com/minecraft/bukkit-plugins/test-plugin" {
		t.Fatal("search did not return the real plugin link")
	}
}

func TestCurseForgeMissingKey(t *testing.T) {
	old := marketClient
	t.Cleanup(func() { marketClient = old })
	marketClient = &http.Client{Transport: marketTransport(func(*http.Request) (*http.Response, error) {
		t.Fatal("missing key must not call CurseForge")
		return nil, nil
	})}
	_, err := (&App{}).curseforgeSearch(context.Background(), &serverRow{Software: "paper"}, "", 0)
	if err == nil || !strings.Contains(err.Error(), "CURSEFORGE_API_KEY") {
		t.Fatal("missing actionable key error")
	}
}

func TestCurseForgeVersionsAndFile(t *testing.T) {
	a := cfMock(t, func(r *http.Request) (int, string) {
		switch r.URL.Path {
		case "/v1/mods/42":
			return 200, `{"data":` + cfProjectFixture + `}`
		case "/v1/mods/42/files":
			if r.URL.Query().Get("gameVersion") != "1.21.4" {
				t.Fatal("compatible versions must filter the Minecraft version")
			}
			return 200, `{"data":[` + cfFileFixture + `]}`
		case "/v1/mods/42/files/99":
			return 200, `{"data":` + cfFileFixture + `}`
		}
		t.Fatal("unexpected API route")
		return 404, ``
	})
	s := &serverRow{Software: "paper", Version: "1.21.4"}
	list, err := a.versionsOf(context.Background(), s, "curseforge", "42", true)
	if err != nil || len(list) != 1 || !list[0].Compatible || len(list[0].requires) != 1 || list[0].requires[0].projectID != "43" || list[0].sha1 == "" {
		t.Fatal("compatible version, required dependencies or published checksum missing")
	}
	v, err := a.curseforgeFile(context.Background(), s, "42", "99")
	if err != nil || v.downloadURL == "" {
		t.Fatal("single-file install lookup failed")
	}
	icon, err := a.projectIcon(context.Background(), "curseforge", "42")
	if err != nil || icon == nil {
		t.Fatal("installed project icon missing")
	}
	raw, _ := json.Marshal(v)
	if strings.Contains(string(raw), "downloadKey") || strings.Contains(string(raw), a.cfg.CurseForgeKey) || strings.Contains(string(raw), "edge.forgecdn.net") {
		t.Fatal("private installation details leaked to browser DTO")
	}
}

func TestCurseForgeDistributionAndCompatibility(t *testing.T) {
	var p curseforgeProject
	var f curseforgeFile
	_ = json.Unmarshal([]byte(cfProjectFixture), &p)
	_ = json.Unmarshal([]byte(cfFileFixture), &f)
	s := &serverRow{Software: "paper", Version: "1.21.4"}
	for _, raw := range []string{"", "https://attacker.example/plugin.jar", "https://edge.forgecdn.net:444/plugin.jar", "https://edge.forgecdn.net/plugin.jar?api-key=bad"} {
		f.DownloadURL = raw
		v := curseforgeVersion(f, &p, s)
		if v.downloadURL != "" || v.ExternalURL == nil {
			t.Fatal("unapproved or missing downloads must be external only")
		}
	}
	f.DownloadURL = "https://edge.forgecdn.net/files/1/2/Plugin.jar"
	no := false
	p.Distribution = &no
	v := curseforgeVersion(f, &p, s)
	if v.downloadURL != "" || v.ExternalURL == nil || !strings.HasSuffix(*v.ExternalURL, "test-plugin/files/99") {
		t.Fatal("author distribution restriction was bypassed")
	}
	p.Distribution = nil
	f.Games = []string{"1.20.1"}
	if curseforgeVersion(f, &p, s).Compatible {
		t.Fatal("wrong Minecraft version was marked compatible")
	}
	f.Games = []string{"1.21.4", "Paper"}
	s.Software = "spigot"
	if curseforgeVersion(f, &p, s).Compatible {
		t.Fatal("Paper-only file was marked compatible with Spigot")
	}
}

func TestCurseForgeInvalidIdentity(t *testing.T) {
	a := cfMock(t, func(r *http.Request) (int, string) {
		if strings.HasSuffix(r.URL.Path, "/files/99") {
			return 200, `{"data":` + strings.Replace(cfFileFixture, `"modId":42`, `"modId":77`, 1) + `}`
		}
		return 200, `{"data":` + cfProjectFixture + `}`
	})
	for _, id := range []string{"../42", "0", "-42", "42?x=1", "042"} {
		if _, err := a.curseforgeProject(context.Background(), id); err == nil {
			t.Fatal("invalid identity accepted")
		}
	}
	if _, err := a.curseforgeFile(context.Background(), &serverRow{Software: "paper"}, "42", "99"); err == nil {
		t.Fatal("file from another project accepted")
	}
}

func TestCurseForgeErrorsDoNotEchoProviderBody(t *testing.T) {
	for _, status := range []int{401, 403, 429, 500} {
		t.Run(fmt.Sprint(status), func(t *testing.T) {
			a := cfMock(t, func(*http.Request) (int, string) { return status, `{"error":"provider-private-body"}` })
			err := a.curseforgeJSON(context.Background(), "/mods/42", &map[string]any{})
			if err == nil || strings.Contains(err.Error(), "provider-private-body") {
				t.Fatal("provider response leaked or failure ignored")
			}
		})
	}
}

func TestCurseForgeDoesNotRedirectAPIKey(t *testing.T) {
	old := marketClient
	t.Cleanup(func() { marketClient = old })
	calls := 0
	marketClient = &http.Client{Transport: marketTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		if r.URL.Hostname() != "api.curseforge.com" {
			t.Fatal("API key followed a redirect outside CurseForge")
		}
		return &http.Response{StatusCode: 302, Header: http.Header{"Location": []string{"https://attacker.example/private"}}, Body: io.NopCloser(strings.NewReader("")), Request: r}, nil
	})}
	a := &App{cfg: Config{CurseForgeKey: "test-only-credential"}}
	if err := a.curseforgeJSON(context.Background(), "/mods/42", &map[string]any{}); err == nil || calls != 1 {
		t.Fatal("API redirect must be rejected without a second request")
	}
}

func TestCurseForgeFilesPagination(t *testing.T) {
	a := cfMock(t, func(r *http.Request) (int, string) {
		if r.URL.Path == "/v1/mods/42" {
			return 200, `{"data":` + cfProjectFixture + `}`
		}
		if r.URL.Query().Get("index") == "0" {
			files := make([]string, 50)
			for i := range files {
				files[i] = strings.Replace(cfFileFixture, `"gameVersions":["1.21.4"]`, `"gameVersions":["1.20.1"]`, 1)
			}
			return 200, `{"data":[` + strings.Join(files, ",") + `]}`
		}
		if r.URL.Query().Get("index") != "50" {
			t.Fatal("unexpected file-page offset")
		}
		return 200, `{"data":[` + cfFileFixture + `]}`
	})
	list, err := a.curseforgeVersions(context.Background(), &serverRow{Software: "paper", Version: "1.21.4"}, "42", true)
	if err != nil || len(list) != 1 || list[0].ID != "99" {
		t.Fatal("compatible file on the next page was lost")
	}
}
