package agent

import (
	"encoding/json"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// BlueMap draws the map inside the Minecraft server and writes it to this folder. The agent
// serves those files itself, so no extra port is ever opened on the machine.
const mapWebRoot = "bluemap/web"

// mapLayout says where BlueMap lives for a server's software ("" when it cannot run there).
func mapLayout(software string) (jarDir, config string) {
	switch software {
	case "paper", "purpur", "spigot":
		return "plugins", "plugins/BlueMap/core.conf"
	case "fabric", "forge", "neoforge", "quilt":
		return "mods", "config/bluemap/core.conf"
	}
	return "", ""
}

var (
	acceptLine = regexp.MustCompile(`(?m)^(\s*accept-download\s*[:=]\s*)\S+`)
	acceptedOn = regexp.MustCompile(`(?m)^\s*accept-download\s*[:=]\s*true\b`)
	mapTile    = regexp.MustCompile(`^maps/[^/]+/tiles/`)
	mapName    = regexp.MustCompile(`^[A-Za-z0-9_-][A-Za-z0-9_.-]*$`)
	// A drawn piece, once its digit folders are joined: x<column>z<row>.
	mapTileName = regexp.MustCompile(`^x(-?\d{1,9})z(-?\d{1,9})$`)
)

type mapStatus struct {
	Supported   bool   `json:"supported"`
	Installed   bool   `json:"installed"`
	Accepted    bool   `json:"accepted"`
	Ready       bool   `json:"ready"`
	ActiveWorld string `json:"activeWorld"`
	// Drawn counts the detailed map pieces BlueMap has drawn for the world in use, and View is
	// where the viewer should open so that it shows them. BlueMap only draws terrain that has
	// been generated, and on its own it opens at 0,0 from high up, which for a new world is
	// often nothing but black.
	Drawn int      `json:"drawn"`
	View  *mapView `json:"view,omitempty"`
	// PlayersLost is set when players are online but BlueMap places them in none of its maps, so
	// the viewer lists them without drawing them. That is what a BlueMap release built for another
	// Minecraft version does: it no longer recognises the worlds the server has loaded.
	PlayersLost bool `json:"playersLost"`
	// WrongBuild is set when a Paper server runs BlueMap's Spigot file. It loads, but names worlds
	// differently and BlueMap itself warns against it.
	WrongBuild bool `json:"wrongBuild"`
}

type mapView struct {
	Map      string `json:"map"`
	X        int    `json:"x"`
	Z        int    `json:"z"`
	Distance int    `json:"distance"`
}

// mapTileLimit bounds how many drawn pieces are looked at, so a huge map stays cheap to check.
const mapTileLimit = 20000

// mapFocus finds the drawn terrain of the world in use: how much there is, and where to look.
func (a *Agent) mapFocus(id string) (int, *mapView) {
	readJSON := func(rel string, into any) bool {
		p, err := a.resolve(id, mapWebRoot+"/"+rel)
		if err != nil {
			return false
		}
		raw, err := os.ReadFile(p)
		return err == nil && json.Unmarshal(raw, into) == nil
	}
	var root struct {
		Maps []string `json:"maps"`
	}
	if !readJSON("settings.json", &root) {
		return 0, nil
	}
	active, _ := a.activeWorld(id)
	listed := map[string]bool{}
	for _, m := range root.Maps {
		listed[m] = mapName.MatchString(m)
	}
	// What a map's settings say decides which world it shows: a map can be named after one
	// world and draw another. Only a map without settings is matched by its name.
	chosen, described := "", map[string]bool{}
	_, configs := a.mapConfigs(id)
	for _, c := range configs {
		described[c.id] = true
		if !listed[c.id] || mapWorldOf(c.world) != active || c.dimension != "minecraft:overworld" {
			continue
		}
		// Two maps can show the same world. The one BlueMap places players on is the live one.
		_, _, playing := a.mapPlayerAt(id, c.id)
		if chosen == "" || playing {
			chosen = c.id
		}
		if playing {
			break
		}
	}
	if chosen == "" && listed[active] && !described[active] {
		chosen = active
	}
	if chosen == "" {
		return 0, nil
	}
	var settings struct {
		StartPos []float64 `json:"startPos"`
		Hires    struct {
			TileSize  []float64 `json:"tileSize"`
			Translate []float64 `json:"translate"`
		} `json:"hires"`
	}
	_ = readJSON("maps/"+chosen+"/settings.json", &settings)
	at := func(list []float64, i int, fallback float64) float64 {
		if i < len(list) {
			return list[i]
		}
		return fallback
	}
	sizeX, sizeZ := at(settings.Hires.TileSize, 0, 32), at(settings.Hires.TileSize, 1, 32)
	if sizeX <= 0 || sizeZ <= 0 {
		sizeX, sizeZ = 32, 32
	}
	offX, offZ := at(settings.Hires.Translate, 0, 0), at(settings.Hires.Translate, 1, 0)
	startX, startZ := at(settings.StartPos, 0, 0), at(settings.StartPos, 1, 0)
	emptyView := &mapView{Map: chosen, X: int(startX), Z: int(startZ), Distance: 250}
	// A world's spawn can be hundreds of blocks from 0,0. While nothing is drawn yet, open where
	// someone is playing: that is where the first pieces of the map appear.
	if x, z, ok := a.mapPlayerAt(id, chosen); ok {
		emptyView.X, emptyView.Z = x, z
	}

	tiles, err := a.resolve(id, mapWebRoot+"/maps/"+chosen+"/tiles/0")
	if err != nil {
		return 0, emptyView
	}
	count, complete := 0, true
	var bestX, bestZ, bestDist, minX, maxX, minZ, maxZ float64
	// BlueMap spreads a piece's coordinates over folders, one digit each: piece 16,-3 is the
	// file x1/6/z-3.prbm.gz. Joining the folders back together gives "x16z-3".
	_ = filepath.WalkDir(tiles, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		rel, rerr := filepath.Rel(tiles, p)
		if rerr != nil || !d.Type().IsRegular() {
			return nil
		}
		dir, file := filepath.Split(rel)
		name, _, _ := strings.Cut(file, ".")
		m := mapTileName.FindStringSubmatch(strings.ReplaceAll(filepath.ToSlash(dir), "/", "") + name)
		if m == nil {
			return nil
		}
		tx, _ := strconv.Atoi(m[1])
		tz, _ := strconv.Atoi(m[2])
		if count >= mapTileLimit {
			complete = false
			return filepath.SkipAll
		}
		x := (float64(tx)+0.5)*sizeX + offX
		z := (float64(tz)+0.5)*sizeZ + offZ
		dist := (x-startX)*(x-startX) + (z-startZ)*(z-startZ)
		if count == 0 {
			bestX, bestZ, bestDist, minX, maxX, minZ, maxZ = x, z, dist, x, x, z, z
		}
		if dist < bestDist {
			bestX, bestZ, bestDist = x, z, dist
		}
		minX, maxX, minZ, maxZ = min(minX, x), max(maxX, x), min(minZ, z), max(maxZ, z)
		count++
		return nil
	})
	if count == 0 {
		return 0, emptyView
	}
	// Close enough to see a small drawn patch, far enough to take in a larger one.
	// A small map is shown whole; a large one opens at its drawn piece nearest the start point.
	distance := 1500.0
	if complete {
		distance = max(250, 1.5*(max(maxX-minX, maxZ-minZ)+sizeX))
	}
	if distance < 1500 {
		bestX, bestZ = (minX+maxX)/2, (minZ+maxZ)/2
	}
	view := &mapView{Map: chosen, X: int(bestX), Z: int(bestZ), Distance: int(min(distance, 1500))}
	// With someone playing in this world, open on them: that is the part being drawn right now.
	if x, z, ok := a.mapPlayerAt(id, chosen); ok {
		view.X, view.Z, view.Distance = x, z, min(view.Distance, 500)
	}
	return count, view
}

