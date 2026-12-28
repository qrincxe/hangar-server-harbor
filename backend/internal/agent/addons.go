package agent

import (
	"crypto/sha1"
	"crypto/sha256"
	"crypto/sha512"
	"encoding/hex"
	"encoding/json"
	"errors"
	"hash"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

// Only these hosts may be downloaded from, which rules out SSRF through a crafted install.
var downloadHosts = map[string]bool{"cdn.modrinth.com": true, "hangar.papermc.io": true, "hangarcdn.papermc.io": true, "edge.forgecdn.net": true, "mediafilez.forgecdn.net": true}

var downloadClient = &http.Client{
	Timeout: 10 * time.Minute,
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) > 5 || req.URL.Scheme != "https" || req.URL.User != nil || req.URL.Port() != "" || !downloadHosts[req.URL.Hostname()] {
			return errors.New("redirect to a host that is not allowed")
		}
		if len(via) > 0 && via[0].Header.Get("x-api-key") != "" {
			if !curseforgeDownloadHost(req.URL.Hostname()) {
				return errors.New("CurseForge redirect left its CDN")
			}
			req.Header.Set("x-api-key", via[0].Header.Get("x-api-key"))
		} else {
			req.Header.Del("x-api-key")
		}
		return nil
	},
}

type addonMeta struct {
	Source      string    `json:"source"`
	ProjectID   string    `json:"projectId"`
	Title       string    `json:"title"`
	VersionID   string    `json:"versionId"`
	VersionName string    `json:"versionName"`
	InstalledAt time.Time `json:"installedAt"`
}

type addonFile struct {
	URL         string `json:"url"`
	FileName    string `json:"fileName"`
	SHA512      string `json:"sha512"`
	SHA256      string `json:"sha256"`
	SHA1        string `json:"sha1"`
	DownloadKey string `json:"downloadKey,omitempty"`
	addonMeta
}

func addonDir(kind string) (string, error) {
	switch kind {
	case "plugin":
		return "plugins", nil
	case "mod":
		return "mods", nil
	}
	return "", bad("unknown add-on kind")
}

