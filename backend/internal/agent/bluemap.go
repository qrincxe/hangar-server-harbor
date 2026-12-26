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
)

type mapStatus struct {
	Supported bool `json:"supported"`
	Installed bool `json:"installed"`
	Accepted  bool `json:"accepted"`
	Ready     bool `json:"ready"`
	// Drawn counts the detailed map pieces BlueMap has drawn for the world in use, and View is
	// where the viewer should open so that it shows them. BlueMap only draws terrain that has
	// been generated, and on its own it opens at 0,0 from high up, which for a new world is
	// often nothing but black.
	Drawn int      `json:"drawn"`
	View  *mapView `json:"view,omitempty"`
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
	chosen := ""
	for _, m := range root.Maps {
		if !mapName.MatchString(m) {
			continue
		}
		if chosen == "" || m == active {
			chosen = m
		}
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

	tiles, err := a.resolve(id, mapWebRoot+"/maps/"+chosen+"/tiles/0")
	if err != nil {
		return 0, nil
	}
	count, complete := 0, true
	var bestX, bestZ, bestDist, minX, maxX, minZ, maxZ float64
	columns, _ := os.ReadDir(tiles)
scan:
	for _, col := range columns {
		tx, err := strconv.Atoi(strings.TrimPrefix(col.Name(), "x"))
		if err != nil || !col.IsDir() || !strings.HasPrefix(col.Name(), "x") {
			continue
		}
		files, _ := os.ReadDir(filepath.Join(tiles, col.Name()))
		for _, f := range files {
			name, _, _ := strings.Cut(f.Name(), ".")
			tz, err := strconv.Atoi(strings.TrimPrefix(name, "z"))
			if err != nil || f.IsDir() || !strings.HasPrefix(name, "z") {
				continue
			}
			if count >= mapTileLimit {
				complete = false
				break scan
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
		}
	}
	if count == 0 {
		return 0, nil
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
	return count, &mapView{Map: chosen, X: int(bestX), Z: int(bestZ), Distance: int(min(distance, 1500))}
}

func (a *Agent) mapStatus(id string) (*mapStatus, error) {
	spec, err := a.loadSpec(id)
	if err != nil {
		return nil, err
	}
	st := &mapStatus{}
	jarDir, config := mapLayout(spec.Software)
	if jarDir == "" {
		return st, nil
	}
	st.Supported = true
	items, _ := os.ReadDir(filepath.Join(a.dataDir(id), jarDir))
	for _, it := range items {
		lower := strings.ToLower(it.Name())
		if !it.IsDir() && strings.HasSuffix(lower, ".jar") && strings.Contains(lower, "bluemap") {
			st.Installed = true
		}
	}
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