// Read the simple top-level string fields BlueMap writes in its map configs.
// Unknown/custom HOCON expressions are deliberately not guessed.
func mapConfigValue(raw []byte, key string) string {
	line := regexp.MustCompile(`(?m)^` + regexp.QuoteMeta(key) + `\s*[:=]\s*("(?:[^"\\]|\\.)*"|[^\s#]+)`)
	m := line.FindSubmatch(raw)
	if len(m) != 2 {
		return ""
	}
	value := string(m[1])
	if strings.HasPrefix(value, `"`) {
		value, _ = strconv.Unquote(value)
	}
	return value
}

// mapDimensions are the three maps BlueMap keeps per world. Plugin servers store the Nether and
// the End in folders beside the world; mod servers keep them inside it.
var mapDimensions = []struct{ dimension, suffix, label string }{
	{"minecraft:overworld", "", ""},
	{"minecraft:the_nether", "_nether", " (Nether)"},
	{"minecraft:the_end", "_the_end", " (The End)"},
}

var (
	mapWorldLine = regexp.MustCompile(`(?m)^world\s*[:=].*$`)
	mapTitleLine = regexp.MustCompile(`(?m)^name\s*[:=].*$`)
)

// mapInnerWorld matches a world given as the folder of one dimension inside it. BlueMap's Spigot
// build writes the main world that way on Minecraft 26.1 and later ("world/dimensions/minecraft/
// overworld"); every other build names the world folder itself.
var mapInnerWorld = regexp.MustCompile(`^(.+)/dimensions/([^/]+)/([^/]+)$`)