var jarName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9 ._+()\[\]-]{0,150}\.jar$`)

func (a *Agent) loadAddonMeta(id string) map[string]addonMeta {
	out := map[string]addonMeta{}
	if raw, err := os.ReadFile(a.metaPath(id, "addons")); err == nil {
		_ = json.Unmarshal(raw, &out)
	}
	return out
}

func (a *Agent) saveAddonMeta(id string, m map[string]addonMeta) {
	raw, _ := json.MarshalIndent(m, "", "  ")
	_ = os.WriteFile(a.metaPath(id, "addons"), raw, 0o600)
}

func (a *Agent) handleAddonsList(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	kind := r.URL.Query().Get("kind")
	sub, err := addonDir(kind)
	if err != nil {
		failErr(w, err)
		return
	}
	meta := a.loadAddonMeta(id)
	out := []map[string]any{}
	items, _ := os.ReadDir(filepath.Join(a.dataDir(id), sub))
	for _, it := range items {
		if it.IsDir() || !strings.HasSuffix(strings.ToLower(it.Name()), ".jar") {
			continue
		}
		info, err := it.Info()
		if err != nil {
			continue
		}
		row := map[string]any{
			"file": it.Name(), "size": info.Size(), "modifiedAt": info.ModTime(), "source": "manual",
			"projectId": nil, "title": nil, "versionId": nil, "versionName": nil, "installedAt": nil,
		}
		if m, found := meta[kind+"/"+it.Name()]; found {
			row["source"], row["projectId"], row["title"] = m.Source, m.ProjectID, m.Title
			row["versionId"], row["versionName"], row["installedAt"] = m.VersionID, m.VersionName, m.InstalledAt
		}
		out = append(out, row)
	}
	sort.Slice(out, func(i, j int) bool { return out[i]["file"].(string) < out[j]["file"].(string) })
	reply(w, http.StatusOK, out)
}

func (a *Agent) handleAddonsInstall(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Kind  string      `json:"kind"`
		Files []addonFile `json:"files"`
	}
	if err := decode(r, &body); err != nil {
		failErr(w, err)
		return
	}
	sub, err := addonDir(body.Kind)
	if err != nil {
		failErr(w, err)
		return
	}
	if len(body.Files) == 0 || len(body.Files) > 20 {
		failErr(w, bad("nothing to install"))
		return
	}
	dir := filepath.Join(a.dataDir(id), sub)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		failErr(w, err)
		return
	}
	own(dir)
	meta := a.loadAddonMeta(id)
	installed := []string{}
	for _, f := range body.Files {
		if err := a.downloadAddon(dir, f); err != nil {
			failErr(w, err)
			return
		}
		// An update replaces the previous file of the same project.
		for key, m := range meta {
			old := strings.TrimPrefix(key, body.Kind+"/")
			if strings.HasPrefix(key, body.Kind+"/") && m.ProjectID == f.ProjectID && m.Source == f.Source && old != f.FileName {
				_ = os.Remove(filepath.Join(dir, filepath.Base(old)))
				delete(meta, key)
			}
		}
		f.InstalledAt = time.Now()
		meta[body.Kind+"/"+f.FileName] = f.addonMeta
		installed = append(installed, f.FileName)
	}
	a.saveAddonMeta(id, meta)
	reply(w, http.StatusOK, map[string]any{"installed": installed})
}

func (a *Agent) downloadAddon(dir string, f addonFile) error {
	u, err := url.Parse(f.URL)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" || !downloadHosts[u.Hostname()] {
		return bad("downloads are only allowed from Modrinth, Hangar and CurseForge")
	}
	if !jarName.MatchString(f.FileName) {
		return bad("unexpected file name: " + f.FileName)
	}
	req, _ := http.NewRequest("GET", u.String(), nil)
	if f.Source == "curseforge" {
		if !curseforgeDownloadHost(u.Hostname()) || u.RawQuery != "" || f.DownloadKey == "" {
			return bad("CurseForge download needs an approved CDN URL and the panel API key")
		}
		req.Header.Set("x-api-key", f.DownloadKey)
	}
	res, err := downloadClient.Do(req)
	if err != nil {
		return bad("download failed; check the node connection and plugin source")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return bad("download failed with status " + res.Status)
	}
	tmp, err := os.CreateTemp(dir, ".download-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	var h hash.Hash
	want := ""
	switch {
	case f.SHA512 != "":
		h, want = sha512.New(), f.SHA512
	case f.SHA256 != "":
		h, want = sha256.New(), f.SHA256
	case f.SHA1 != "":
		h, want = sha1.New(), f.SHA1
	}
	var dst io.Writer = tmp
	if h != nil {
		dst = io.MultiWriter(tmp, h)
	}
	const limit = 256 << 20
	n, err := io.Copy(dst, io.LimitReader(res.Body, limit+1))
	if err != nil {
		tmp.Close()
		return bad("download was interrupted")
	}
	if n > limit {
		tmp.Close()
		return bad("the file is larger than the 256 MB limit")
	}
	magic := make([]byte, 4)
	_, _ = tmp.ReadAt(magic, 0)
	tmp.Close()
	if string(magic) != "PK\x03\x04" {
		return bad("the downloaded file is not a valid jar")
	}
	if h != nil && !strings.EqualFold(hex.EncodeToString(h.Sum(nil)), want) {
		return bad("the downloaded file did not match its published checksum, so it was not installed")
	}
	final := filepath.Join(dir, f.FileName)
	if err := os.Rename(tmp.Name(), final); err != nil {
		return err
	}
	_ = os.Chmod(final, 0o644)
	own(final)
	return nil
}

func (a *Agent) handleAddonsRemove(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	kind := r.URL.Query().Get("kind")
	file := r.URL.Query().Get("file")
	sub, err := addonDir(kind)
	if err != nil || file != filepath.Base(file) || !strings.HasSuffix(strings.ToLower(file), ".jar") {
		failErr(w, bad("invalid add-on"))
		return
	}
	if err := os.Remove(filepath.Join(a.dataDir(id), sub, file)); err != nil {
		failErr(w, err)
		return
	}
	meta := a.loadAddonMeta(id)
	delete(meta, kind+"/"+file)
	a.saveAddonMeta(id, meta)
	ok(w)
}

func curseforgeDownloadHost(host string) bool {
	return host == "edge.forgecdn.net" || host == "mediafilez.forgecdn.net"
}
