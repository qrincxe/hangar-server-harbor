package agent

import (
	"bytes"
	"compress/gzip"
	"encoding/binary"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
)

const testID = "a1b2c3d4"

// levelDat builds a tiny level.dat holding Data.WorldGenSettings.seed, with decoys around it.
func levelDat(t *testing.T, seed int64) []byte {
	t.Helper()
	var b bytes.Buffer
	name := func(tag byte, n string) {
		b.WriteByte(tag)
		_ = binary.Write(&b, binary.BigEndian, uint16(len(n)))
		b.WriteString(n)
	}
	name(10, "")
	name(10, "Data")
	name(8, "LevelName")
	_ = binary.Write(&b, binary.BigEndian, uint16(5))
	b.WriteString("world")
	name(9, "Decoys") // a list of compounds that also contain a "seed"
	b.WriteByte(10)
	_ = binary.Write(&b, binary.BigEndian, int32(1))
	name(4, "seed")
	_ = binary.Write(&b, binary.BigEndian, int64(111))
	b.WriteByte(0)
	name(12, "Longs")
	_ = binary.Write(&b, binary.BigEndian, int32(2))
	_ = binary.Write(&b, binary.BigEndian, [2]int64{1, 2})
	name(10, "WorldGenSettings")
	name(1, "bonus_chest")
	b.WriteByte(0)
	name(4, "seed")
	_ = binary.Write(&b, binary.BigEndian, seed)
	b.WriteByte(0)
	b.WriteByte(0)
	b.WriteByte(0)
	var out bytes.Buffer
	gz := gzip.NewWriter(&out)
	_, _ = gz.Write(b.Bytes())
	_ = gz.Close()
	return out.Bytes()
}

func worldAgent(t *testing.T, software, version string) (*Agent, *bool) {
	t.Helper()
	a, err := New(t.TempDir(), "test-agent-token", "")
	if err != nil {
		t.Fatal(err)
	}
	running := false
	a.runningCheck = func(string) (bool, error) { return running, nil }
	if err := os.MkdirAll(a.dataDir(testID), 0o755); err != nil {
		t.Fatal(err)
	}
	spec, _ := json.Marshal(Spec{ID: testID, Software: software, Version: version, Java: "21", Port: 25565, RamMB: 2048, CPULimit: 100})
	if err := os.WriteFile(a.metaPath(testID, "spec"), spec, 0o600); err != nil {
		t.Fatal(err)
	}
	return a, &running
}

func makeWorld(t *testing.T, a *Agent, name string, seed int64) {
	t.Helper()
	dir := filepath.Join(a.dataDir(testID), name)
	if err := os.MkdirAll(filepath.Join(dir, "region"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "level.dat"), levelDat(t, seed), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "region", "r.0.0.mca"), make([]byte, 4096), 0o644); err != nil {
		t.Fatal(err)
	}
}

type worldsReply struct {
	Active string      `json:"active"`
	Worlds []worldInfo `json:"worlds"`
	Error  string      `json:"error"`
}