// mapWorldOf gives the world folder a map's "world" setting belongs to.
func mapWorldOf(world string) string {
	world = strings.TrimSuffix(filepath.ToSlash(world), "/")
	if m := mapInnerWorld.FindStringSubmatch(world); m != nil {
		return m[1]
	}
	return world
}

// mapConfig is one of BlueMap's map settings files: the map's id is the file name.
type mapConfig struct {
	id, world, dimension string
	raw                  []byte
}

// mapConfigs reads BlueMap's map settings of a server, and says which folder holds them.
func (a *Agent) mapConfigs(id string) (string, []mapConfig) {
	spec, err := a.loadSpec(id)
	if err != nil {
		return "", nil
	}
	_, config := mapLayout(spec.Software)
	if config == "" {
		return "", nil
	}
	dirRel := filepath.ToSlash(filepath.Join(filepath.Dir(config), "maps"))
	dir, err := a.resolve(id, dirRel)
	if err != nil {
		return dirRel, nil
	}
	entries, _ := os.ReadDir(dir)
	found := []mapConfig{}
	for _, e := range entries {
		mapID := strings.TrimSuffix(e.Name(), ".conf")
		if e.IsDir() || mapID == e.Name() || !mapName.MatchString(mapID) {
			continue
		}
		p, err := a.resolve(id, dirRel+"/"+e.Name())
		if err != nil {
			continue
		}
		c := mapConfig{id: mapID}
		if info, err := os.Lstat(p); err == nil && info.Mode().IsRegular() && info.Size() <= 1<<20 {
			if raw, err := os.ReadFile(p); err == nil {
				c.raw, c.world, c.dimension = raw, mapConfigValue(raw, "world"), mapConfigValue(raw, "dimension")
			}
		}
		found = append(found, c)
	}
	return dirRel, found
}

// worldMapIDs lists the BlueMap maps that draw one world, all its dimensions included.
func (a *Agent) worldMapIDs(id, name string) []string {
	folders := map[string]bool{name: true}
	// Only plugin servers keep the Nether and the End in folders beside the world.
	if spec, err := a.loadSpec(id); err == nil && spec.Software != "" {
		if jarDir, _ := mapLayout(spec.Software); jarDir != "mods" {
			for _, suffix := range dimensionSuffixes {
				folders[name+suffix] = true
			}
		}
	}
	_, found := a.mapConfigs(id)
	ids, described := []string{}, map[string]bool{}
	for _, c := range found {
		described[c.id] = true
		if folders[mapWorldOf(c.world)] {
			ids = append(ids, c.id)
		}
	}
	// Without a settings file, BlueMap's own naming applies: the map is called like the folder.
	for folder := range folders {
		if !described[folder] && mapName.MatchString(folder) {
			ids = append(ids, folder)
		}
	}
	return ids
}

