package panel

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestWorldRoutesNeedWorldsPermission(t *testing.T) {
	want := map[string]bool{"GET worlds": true, "POST worlds": true, "POST worlds/activate": true, "POST worlds/regenerate": true, "DELETE worlds": true, "GET map/status": true, "POST map/accept": true}
	for _, rule := range proxyRules {
		key := rule.method + " " + rule.path
		if want[key] {
			if rule.permission != "worlds" {
				t.Fatalf("%s must need the worlds permission", key)
			}
			delete(want, key)
		}
		if strings.HasPrefix(rule.path, "map/files") {
			t.Fatal("map files are only reachable through a map link")
		}
	}
	if len(want) != 0 {
		t.Fatalf("not allowlisted: %v", want)
	}
	user := &User{Role: "user", Access: []ServerAccess{{ServerID: "a1b2c3d4", Permissions: []string{"files"}}}}
	if user.can("a1b2c3d4", "worlds") {
		t.Fatal("Files access alone must not manage worlds")
	}
}

func TestMapLinkIsSandboxedAndExpires(t *testing.T) {
	var gotPath, gotAuth, gotCookie string
	agent := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotAuth, gotCookie = r.URL.Path, r.Header.Get("Authorization"), r.Header.Get("Cookie")
		w.Header().Set("Set-Cookie", "evil=1")
		if strings.HasSuffix(r.URL.Path, "/map/files/") {
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte("<html><head><title>BlueMap</title></head></html>"))
			return
		}
		_, _ = w.Write([]byte("tile"))
	}))
	defer agent.Close()

	a := &App{limiter: newLimiter()}
	now := time.Now()
	a.mapSessions = map[string]*mapSession{
		"good":  {serverID: "a1b2c3d4", node: nodeRow{ID: "n1", URL: agent.URL, Secret: "node-secret"}, used: now, created: now},
		"idle":  {serverID: "a1b2c3d4", node: nodeRow{ID: "n1", URL: agent.URL}, used: now.Add(-mapIdle - time.Minute), created: now.Add(-time.Hour)},
		"stale": {serverID: "a1b2c3d4", node: nodeRow{ID: "n1", URL: agent.URL}, used: now, created: now.Add(-mapLife - time.Minute)},
	}
	get := func(path string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", path, nil)
		req.Header.Set("Cookie", "minepanel_session=abc")
		w := httptest.NewRecorder()
		a.Handler().ServeHTTP(w, req)
		return w
	}

	page := get("/api/v1/map/good/")
	if page.Code != 200 || !strings.Contains(page.Body.String(), "<head><script>") || !strings.Contains(page.Body.String(), "<title>BlueMap</title>") {
		t.Fatalf("page: %d %s", page.Code, page.Body)
	}
	if gotPath != "/v1/servers/a1b2c3d4/map/files/" || gotAuth != "Bearer node-secret" || gotCookie != "" {
		t.Fatalf("agent saw path=%q auth=%q cookie=%q", gotPath, gotAuth, gotCookie)
	}
	tile := get("/api/v1/map/good/maps/world/tiles/0/x1.prbm")
	if tile.Code != 200 || tile.Body.String() != "tile" || gotPath != "/v1/servers/a1b2c3d4/map/files/maps/world/tiles/0/x1.prbm" {
		t.Fatalf("tile: %d %q via %q", tile.Code, tile.Body, gotPath)
	}
	for _, res := range []*httptest.ResponseRecorder{page, tile} {
		csp := res.Header().Get("Content-Security-Policy")
		if !strings.Contains(csp, "sandbox") || strings.Contains(csp, "allow-same-origin") || !strings.Contains(csp, "frame-ancestors 'self'") {
			t.Fatalf("map responses must be sandboxed away from the panel's login, got %q", csp)
		}
		if res.Header().Get("Set-Cookie") != "" {
			t.Fatal("the map must never set cookies")
		}
	}
	for _, token := range []string{"idle", "stale", "unknown"} {
		if res := get("/api/v1/map/" + token + "/"); res.Code != http.StatusUnauthorized {
			t.Fatalf("%s link must be refused, got %d", token, res.Code)
		}
	}
}