func call(t *testing.T, a *Agent, method, path, body string) (int, worldsReply) {
	t.Helper()
	req := httptest.NewRequest(method, "/v1/servers/"+testID+path, strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer test-agent-token")
	w := httptest.NewRecorder()
	a.Handler().ServeHTTP(w, req)
	var out worldsReply
	_ = json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out
}

func find(t *testing.T, list []worldInfo, name string) worldInfo {
	t.Helper()
	for _, w := range list {
		if w.Name == name {
			return w
		}
	}
	t.Fatalf("world %q is not listed", name)
	return worldInfo{}
}

func TestWorldsListReadsSeedAndGroupsDimensions(t *testing.T) {
	a, _ := worldAgent(t, "paper", "1.21.4")
	makeWorld(t, a, "world", -4172144997902289642)
	makeWorld(t, a, "world_nether", 1)
	makeWorld(t, a, "world_the_end", 1)
	makeWorld(t, a, "creative", 42)
	_ = os.MkdirAll(filepath.Join(a.dataDir(testID), "plugins"), 0o755)

	code, out := call(t, a, "GET", "/worlds", "")
	if code != 200 || out.Active != "world" || len(out.Worlds) != 2 {
		t.Fatalf("got %d %+v", code, out)
	}
	main := find(t, out.Worlds, "world")
	if !main.Active || !main.Generated || main.Seed == nil || *main.Seed != "-4172144997902289642" {
		t.Fatalf("main world wrong: %+v", main)
	}
	if strings.Join(main.Dimensions, ",") != "overworld,nether,end" || main.Size < 3*4096 {
		t.Fatalf("dimensions or size wrong: %+v", main)
	}
	if other := find(t, out.Worlds, "creative"); other.Active || *other.Seed != "42" {
		t.Fatalf("second world wrong: %+v", other)
	}
}

func TestWorldCreateUsesSeedOnNextStart(t *testing.T) {
	a, running := worldAgent(t, "paper", "1.21.4")
	makeWorld(t, a, "world", 7)

	*running = true
	if code, out := call(t, a, "POST", "/worlds", `{"name":"skyblock","seed":"12345","levelType":"flat","activate":true}`); code != 409 {
		t.Fatalf("switching while running must be refused, got %d %+v", code, out)
	}
	*running = false
	code, out := call(t, a, "POST", "/worlds", `{"name":"skyblock","seed":"12345","levelType":"flat","structures":false,"activate":true}`)
	if code != 200 || out.Active != "skyblock" {
		t.Fatalf("got %d %+v", code, out)
	}
	created := find(t, out.Worlds, "skyblock")
	if created.Generated || *created.Seed != "12345" || *created.LevelType != "flat" {
		t.Fatalf("planned world wrong: %+v", created)
	}
	props, _ := readProperties(a.propsPath(testID))
	if props["level-name"] != "skyblock" || props["level-seed"] != "12345" || props["level-type"] != "minecraft:flat" || props["generate-structures"] != "false" {
		t.Fatalf("server.properties wrong: %v", props)
	}
	if _, err := os.Stat(filepath.Join(a.dataDir(testID), "world", "level.dat")); err != nil {
		t.Fatal("the previous world must stay on disk")
	}

	// A blank seed gets a random one, so it can still be shown and reused.
	code, out = call(t, a, "POST", "/worlds", `{"name":"lucky"}`)
	if code != 200 || out.Active != "skyblock" {
		t.Fatalf("got %d %+v", code, out)
	}
	if seed := find(t, out.Worlds, "lucky").Seed; seed == nil || *seed == "" {
		t.Fatal("a random seed should have been chosen")
	}

	for _, body := range []string{`{"name":"../etc"}`, `{"name":"world"}`, `{"name":"WORLD"}`, `{"name":"a_nether"}`, `{"name":"ok","levelType":"moon"}`, `{"name":"ok","seed":"a\nb"}`, `{"name":"Lucky"}`} {
		if code, _ := call(t, a, "POST", "/worlds", body); code != 400 && code != 409 {
			t.Fatalf("%s should be rejected, got %d", body, code)
		}
	}
}

func TestLevelTypeMatchesMinecraftVersion(t *testing.T) {
	for version, want := range map[string]string{"1.16.5": "largeBiomes", "1.18.2": "largeBiomes", "1.19": "minecraft:large_biomes", "1.21.4": "minecraft:large_biomes", "26.1": "minecraft:large_biomes"} {
		if got := levelTypeValue(version, "large_biomes"); got != want {
			t.Fatalf("%s: got %s, want %s", version, got, want)
		}
	}
}

func TestWorldSwitchRegenerateDelete(t *testing.T) {
	a, running := worldAgent(t, "paper", "1.21.4")
	makeWorld(t, a, "world", 7)
	makeWorld(t, a, "world_nether", 7)
	makeWorld(t, a, "creative", 42)
	tiles := filepath.Join(a.dataDir(testID), mapWebRoot, "maps", "world", "tiles")
	_ = os.MkdirAll(tiles, 0o755)

	if code, _ := call(t, a, "DELETE", "/worlds?name=world", ""); code != 409 {
		t.Fatalf("the world in use must not be deletable, got %d", code)
	}
	*running = true
	for _, req := range [][3]string{{"POST", "/worlds/activate", `{"name":"creative"}`}, {"POST", "/worlds/regenerate", `{"name":"world","seed":"9"}`}, {"DELETE", "/worlds?name=creative", ""}} {
		if code, _ := call(t, a, req[0], req[1], req[2]); code != 409 {
			t.Fatalf("%s %s must need a stopped server, got %d", req[0], req[1], code)
		}
	}
	if _, err := os.Stat(filepath.Join(a.dataDir(testID), "world", "level.dat")); err != nil {
		t.Fatal("a refused request must not touch the world")
	}
	*running = false

	code, out := call(t, a, "POST", "/worlds/regenerate", `{"name":"world","seed":"99887766","backup":true}`)
	if code != 200 {
		t.Fatalf("regenerate got %d %+v", code, out)
	}
	regenerated := find(t, out.Worlds, "world")
	if regenerated.Generated || *regenerated.Seed != "99887766" || !regenerated.Active {
		t.Fatalf("regenerated world wrong: %+v", regenerated)
	}
	for _, gone := range []string{"world", "world_nether", filepath.Join(mapWebRoot, "maps", "world")} {
		if _, err := os.Stat(filepath.Join(a.dataDir(testID), gone)); !os.IsNotExist(err) {
			t.Fatalf("%s should have been removed", gone)
		}
	}
	if len(a.listBackups(testID)) != 1 {
		t.Fatal("a backup should have been made first")
	}
	if props, _ := readProperties(a.propsPath(testID)); props["level-seed"] != "99887766" || props["level-name"] != "world" {
		t.Fatalf("server.properties wrong: %v", props)
	}

	if code, out = call(t, a, "POST", "/worlds/activate", `{"name":"creative"}`); code != 200 || out.Active != "creative" {
		t.Fatalf("switch got %d %+v", code, out)
	}
	if props, _ := readProperties(a.propsPath(testID)); props["level-seed"] != "99887766" {
		t.Fatal("switching to an existing world must not rewrite generation settings")
	}
	if code, out = call(t, a, "DELETE", "/worlds?name=world", ""); code != 200 || len(out.Worlds) != 1 {
		t.Fatalf("delete got %d %+v", code, out)
	}
	if code, _ = call(t, a, "POST", "/worlds/activate", `{"name":"plugins"}`); code != 404 {
		t.Fatalf("only real worlds can be selected, got %d", code)
	}
}

func TestWorldDeleteLeavesSymlinksAlone(t *testing.T) {
	a, _ := worldAgent(t, "paper", "1.21.4")
	makeWorld(t, a, "world", 7)
	outside := t.TempDir()
	if err := os.WriteFile(filepath.Join(outside, "level.dat"), levelDat(t, 1), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(a.dataDir(testID), "linked")); err != nil {
		t.Skip("symlinks unavailable")
	}
	if code, _ := call(t, a, "DELETE", "/worlds?name=linked", ""); code != 404 {
		t.Fatalf("a symlink is not a world, got %d", code)
	}
	if _, err := os.Stat(filepath.Join(outside, "level.dat")); err != nil {
		t.Fatal("files outside the server folder were touched")
	}
}

func TestMapSetupAndFiles(t *testing.T) {
	a, _ := worldAgent(t, "paper", "1.21.4")
	get := func(path string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", "/v1/servers/"+testID+path, nil)
		req.Header.Set("Authorization", "Bearer test-agent-token")
		w := httptest.NewRecorder()
		a.Handler().ServeHTTP(w, req)
		return w
	}
	status := func(method, path string) mapStatus {
		req := httptest.NewRequest(method, "/v1/servers/"+testID+path, strings.NewReader("{}"))
		req.Header.Set("Authorization", "Bearer test-agent-token")
		w := httptest.NewRecorder()
		a.Handler().ServeHTTP(w, req)
		var st mapStatus
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &st) != nil {
			t.Fatalf("%s %s got %d %s", method, path, w.Code, w.Body)
		}
		return st
	}
	if st := status("GET", "/map/status"); !st.Supported || st.Installed || st.Accepted || st.Ready {
		t.Fatalf("fresh server: %+v", st)
	}
	data := a.dataDir(testID)
	_ = os.MkdirAll(filepath.Join(data, "plugins", "BlueMap"), 0o755)
	_ = os.WriteFile(filepath.Join(data, "plugins", "bluemap-5.31-paper.jar"), []byte("jar"), 0o644)
	conf := filepath.Join(data, "plugins", "BlueMap", "core.conf")
	_ = os.WriteFile(conf, []byte("# comment\naccept-download: false\nmetrics: true\n"), 0o644)
	if st := status("GET", "/map/status"); !st.Installed || st.Accepted {
		t.Fatalf("installed, not accepted: %+v", st)
	}
	if st := status("POST", "/map/accept"); !st.Accepted {
		t.Fatalf("after accepting: %+v", st)
	}
	if raw, _ := os.ReadFile(conf); string(raw) != "# comment\naccept-download: true\nmetrics: true\n" {
		t.Fatalf("config rewritten wrongly: %q", raw)
	}
	_ = os.Remove(conf)
	if st := status("POST", "/map/accept"); !st.Accepted {
		t.Fatal("accepting must work before BlueMap has written its config")
	}

	web := filepath.Join(data, mapWebRoot)
	_ = os.MkdirAll(filepath.Join(web, "maps", "world", "tiles", "0"), 0o755)
	_ = os.WriteFile(filepath.Join(web, "index.html"), []byte("<html><head></head></html>"), 0o644)
	_ = os.WriteFile(filepath.Join(web, "settings.json"), []byte(`{"maps":["world"]}`), 0o644)
	_ = os.WriteFile(filepath.Join(web, "sql.php"), []byte("<?php"), 0o644)
	_ = os.WriteFile(filepath.Join(web, "maps", "world", "textures.json.gz"), []byte("gzipped"), 0o644)
	_ = os.WriteFile(filepath.Join(data, "server.properties"), []byte("rcon.password=secret\n"), 0o644)
	if st := status("GET", "/map/status"); !st.Ready {
		t.Fatalf("drawn map not detected: %+v", st)
	}
	if w := get("/map/files/"); w.Code != 200 || !strings.Contains(w.Body.String(), "<head>") || !strings.HasPrefix(w.Header().Get("Content-Type"), "text/html") {
		t.Fatalf("index: %d %q", w.Code, w.Header().Get("Content-Type"))
	}
	if w := get("/map/files/maps/world/textures.json"); w.Code != 200 || w.Header().Get("Content-Encoding") != "gzip" || w.Body.String() != "gzipped" {
		t.Fatalf("gzipped file: %d %v", w.Code, w.Header())
	}
	if w := get("/map/files/maps/world/tiles/0/x1/z2.prbm"); w.Code != http.StatusNoContent {
		t.Fatalf("a missing tile must be empty, got %d", w.Code)
	}
	for _, p := range []string{"/map/files/nope.json", "/map/files/sql.php", "/map/files/..%2f..%2fserver.properties", "/map/files/%2e%2e/%2e%2e/server.properties"} {
		if w := get(p); w.Code == 200 || strings.Contains(w.Body.String(), "secret") {
			t.Fatalf("%s must not be served, got %d", p, w.Code)
		}
	}
	jar := filepath.Join(data, "plugins", "bluemap-5.31-paper.jar")
	if err := os.Remove(jar); err != nil {
		t.Fatal(err)
	}
	if st := status("GET", "/map/status"); st.Installed || st.Ready || st.Accepted || st.Drawn != 0 || st.View != nil || st.PlayersLost {
		t.Fatalf("saved map must not appear live after removing BlueMap: %+v", st)
	}
	if w := get("/map/files/"); w.Code != http.StatusNotFound {
		t.Fatalf("old map links must stop serving after removal: %d", w.Code)
	}
	for _, p := range []string{conf, filepath.Join(web, "settings.json"), filepath.Join(web, "maps", "world", "textures.json.gz")} {
		if _, err := os.Stat(p); err != nil {
			t.Fatalf("removing BlueMap must keep saved data: %s: %v", p, err)
		}
	}
	if err := os.WriteFile(jar, []byte("jar"), 0o644); err != nil {
		t.Fatal(err)
	}
	if st := status("GET", "/map/status"); !st.Installed || !st.Ready || !st.Accepted {
		t.Fatalf("reinstall must reuse saved maps and settings: %+v", st)
	}

	vanilla, _ := worldAgent(t, "vanilla", "1.21.4")
	a = vanilla
	if st := status("GET", "/map/status"); st.Supported {
		t.Fatal("vanilla cannot run BlueMap")
	}
}