// removeWorldMaps drops what BlueMap drew for a world, and with forget also its map settings,
// so a deleted world does not stay in the map list. Other worlds' maps are never touched.
func (a *Agent) removeWorldMaps(id, name string, forget bool) {
	dirRel, _ := a.mapConfigs(id)
	for _, mapID := range a.worldMapIDs(id, name) {
		if p, err := a.resolve(id, mapWebRoot+"/maps/"+mapID); err == nil {
			_ = os.RemoveAll(p)
		}
		if !forget || dirRel == "" {
			continue
		}
		if p, err := a.resolve(id, dirRel+"/"+mapID+".conf"); err == nil {
			_ = os.Remove(p)
		}
	}
}

var (
	playersOff = regexp.MustCompile(`(?m)^[ \t]*#[ \t]*write-players-interval[ \t]*[:=].*$`)
	playersSet = regexp.MustCompile(`(?m)^[ \t]*write-players-interval[ \t]*[:=]`)
)

// ensureMapPlayers makes BlueMap save where players are, every few seconds. The panel shows the
// map from BlueMap's saved files instead of opening BlueMap's own port, and BlueMap leaves
// players out of those files unless told to. A value the owner set themselves is kept.
func (a *Agent) ensureMapPlayers(id, config string) {
	dir := filepath.Dir(config)
	p, err := a.resolve(id, dir+"/plugin.conf")
	if err != nil {
		return
	}
	const line = "write-players-interval: 3"
	raw, err := os.ReadFile(p)
	switch {
	case os.IsNotExist(err):
		// Only once BlueMap's settings folder exists; BlueMap fills in every other setting.
		if core, cerr := a.resolve(id, config); cerr != nil {
			return
		} else if _, serr := os.Stat(core); serr != nil {
			return
		}
		raw = []byte("# Written by MinePanel. BlueMap fills in every other setting with its defaults.\n" + line + "\n")
	case err != nil || len(raw) > 1<<20 || playersSet.Match(raw):
		return
	case playersOff.Match(raw):
		first := true
		raw = playersOff.ReplaceAllFunc(raw, func(old []byte) []byte {
			if !first {
				return old
			}
			first = false
			return []byte(line)
		})
	default:
		raw = append(append(raw, '\n'), []byte(line+"\n")...)
	}
	if info, err := os.Lstat(p); err == nil && !info.Mode().IsRegular() {
		return
	}
	if os.WriteFile(p, raw, 0o644) == nil {
		own(p)
	}
}

// mapPlayer is where BlueMap last saw one player, and whether that was outside this map's world.
type mapPlayer struct {
	Foreign  bool `json:"foreign"`
	Position struct {
		X float64 `json:"x"`
		Z float64 `json:"z"`
	} `json:"position"`
}

// mapPlayers reads the players BlueMap saved for one map. BlueMap rewrites that file every few
// seconds while the server runs, so an old one is from an earlier run and counts as nobody.
func (a *Agent) mapPlayers(id, mapID string) []mapPlayer {
	if !mapName.MatchString(mapID) {
		return nil
	}
	p, err := a.resolve(id, mapWebRoot+"/maps/"+mapID+"/live/players.json")
	if err != nil {
		return nil
	}
	info, err := os.Stat(p)
	if err != nil || !info.Mode().IsRegular() || info.Size() > 1<<20 || time.Since(info.ModTime()) > time.Minute {
		return nil
	}
	var saved struct {
		Players []mapPlayer `json:"players"`
	}
	if raw, err := os.ReadFile(p); err != nil || json.Unmarshal(raw, &saved) != nil {
		return nil
	}
	return saved.Players
}

