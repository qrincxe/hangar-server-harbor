package agent

import (
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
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
)

type mapStatus struct {
	Supported bool `json:"supported"`
	Installed bool `json:"installed"`
	Accepted  bool `json:"accepted"`
	Ready     bool `json:"ready"`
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