func installTestBlueMap(t *testing.T, a *Agent, software string) {
	t.Helper()
	dir, _ := mapLayout(software)
	jar := filepath.Join(a.dataDir(testID), dir, "bluemap-test.jar")
	if err := os.MkdirAll(filepath.Dir(jar), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(jar, []byte("jar"), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestMapOpensOverDrawnTerrain(t *testing.T) {
	a, _ := worldAgent(t, "paper", "1.21.4")
	installTestBlueMap(t, a, "paper")
	web := filepath.Join(a.dataDir(testID), mapWebRoot)
	write := func(rel, body string) {
		p := filepath.Join(web, rel)
		_ = os.MkdirAll(filepath.Dir(p), 0o755)
		_ = os.WriteFile(p, []byte(body), 0o644)
	}
	write("index.html", "<html><head></head></html>")
	write("settings.json", `{"maps":["world","../evil","world_nether"]}`)
	write("maps/world/settings.json", `{"startPos":[0,0],"hires":{"tileSize":[32,32],"translate":[2,2]}}`)
	st, err := a.mapStatus(testID)
	if err != nil || !st.Ready || st.Drawn != 0 || st.View == nil || st.View.Map != "world" {
		t.Fatalf("a map without terrain must say so: %+v %v", st, err)
	}
	// A new world whose spawn is far from 0,0: only a small patch there has been drawn.
	// BlueMap stores piece 10,-20 as x1/0/z-2/0: one folder per digit.
	for _, tile := range []string{"x1/0/z-2/0", "x1/0/z-1/9", "x1/1/z-2/0", "x1/1/z-1/9"} {
		write("maps/world/tiles/0/"+tile+".prbm.gz", "tile")
	}
	write("maps/world/tiles/0/x10/notes.txt", "ignored")
	st, _ = a.mapStatus(testID)
	if st.Drawn != 4 || st.View == nil {
		t.Fatalf("drawn terrain not found: %+v", st)
	}
	// The four tiles span blocks 322..386 and -638..-574, so their middle is 354,-606.
	if v := *st.View; v.Map != "world" || v.X != 354 || v.Z != -606 || v.Distance != 250 {
		t.Fatalf("the map must open over the drawn patch, got %+v", v)
	}
}

func TestMapFollowsWorldSwitchWithoutOldMapFallback(t *testing.T) {
	a, _ := worldAgent(t, "paper", "1.21.4")
	installTestBlueMap(t, a, "paper")
	web := filepath.Join(a.dataDir(testID), mapWebRoot)
	write := func(rel, body string) {
		t.Helper()
		p := filepath.Join(web, rel)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("index.html", "<html><head></head></html>")
	write("settings.json", `{"maps":["world","world_nether"]}`)
	write("maps/world/tiles/0/x0/z0.prbm.gz", "old tile")
	makeWorld(t, a, "world", 1)
	makeWorld(t, a, "newworld", 2)
	if code, _ := call(t, a, "POST", "/worlds/activate", `{"name":"newworld"}`); code != 200 {
		t.Fatalf("switch: %d", code)
	}
	st, err := a.mapStatus(testID)
	if err != nil || st.Ready || st.Drawn != 0 || st.View != nil || st.ActiveWorld != "newworld" {
		t.Fatalf("must not display the old world while the new map is missing: %+v %v", st, err)
	}
	write("settings.json", `{"maps":["world","newworld_nether","newworld"]}`)
	write("maps/newworld/settings.json", `{"startPos":[100,-200]}`)
	st, _ = a.mapStatus(testID)
	if !st.Ready || st.Drawn != 0 || st.View == nil || st.View.Map != "newworld" || st.View.X != 100 || st.View.Z != -200 {
		t.Fatalf("even an undrawn map must target the selected overworld: %+v", st)
	}
	write("maps/newworld/tiles/0/x1/0/z-2/0.prbm.gz", "new tile")
	st, _ = a.mapStatus(testID)
	if st.Drawn != 1 || st.View == nil || st.View.Map != "newworld" {
		t.Fatalf("new terrain: %+v", st)
	}
	if code, _ := call(t, a, "POST", "/worlds/activate", `{"name":"world"}`); code != 200 {
		t.Fatalf("switch back: %d", code)
	}
	st, _ = a.mapStatus(testID)
	if !st.Ready || st.Drawn != 1 || st.View == nil || st.View.Map != "world" {
		t.Fatalf("switch back: %+v", st)
	}
	if _, err := os.Stat(filepath.Join(web, "maps/newworld/tiles/0/x1/0/z-2/0.prbm.gz")); err != nil {
		t.Fatal("switching must preserve other maps", err)
	}
}

func TestMapMatchesCustomIDToActiveOverworld(t *testing.T) {
	for _, software := range []string{"paper", "fabric"} {
		t.Run(software, func(t *testing.T) {
			a, _ := worldAgent(t, software, "1.21.4")
			installTestBlueMap(t, a, software)
			data := a.dataDir(testID)
			write := func(rel, body string) {
				t.Helper()
				p := filepath.Join(data, rel)
				if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
					t.Fatal(err)
				}
			}
			write("server.properties", "level-name=newworld\n")
			write(mapWebRoot+"/index.html", "<html></html>")
			write(mapWebRoot+"/settings.json", `{"maps":["old","nether","custom"]}`)
			_, config := mapLayout(software)
			configs := filepath.ToSlash(filepath.Join(filepath.Dir(config), "maps"))
			write(configs+"/old.conf", "world: \"world\"\ndimension: \"minecraft:overworld\"\n")
			write(configs+"/nether.conf", "world: \"newworld\"\ndimension: \"minecraft:the_nether\"\n")
			write(configs+"/custom.conf", "# world: \"world\"\nworld: \"newworld\"\ndimension: \"minecraft:overworld\"\n")
			st, err := a.mapStatus(testID)
			if err != nil || !st.Ready || st.View == nil || st.View.Map != "custom" {
				t.Fatalf("custom overworld: %+v %v", st, err)
			}
		})
	}
}

func TestWorldInUseGetsItsOwnMaps(t *testing.T) {
	for _, tc := range []struct{ software, netherWorld string }{{"paper", "survival_nether"}, {"fabric", "survival"}} {
		t.Run(tc.software, func(t *testing.T) {
			a, _ := worldAgent(t, tc.software, "1.21.4")
			installTestBlueMap(t, a, tc.software)
			data := a.dataDir(testID)
			write := func(rel, body string) {
				t.Helper()
				p := filepath.Join(data, rel)
				if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
					t.Fatal(err)
				}
			}
			_, config := mapLayout(tc.software)
			maps := filepath.ToSlash(filepath.Join(filepath.Dir(config), "maps"))
			read := func(name string) string {
				raw, _ := os.ReadFile(filepath.Join(data, maps, name))
				return string(raw)
			}
			write("server.properties", "level-name=survival\n")

			// Before BlueMap has written anything, it creates the maps itself.
			a.ensureWorldMaps(testID)
			if items, _ := os.ReadDir(filepath.Join(data, maps)); len(items) != 0 {
				t.Fatalf("nothing may be written before BlueMap's first start: %v", items)
			}

			oldWorld := "world: \"world\"\ndimension: \"minecraft:overworld\"\nname: \"world (overworld)\"\nsky-light: 1\n"
			write(maps+"/world.conf", oldWorld)
			write(maps+"/world_nether.conf", "world: \"world_nether\"\ndimension: \"minecraft:the_nether\"\nname: \"old nether\"\nsky-light: 0\n")
			// A different map already uses the name the new one would get.
			write(maps+"/survival.conf", "world: \"elsewhere\"\ndimension: \"minecraft:overworld\"\nsky-light: 1\n")
			a.ensureWorldMaps(testID)

			got := read("survival_2.conf")
			if mapConfigValue([]byte(got), "world") != "survival" || mapConfigValue([]byte(got), "dimension") != "minecraft:overworld" || !strings.Contains(got, "sky-light: 1") {
				t.Fatalf("overworld map: %q", got)
			}
			nether := read("survival_nether.conf")
			if mapConfigValue([]byte(nether), "world") != tc.netherWorld || !strings.Contains(nether, "sky-light: 0") {
				t.Fatalf("nether map: %q", nether)
			}
			if read("survival_the_end.conf") != "" {
				t.Fatal("a dimension BlueMap has no map for must stay without one")
			}
			if read("world.conf") != oldWorld || mapConfigValue([]byte(read("survival.conf")), "world") != "elsewhere" {
				t.Fatal("existing maps must stay untouched")
			}

			// Running it again adds nothing.
			a.ensureWorldMaps(testID)
			if items, _ := os.ReadDir(filepath.Join(data, maps)); len(items) != 5 {
				t.Fatalf("maps written twice: %v", items)
			}

			// Once BlueMap has loaded it, the panel opens that map.
			write(mapWebRoot+"/index.html", "<html></html>")
			write(mapWebRoot+"/settings.json", `{"maps":["world","survival_2"]}`)
			if st, err := a.mapStatus(testID); err != nil || !st.Ready || st.View == nil || st.View.Map != "survival_2" {
				t.Fatalf("status: %+v %v", st, err)
			}
		})
	}
}

func TestWorldChangesOnlyTouchTheirOwnMaps(t *testing.T) {
	a, _ := worldAgent(t, "paper", "1.21.4")
	installTestBlueMap(t, a, "paper")
	data := a.dataDir(testID)
	write := func(rel, body string) {
		t.Helper()
		p := filepath.Join(data, rel)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	exists := func(rel string) bool {
		_, err := os.Stat(filepath.Join(data, rel))
		return err == nil
	}
	makeWorld(t, a, "world", 1)
	makeWorld(t, a, "survival", 2)
	write("server.properties", "level-name=world\n")
	conf := func(world, dimension string) string {
		return "world: \"" + world + "\"\ndimension: \"" + dimension + "\"\nname: \"x\"\n"
	}
	write("plugins/BlueMap/maps/world.conf", conf("world", "minecraft:overworld"))
	write("plugins/BlueMap/maps/world_nether.conf", conf("world_nether", "minecraft:the_nether"))
	for _, m := range []string{"world", "world_nether", "survival", "survival_nether"} {
		write(mapWebRoot+"/maps/"+m+"/tiles/0/x0/z0.prbm.gz", "tile")
	}
	write(mapWebRoot+"/index.html", "<html></html>")

	// Switching on the Worlds page prepares the new world's maps straight away.
	if code, _ := call(t, a, "POST", "/worlds/activate", `{"name":"survival"}`); code != 200 {
		t.Fatalf("switch: %d", code)
	}
	if !exists("plugins/BlueMap/maps/survival.conf") || !exists("plugins/BlueMap/maps/survival_nether.conf") {
		t.Fatal("the selected world got no maps")
	}

	// A map named after the world in use, but drawing another one, is never opened for it.
	write("plugins/BlueMap/maps/survival.conf", conf("elsewhere", "minecraft:overworld"))
	write(mapWebRoot+"/settings.json", `{"maps":["world","survival"]}`)
	if st, _ := a.mapStatus(testID); st.Ready || st.View != nil {
		t.Fatalf("opened a map of another world: %+v", st.View)
	}
	write("plugins/BlueMap/maps/survival.conf", conf("survival", "minecraft:overworld"))

	// Regenerating a world redraws its own maps only.
	if code, _ := call(t, a, "POST", "/worlds/regenerate", `{"name":"survival","seed":"7"}`); code != 200 {
		t.Fatalf("regenerate: %d", code)
	}
	if exists(mapWebRoot+"/maps/survival") || exists(mapWebRoot+"/maps/survival_nether") {
		t.Fatal("the regenerated world's old drawing stayed")
	}
	if !exists(mapWebRoot+"/maps/world/tiles/0/x0/z0.prbm.gz") || !exists(mapWebRoot+"/maps/world_nether") {
		t.Fatal("regenerating one world wiped another world's map")
	}
	if !exists("plugins/BlueMap/maps/survival.conf") {
		t.Fatal("the regenerated world must keep its map settings")
	}

	// Deleting a world removes its maps from BlueMap, and nothing else.
	if code, _ := call(t, a, "DELETE", "/worlds?name=world", ""); code != 200 {
		t.Fatalf("delete: %d", code)
	}
	if exists(mapWebRoot+"/maps/world") || exists(mapWebRoot+"/maps/world_nether") || exists("plugins/BlueMap/maps/world.conf") || exists("plugins/BlueMap/maps/world_nether.conf") {
		t.Fatal("the deleted world's maps stayed")
	}
	if !exists("plugins/BlueMap/maps/survival.conf") || !exists("plugins/BlueMap/maps/survival_nether.conf") {
		t.Fatal("deleting one world removed another world's map settings")
	}
}

func TestWorldChosenInSettingsOrFilesGetsMaps(t *testing.T) {
	a, _ := worldAgent(t, "paper", "1.21.4")
	data := a.dataDir(testID)
	if err := os.MkdirAll(filepath.Join(data, "plugins/BlueMap/maps"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(data, "plugins/BlueMap/maps/world.conf"), []byte("world: \"world\"\ndimension: \"minecraft:overworld\"\nname: \"x\"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if code, _ := call(t, a, "PUT", "/properties", `{"level-name":"viaSettings"}`); code != 200 {
		t.Fatalf("settings: %d", code)
	}
	if _, err := os.Stat(filepath.Join(data, "plugins/BlueMap/maps/viaSettings.conf")); err != nil {
		t.Fatal("a world chosen in the settings got no map", err)
	}
	if code, _ := call(t, a, "PUT", "/files/content", `{"path":"server.properties","content":"level-name=viaFiles\n"}`); code != 200 {
		t.Fatalf("files: %d", code)
	}
	if _, err := os.Stat(filepath.Join(data, "plugins/BlueMap/maps/viaFiles.conf")); err != nil {
		t.Fatal("a world chosen by editing the file got no map", err)
	}
}

func TestMapPlayersAndModernWorldLayout(t *testing.T) {
	a, _ := worldAgent(t, "paper", "26.4.1")
	installTestBlueMap(t, a, "paper")
	data := a.dataDir(testID)
	write := func(rel, body string) {
		t.Helper()
		p := filepath.Join(data, rel)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	read := func(rel string) string {
		raw, _ := os.ReadFile(filepath.Join(data, rel))
		return string(raw)
	}
	write("server.properties", "level-name=survival\n")

	// Before BlueMap has set itself up, nothing is written for it.
	a.ensureWorldMaps(testID)
	if read("plugins/BlueMap/plugin.conf") != "" {
		t.Fatal("no BlueMap settings may appear before BlueMap is set up")
	}

	// BlueMap's own file has player saving commented out: the panel turns it on, once.
	write("plugins/BlueMap/plugin.conf", "live-player-markers: true\n#write-players-interval: 3\nskin-download: true\n")
	a.ensureWorldMaps(testID)
	want := "live-player-markers: true\nwrite-players-interval: 3\nskin-download: true\n"
	if got := read("plugins/BlueMap/plugin.conf"); got != want {
		t.Fatalf("player saving not turned on: %q", got)
	}
	// A value the owner chose stays.
	write("plugins/BlueMap/plugin.conf", "write-players-interval: 0\n")
	a.ensureWorldMaps(testID)
	if got := read("plugins/BlueMap/plugin.conf"); got != "write-players-interval: 0\n" {
		t.Fatalf("the owner's value was changed: %q", got)
	}
	// A file without the setting gets it added.
	write("plugins/BlueMap/plugin.conf", "skin-download: true\n")
	a.ensureWorldMaps(testID)
	if got := read("plugins/BlueMap/plugin.conf"); !strings.Contains(got, "skin-download: true\n") || !strings.Contains(got, "\nwrite-players-interval: 3\n") {
		t.Fatalf("player saving not added: %q", got)
	}

	// Since Minecraft 26.1 the Nether and the End live inside the world's folder, so their maps
	// point at that folder too, not at folders beside it that no longer exist.
	for _, m := range []struct{ id, dimension string }{{"world", "minecraft:overworld"}, {"world_the_nether", "minecraft:the_nether"}, {"world_the_end", "minecraft:the_end"}} {
		write("plugins/BlueMap/maps/"+m.id+".conf", "world: \"world\"\ndimension: \""+m.dimension+"\"\nname: \"x\"\n")
	}
	a.ensureWorldMaps(testID)
	for _, name := range []string{"survival", "survival_nether", "survival_the_end"} {
		if got := mapConfigValue([]byte(read("plugins/BlueMap/maps/"+name+".conf")), "world"); got != "survival" {
			t.Fatalf("%s points at %q", name, got)
		}
	}

	// A map written for the old layout is repaired instead of doubled.
	write("plugins/BlueMap/maps/survival_nether.conf", "world: \"survival_nether\"\ndimension: \"minecraft:the_nether\"\nname: \"n\"\n")
	a.ensureWorldMaps(testID)
	if got := mapConfigValue([]byte(read("plugins/BlueMap/maps/survival_nether.conf")), "world"); got != "survival" || read("plugins/BlueMap/maps/survival_nether_2.conf") != "" {
		t.Fatalf("old-layout map not repaired: %q", got)
	}

	// Players that BlueMap puts in none of its maps are reported; a player in another dimension is not.
	write(mapWebRoot+"/index.html", "<html></html>")
	write(mapWebRoot+"/settings.json", `{"maps":["survival","survival_nether"]}`)
	write(mapWebRoot+"/maps/survival/live/players.json", `{"players":[{"name":"Alex","foreign":true}]}`)
	write(mapWebRoot+"/maps/survival_nether/live/players.json", `{"players":[{"name":"Alex","foreign":true}]}`)
	if st, err := a.mapStatus(testID); err != nil || !st.Ready || !st.PlayersLost {
		t.Fatalf("lost players not reported: %+v %v", st, err)
	}
	write(mapWebRoot+"/maps/survival_nether/live/players.json", `{"players":[{"name":"Alex","foreign":false}]}`)
	if st, _ := a.mapStatus(testID); st.PlayersLost {
		t.Fatal("a player in the Nether is not lost")
	}
	write(mapWebRoot+"/maps/survival_nether/live/players.json", `{"players":[]}`)
	write(mapWebRoot+"/maps/survival/live/players.json", `{"players":[]}`)
	if st, _ := a.mapStatus(testID); st.PlayersLost {
		t.Fatal("an empty server has no lost players")
	}
}

func TestMapOpensWherePlayersAreAndCatchesUp(t *testing.T) {
	a, running := worldAgent(t, "paper", "1.21.4")
	installTestBlueMap(t, a, "paper")
	write := func(rel, body string) {
		p := filepath.Join(a.dataDir(testID), rel)
		_ = os.MkdirAll(filepath.Dir(p), 0o755)
		_ = os.WriteFile(p, []byte(body), 0o644)
	}
	write("plugins/BlueMap/maps/world.conf", "world: \"world\"\ndimension: \"minecraft:overworld\"\n")
	write("plugins/BlueMap/maps/world_nether.conf", "world: \"world_nether\"\ndimension: \"minecraft:the_nether\"\n")
	write("plugins/BlueMap/maps/old.conf", "world: \"old\"\ndimension: \"minecraft:overworld\"\n")
	write(mapWebRoot+"/index.html", "<html><head></head></html>")
	write(mapWebRoot+"/settings.json", `{"maps":["world","world_nether","old"]}`)
	write(mapWebRoot+"/maps/world/settings.json", `{"startPos":[0,0],"hires":{"tileSize":[32,32],"translate":[2,2]}}`)
	write(mapWebRoot+"/maps/world_nether/settings.json", `{}`)
	write(mapWebRoot+"/maps/old/settings.json", `{}`)
	write(mapWebRoot+"/maps/world/live/players.json", `{"players":[{"name":"Steve","foreign":false,"position":{"x":637.5,"y":69,"z":-421.5}}]}`)

	// Nothing drawn yet: the map opens where someone is playing, not at an empty 0,0.
	st, err := a.mapStatus(testID)
	if err != nil || st.Drawn != 0 || st.View == nil || st.View.X != 637 || st.View.Z != -421 {
		t.Fatalf("an undrawn map must open at the player: %+v %v", st, err)
	}

	// Once pieces exist, an online player still decides where the map opens.
	write(mapWebRoot+"/maps/world/tiles/0/x1/z2.prbm.gz", "tile")
	write(mapWebRoot+"/maps/world/tiles/0/x-1/2/z3/4.prbm.gz", "tile")
	if st, _ := a.mapStatus(testID); st.Drawn != 2 || st.View.X != 637 || st.View.Z != -421 || st.View.Distance != 500 {
		t.Fatalf("a drawn map with a player online must open at the player: %+v", st.View)
	}

	var sent []string
	a.consoleSend = func(_ string, command string) (string, error) {
		sent = append(sent, command)
		return "", nil
	}
	post := func() (int, map[string]any) {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest("POST", "/v1/servers/"+testID+"/map/refresh", nil)
		req.Header.Set("Authorization", "Bearer test-agent-token")
		a.Handler().ServeHTTP(rec, req)
		out := map[string]any{}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}
	// A stopped server has nothing to save or draw.
	if code, _ := post(); code != http.StatusConflict || len(sent) != 0 {
		t.Fatalf("a stopped server must refuse: %d %v", code, sent)
	}
	*running = true
	code, out := post()
	sort.Strings(sent)
	if code != 200 || out["started"] != true || strings.Join(sent, "|") != "bluemap update world|bluemap update world_nether|save-all flush" {
		t.Fatalf("the world must be saved and only its own maps redrawn: %d %v %v", code, out, sent)
	}
	// Asking again straight away does not save the world a second time.
	sent = nil
	if code, out := post(); code != 200 || out["started"] != false || len(sent) != 0 {
		t.Fatalf("a second update must wait: %d %v %v", code, out, sent)
	}
}

// BlueMap's Spigot build names the main world by its inner folder. The panel once took that for
// another world and added a second map of the same world, on which players never showed.
func TestMapUnderstandsSpigotBuildWorlds(t *testing.T) {
	a, _ := worldAgent(t, "paper", "26.4.1")
	data := a.dataDir(testID)
	write := func(rel, body string) {
		t.Helper()
		p := filepath.Join(data, rel)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	read := func(rel string) string {
		raw, _ := os.ReadFile(filepath.Join(data, rel))
		return string(raw)
	}
	maps := "plugins/BlueMap/maps/"
	write("plugins/bluemap-5.31-spigot.jar", "jar")
	write("server.properties", "level-name=world\n")
	write("world/dimensions/minecraft/overworld/region/r.0.0.mca", "x")
	// What the Spigot build writes on its first start, plus the extra map the panel used to add.
	own := "world: \"world/dimensions/minecraft/overworld\"\ndimension: \"minecraft:overworld\"\nname: \"overworld (overworld)\"\nsorting: 0\n"
	write(maps+"overworld.conf", own)
	write(maps+"world.conf", "world: \"world\"\ndimension: \"minecraft:the_nether\"\nname: \"world (the_nether)\"\n")
	write(maps+"world_the_end.conf", "world: \"world\"\ndimension: \"minecraft:the_end\"\nname: \"world (the_end)\"\n")
	write(maps+"world_2.conf", "world: \"world\"\ndimension: \"minecraft:overworld\"\nname: \"world\"\nsorting: 0\n")
	write(mapWebRoot+"/index.html", "<html></html>")
	write(mapWebRoot+"/settings.json", `{"maps":["overworld","world_2","world","world_the_end"]}`)
	write(mapWebRoot+"/maps/world_2/tiles/0/x0/z0.prbm.gz", "x")
	write(mapWebRoot+"/maps/world_2/live/players.json", `{"players":[{"name":"Alex","foreign":true,"position":{"x":5,"z":5}}]}`)
	write(mapWebRoot+"/maps/overworld/live/players.json", `{"players":[{"name":"Alex","foreign":false,"position":{"x":70,"z":-40}}]}`)

	// Even before anything is tidied, the map with the player on it is the one that opens.
	st, err := a.mapStatus(testID)
	if err != nil || st.View == nil || st.View.Map != "overworld" || st.View.X != 70 || st.PlayersLost || !st.WrongBuild {
		t.Fatalf("expected the live map of the world, got %+v %v", st.View, err)
	}

	a.ensureWorldMaps(testID)
	if read(maps+"world_2.conf") != "" || a.realDir(testID, mapWebRoot+"/maps/world_2") {
		t.Fatal("the doubled map of the same world must go")
	}
	if read(maps+"overworld.conf") != own || read(maps+"world_3.conf") != "" || read(maps+"world_nether.conf") != "" {
		t.Fatal("BlueMap's own maps must stay as they are, with nothing new beside them")
	}

	// A world chosen later is written the way this build expects it.
	write("server.properties", "level-name=survival\n")
	a.ensureWorldMaps(testID)
	if got := mapConfigValue([]byte(read(maps+"survival.conf")), "world"); got != "survival/dimensions/minecraft/overworld" {
		t.Fatalf("new world written as %q", got)
	}
	if got := mapConfigValue([]byte(read(maps+"survival_nether.conf")), "world"); got != "survival" {
		t.Fatalf("new Nether written as %q", got)
	}
	ids := a.worldMapIDs(testID, "survival")
	if len(ids) != 3 {
		t.Fatalf("expected the three maps of survival, got %v", ids)
	}

	// With the Paper build in its place, the same maps are rewritten to that build's form.
	if err := os.Remove(filepath.Join(data, "plugins/bluemap-5.31-spigot.jar")); err != nil {
		t.Fatal(err)
	}
	write("plugins/bluemap-5.31-paper.jar", "jar")
	a.ensureWorldMaps(testID)
	for _, name := range []string{"overworld", "survival"} {
		want := map[string]string{"overworld": "world", "survival": "survival"}[name]
		if got := mapConfigValue([]byte(read(maps+name+".conf")), "world"); got != want {
			t.Fatalf("%s points at %q after the Paper build was installed", name, got)
		}
	}
	if st, _ := a.mapStatus(testID); st.WrongBuild {
		t.Fatal("the Paper build is the right one for a Paper server")
	}
	if read(maps+"survival_2.conf") != "" {
		t.Fatal("no second map may appear after the rewrite")
	}
}