// mapPlayerAt gives the position of someone playing in a map's world right now.
func (a *Agent) mapPlayerAt(id, mapID string) (x, z int, ok bool) {
	for _, pl := range a.mapPlayers(id, mapID) {
		if !pl.Foreign {
			return int(pl.Position.X), int(pl.Position.Z), true
		}
	}
	return 0, 0, false
}

// mapPlayersLost reports players who are online but belong to none of BlueMap's maps.
func (a *Agent) mapPlayersLost(id string, maps []string) bool {
	online, placed := false, false
	for _, m := range maps {
		for _, pl := range a.mapPlayers(id, m) {
			online = true
			placed = placed || !pl.Foreign
		}
	}
	return online && !placed
}

// mapRefreshEvery is the shortest time between two map updates of one server.
const mapRefreshEvery = 45 * time.Second

// handleMapRefresh makes the map catch up with the world now. BlueMap draws from the world's
// saved files, and a running server saves only every few minutes, so a new world would stay
// black for a long time even with someone playing on it. This saves the world and tells BlueMap
// to draw what changed. Only these two fixed commands are sent, for the world in use.
func (a *Agent) handleMapRefresh(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	st, err := a.mapStatus(id)
	if err != nil {
		failErr(w, err)
		return
	}
	if !st.Installed || st.View == nil {
		failErr(w, conflict("The map isn't set up for this world yet"))
		return
	}
	if running, err := a.serverRunning(id); err != nil || !running {
		failErr(w, conflict("Start the server first: the map is only drawn while it runs"))
		return
	}
	a.mu.Lock()
	last := a.mapRefreshed[id]
	fresh := time.Since(last) < mapRefreshEvery
	if !fresh {
		a.mapRefreshed[id] = time.Now()
	}
	a.mu.Unlock()
	if fresh {
		reply(w, http.StatusOK, map[string]bool{"started": false})
		return
	}
	send := a.rcon
	if a.consoleSend != nil {
		send = a.consoleSend
	}
	fail := func() {
		a.mu.Lock()
		a.mapRefreshed[id] = last
		a.mu.Unlock()
		failErr(w, conflict("The server didn't take the command yet. Wait until it has finished starting, then try again"))
	}
	if _, err := send(id, "save-all flush"); err != nil {
		fail()
		return
	}
	active, _ := a.activeWorld(id)
	sent := false
	for _, mapID := range a.worldMapIDs(id, active) {
		// Only maps BlueMap has loaded: it keeps a folder for each of them.
		if !mapName.MatchString(mapID) || !a.realDir(id, mapWebRoot+"/maps/"+mapID) {
			continue
		}
		if _, err := send(id, "bluemap update "+mapID); err == nil {
			sent = true
		}
	}
	if !sent {
		fail()
		return
	}
	reply(w, http.StatusOK, map[string]bool{"started": true})
}

// ensureWorldMaps gives the world in use its own BlueMap maps. BlueMap writes its map settings
// once, for the worlds that exist on its first start, and never adds one for a world chosen
// later: it would keep drawing the old world forever. Existing maps are left untouched.
func (a *Agent) ensureWorldMaps(id string) {
	spec, err := a.loadSpec(id)
	if err != nil {
		return
	}
	jarDir, config := mapLayout(spec.Software)
	if config == "" {
		return
	}
	a.ensureMapPlayers(id, config)
	dirRel, found := a.mapConfigs(id)
	taken := map[string]bool{}
	for _, f := range found {
		taken[strings.ToLower(f.id)] = true
	}
	// With no map settings at all, BlueMap writes them itself for the worlds it finds.
	if len(found) == 0 {
		return
	}
	active, _ := a.activeWorld(id)
	if !worldName.MatchString(active) {
		return
	}
	found = a.tidyWorldMaps(id, jarDir, dirRel, active, found)
	// Plugin servers kept the Nether and the End in folders beside the world until Minecraft 26.1;
	// since then every dimension lives inside the world's own folder, as on mod servers.
	beside := jarDir == "plugins" && !a.realDir(id, filepath.Join(active, "dimensions"))
	if beside && !a.realDir(id, active+dimensionSuffixes[0]) {
		// A world that has not been generated yet follows what BlueMap wrote for the others.
		for _, f := range found {
			for _, g := range found {
				if f.dimension == "minecraft:overworld" && g.dimension != f.dimension && mapWorldOf(g.world) == mapWorldOf(f.world) && f.world != "" {
					beside = false
				}
			}
		}
	}
	for _, d := range mapDimensions {
		folder := active
		if beside {
			folder = active + d.suffix
		}
		var template []byte
		have, inner := false, ""
		for _, f := range found {
			if f.dimension != d.dimension {
				continue
			}
			// A map still pointing at a folder beside the world, which this layout does not have,
			// is one BlueMap refuses to load: point it at the world itself.
			if !beside && d.suffix != "" && f.world == active+d.suffix && !a.realDir(id, f.world) && mapWorldLine.Match(f.raw) {
				if p, err := a.resolve(id, dirRel+"/"+f.id+".conf"); err == nil {
					fixed := mapWorldLine.ReplaceAllLiteral(f.raw, []byte("world: "+strconv.Quote(active)))
					if os.WriteFile(p, fixed, 0o644) == nil {
						own(p)
						have = true
						continue
					}
				}
			}
			if mapWorldOf(f.world) == folder {
				have = true
			}
			if template == nil {
				template = f.raw
				// Follow the way this BlueMap build names worlds, or it would not place players.
				if m := mapInnerWorld.FindStringSubmatch(filepath.ToSlash(f.world)); m != nil && !beside {
					inner = "/dimensions/" + m[2] + "/" + m[3]
				}
			}
		}
		// A dimension the owner removed from BlueMap stays removed; the main world always gets a map.
		if have || (template == nil && d.suffix != "") {
			continue
		}
		world, title := "world: "+strconv.Quote(folder+inner), "name: "+strconv.Quote(active+d.label)
		var raw []byte
		if template != nil && mapWorldLine.Match(template) {
			raw = mapWorldLine.ReplaceAllLiteral(template, []byte(world))
			if mapTitleLine.Match(raw) {
				raw = mapTitleLine.ReplaceAllLiteral(raw, []byte(title))
			} else {
				raw = append(raw, []byte("\n"+title+"\n")...)
			}
		} else {
			raw = []byte("# Written by MinePanel. BlueMap fills in every other setting with its defaults.\n" +
				world + "\ndimension: " + strconv.Quote(d.dimension) + "\n" + title + "\n")
		}
		mapID := active + d.suffix
		for n := 2; taken[strings.ToLower(mapID)] && n < 50; n++ {
			mapID = active + d.suffix + "_" + strconv.Itoa(n)
		}
		if taken[strings.ToLower(mapID)] {
			continue
		}
		p, err := a.resolve(id, dirRel+"/"+mapID+".conf")
		if err != nil {
			continue
		}
		f, err := os.OpenFile(p, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
		if err != nil {
			continue
		}
		_, werr := f.Write(raw)
		if cerr := f.Close(); werr != nil || cerr != nil {
			_ = os.Remove(p)
			continue
		}
		own(p)
		taken[strings.ToLower(mapID)] = true
	}
}

// tidyWorldMaps keeps BlueMap's map settings in step with the BlueMap build that is installed.
// The Spigot build names the main world by its inner folder and every other build by the world
// folder; a map written the other way still draws, but never shows players. It also drops a map
// the panel itself added for the world in use when another map already shows the same thing:
// that happened when the inner-folder form was not recognised as this world.
func (a *Agent) tidyWorldMaps(id, jarDir, dirRel, active string, found []mapConfig) []mapConfig {
	write := func(c mapConfig, raw []byte) bool {
		p, err := a.resolve(id, dirRel+"/"+c.id+".conf")
		if err != nil || os.WriteFile(p, raw, 0o644) != nil {
			return false
		}
		own(p)
		return true
	}
	if jarDir == "plugins" && !a.mapSpigotBuild(id, jarDir) {
		for i, c := range found {
			m := mapInnerWorld.FindStringSubmatch(filepath.ToSlash(c.world))
			if m == nil || m[2]+":"+m[3] != c.dimension || !mapWorldLine.Match(c.raw) {
				continue
			}
			raw := mapWorldLine.ReplaceAllLiteral(c.raw, []byte("world: "+strconv.Quote(m[1])))
			if write(c, raw) {
				found[i].raw, found[i].world = raw, m[1]
			}
		}
	}
	bare := func(raw []byte) string {
		return string(mapTitleLine.ReplaceAllLiteral(mapWorldLine.ReplaceAllLiteral(raw, nil), nil))
	}
	kept := found[:0:0]
	for _, c := range found {
		label, known := "", false
		for _, d := range mapDimensions {
			if d.dimension == c.dimension {
				label, known = d.label, true
			}
		}
		twin := false
		if known && c.world == active && mapConfigValue(c.raw, "name") == active+label {
			for _, o := range found {
				if o.id != c.id && o.dimension == c.dimension && mapWorldOf(o.world) == active &&
					mapConfigValue(o.raw, "name") != active+label && bare(o.raw) == bare(c.raw) {
					twin = true
				}
			}
		}
		if !twin {
			kept = append(kept, c)
			continue
		}
		if p, err := a.resolve(id, dirRel+"/"+c.id+".conf"); err == nil && os.Remove(p) == nil {
			if drawn, err := a.resolve(id, mapWebRoot+"/maps/"+c.id); err == nil {
				_ = os.RemoveAll(drawn)
			}
			continue
		}
		kept = append(kept, c)
	}
	return kept
}

// mapSpigotBuild tells whether the installed BlueMap file is its Spigot build.
func (a *Agent) mapSpigotBuild(id, jarDir string) bool {
	items, _ := os.ReadDir(filepath.Join(a.dataDir(id), jarDir))
	for _, it := range items {
		lower := strings.ToLower(it.Name())
		if !it.IsDir() && strings.HasSuffix(lower, ".jar") && strings.Contains(lower, "bluemap") && strings.Contains(lower, "spigot") {
			return true
		}
	}
	return false
}

func (a *Agent) mapInstalled(id, jarDir string) bool {
	items, _ := os.ReadDir(filepath.Join(a.dataDir(id), jarDir))
	for _, it := range items {
		lower := strings.ToLower(it.Name())
		if !it.IsDir() && strings.HasSuffix(lower, ".jar") && strings.Contains(lower, "bluemap") {
			return true
		}
	}
	return false
}

func (a *Agent) mapStatus(id string) (*mapStatus, error) {
	spec, err := a.loadSpec(id)
	if err != nil {
		return nil, err
	}
	st := &mapStatus{}
	st.ActiveWorld, _ = a.activeWorld(id)
	jarDir, config := mapLayout(spec.Software)
	if jarDir == "" {
		return st, nil
	}
	st.Supported = true
	st.Installed = a.mapInstalled(id, jarDir)
	// Removing the plugin keeps its settings and rendered maps on disk. Those
	// saved files must not make the panel report an installed, live map.
	if !st.Installed {
		return st, nil
	}
	st.WrongBuild = (spec.Software == "paper" || spec.Software == "purpur") && a.mapSpigotBuild(id, jarDir)
	if p, err := a.resolve(id, config); err == nil {
		if raw, err := os.ReadFile(p); err == nil {
			st.Accepted = acceptedOn.Match(raw)
		}
	}
	if p, err := a.resolve(id, mapWebRoot+"/settings.json"); err == nil {
		if info, err := os.Stat(p); err == nil && info.Mode().IsRegular() {
			index, ierr := a.resolve(id, mapWebRoot+"/index.html")
			if ierr == nil {
				_, ierr = os.Stat(index)
			}
			st.Ready = ierr == nil
		}
	}
	if st.Ready {
		st.Drawn, st.View = a.mapFocus(id)
		// Old maps may remain on disk after a switch. Their webapp is not proof
		// that the active world's map has been registered yet.
		st.Ready = st.View != nil
	}
	if st.Ready {
		var root struct {
			Maps []string `json:"maps"`
		}
		if p, err := a.resolve(id, mapWebRoot+"/settings.json"); err == nil {
			if raw, err := os.ReadFile(p); err == nil && json.Unmarshal(raw, &root) == nil {
				st.PlayersLost = a.mapPlayersLost(id, root.Maps)
			}
		}
	}
	return st, nil
}

func (a *Agent) handleMapStatus(w http.ResponseWriter, r *http.Request) {
	st, err := a.mapStatus(r.PathValue("id"))
	if err != nil {
		failErr(w, err)
		return
	}
	reply(w, http.StatusOK, st)
}

// handleMapAccept records the owner's consent for BlueMap to fetch Minecraft's textures from
// Mojang, which BlueMap requires before it draws anything.
func (a *Agent) handleMapAccept(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	spec, err := a.loadSpec(id)
	if err != nil {
		failErr(w, err)
		return
	}
	_, config := mapLayout(spec.Software)
	if config == "" {
		failErr(w, bad("BlueMap needs a server that supports plugins or mods"))
		return
	}
	p, err := a.resolve(id, config)
	if err != nil {
		failErr(w, err)
		return
	}
	raw, err := os.ReadFile(p)
	switch {
	case os.IsNotExist(err):
		raw = []byte("# Written by MinePanel. BlueMap fills in every other setting with its defaults.\naccept-download: true\n")
	case err != nil:
		failErr(w, err)
		return
	case acceptLine.Match(raw):
		raw = acceptLine.ReplaceAll(raw, []byte("${1}true"))
	default:
		raw = append(append(raw, '\n'), []byte("accept-download: true\n")...)
	}
	root := a.dataDir(id)
	for dir := filepath.Dir(p); len(dir) > len(root); dir = filepath.Dir(dir) {
		defer own(dir)
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		failErr(w, err)
		return
	}
	if err := os.WriteFile(p, raw, 0o644); err != nil {
		failErr(w, err)
		return
	}
	own(p)
	a.handleMapStatus(w, r)
}

// handleMapFile serves BlueMap's drawn map, read-only. BlueMap stores most files gzipped and
// expects missing tiles to answer "no content" rather than an error.
func (a *Agent) handleMapFile(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	spec, err := a.loadSpec(id)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	jarDir, _ := mapLayout(spec.Software)
	if jarDir == "" || !a.mapInstalled(id, jarDir) {
		http.NotFound(w, r)
		return
	}
	rel := strings.TrimPrefix(path.Clean("/"+r.PathValue("path")), "/")
	if rel == "" || strings.HasSuffix(r.PathValue("path"), "/") {
		rel = path.Join(rel, "index.html")
	}
	for _, part := range strings.Split(rel, "/") {
		if strings.HasPrefix(part, ".") || strings.HasSuffix(strings.ToLower(part), ".php") {
			http.NotFound(w, r)
			return
		}
	}
	full, err := a.resolve(id, mapWebRoot+"/"+rel)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	contentType := mime.TypeByExtension(path.Ext(rel))
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	for _, candidate := range []struct{ path, encoding string }{{full, ""}, {full + ".gz", "gzip"}} {
		info, err := os.Stat(candidate.path)
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		f, err := os.Open(candidate.path)
		if err != nil {
			continue
		}
		defer f.Close()
		w.Header().Set("Content-Type", contentType)
		if candidate.encoding != "" {
			w.Header().Set("Content-Encoding", candidate.encoding)
		}
		http.ServeContent(w, r, "", info.ModTime(), f)
		return
	}
	if mapTile.MatchString(rel) {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	http.NotFound(w, r)
}
