package panel

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Plugin and mod discovery. Modrinth is used without any token. Hangar uses HANGAR_API_TOKEN
// (server-side only) when set and falls back to anonymous access to its public endpoints.

const userAgent = "MinePanel/" + Version + " (self-hosted Minecraft panel)"
const modrinthAPI = "https://api.modrinth.com/v2"
const hangarAPI = "https://hangar.papermc.io/api/v1"

var marketClient = &http.Client{Timeout: 20 * time.Second}

type hangarAuth struct {
	mu      sync.Mutex
	jwt     string
	expires time.Time
	warned  bool
}

func (a *App) hangarJWT(ctx context.Context) string {
	if a.cfg.HangarToken == "" {
		return ""
	}
	h := &a.hangar
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.jwt != "" && time.Now().Before(h.expires) {
		return h.jwt
	}
	req, _ := http.NewRequestWithContext(ctx, "POST", hangarAPI+"/authenticate?apiKey="+url.QueryEscape(a.cfg.HangarToken), nil)
	req.Header.Set("User-Agent", userAgent)
	res, err := marketClient.Do(req)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	var out struct {
		Token     string `json:"token"`
		ExpiresIn int64  `json:"expiresIn"`
	}
	if res.StatusCode != http.StatusOK || json.NewDecoder(res.Body).Decode(&out) != nil || out.Token == "" {
		if !h.warned {
			log.Printf("panel: Hangar rejected HANGAR_API_TOKEN (status %d); continuing with public access", res.StatusCode)
			h.warned = true
		}
		// Don't hammer the endpoint with a bad key.
		h.jwt, h.expires = "", time.Now()
		return ""
	}
	life := time.Duration(out.ExpiresIn) * time.Millisecond
	if life <= 0 || life > 6*time.Hour {
		life = 10 * time.Minute
	}
	h.jwt, h.expires = out.Token, time.Now().Add(life-30*time.Second)
	return h.jwt
}

func (a *App) fetchJSON(ctx context.Context, rawURL string, out any) error {
	req, err := http.NewRequestWithContext(ctx, "GET", rawURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "application/json")
	if strings.HasPrefix(rawURL, hangarAPI) {
		if jwt := a.hangarJWT(ctx); jwt != "" {
			req.Header.Set("Authorization", "HangarAuth "+jwt)
		}
	}
	res, err := marketClient.Do(req)
	if err != nil {
		return errf(http.StatusBadGateway, "The plugin directory is not responding right now")
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotFound {
		return errf(http.StatusNotFound, "That project or version no longer exists")
	}
	if res.StatusCode != http.StatusOK {
		return errf(http.StatusBadGateway, fmt.Sprintf("The plugin directory answered with an error (%d)", res.StatusCode))
	}
	return json.NewDecoder(io.LimitReader(res.Body, 16<<20)).Decode(out)
}

func loadersFor(software string) []string {
	switch software {
	case "paper":
		return []string{"paper", "spigot", "bukkit"}
	case "purpur":
		return []string{"purpur", "paper", "spigot", "bukkit"}
	case "spigot":
		return []string{"spigot", "bukkit"}
	case "quilt":
		return []string{"quilt", "fabric"}
	case "fabric", "forge", "neoforge":
		return []string{software}
	}
	return nil
}

func kindFor(software string) string {
	switch software {
	case "paper", "purpur", "spigot":
		return "plugin"
	case "fabric", "forge", "neoforge", "quilt":
		return "mod"
	}
	return ""
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func overlaps(a, b []string) bool {
	for _, x := range a {
		if contains(b, x) {
			return true
		}
	}
	return false
}

type MarketProject struct {
	Source      string    `json:"source"`
	ID          string    `json:"id"`
	Title       string    `json:"title"`
	Description string    `json:"description"`
	Author      string    `json:"author"`
	IconURL     *string   `json:"iconUrl"`
	Downloads   int64     `json:"downloads"`
	UpdatedAt   time.Time `json:"updatedAt"`
	URL         string    `json:"url"`
}

type MarketVersion struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	GameVersions []string  `json:"gameVersions"`
	Loaders      []string  `json:"loaders"`
	PublishedAt  time.Time `json:"publishedAt"`
	FileName     string    `json:"fileName"`
	Size         int64     `json:"size"`
	Compatible   bool      `json:"compatible"`
	ExternalURL  *string   `json:"externalUrl"`

	downloadURL          string
	sha512, sha256, sha1 string
	projectID            string
	requires             []dependency
}

type dependency struct {
	projectID, versionID string
}

func strPtr(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// ---- Modrinth ----

type modrinthVersion struct {
	ID           string    `json:"id"`
	ProjectID    string    `json:"project_id"`
	Number       string    `json:"version_number"`
	GameVersions []string  `json:"game_versions"`
	Loaders      []string  `json:"loaders"`
	Published    time.Time `json:"date_published"`
	Files        []struct {
		URL      string            `json:"url"`
		Filename string            `json:"filename"`
		Primary  bool              `json:"primary"`
		Size     int64             `json:"size"`
		Hashes   map[string]string `json:"hashes"`
	} `json:"files"`
	Dependencies []struct {
		VersionID string `json:"version_id"`
		ProjectID string `json:"project_id"`
		Type      string `json:"dependency_type"`
	} `json:"dependencies"`
}

func (v *modrinthVersion) convert(s *serverRow) *MarketVersion {
	out := &MarketVersion{
		ID: v.ID, Name: v.Number, GameVersions: v.GameVersions, Loaders: v.Loaders, PublishedAt: v.Published,
		projectID:  v.ProjectID,
		Compatible: contains(v.GameVersions, s.Version) && overlaps(v.Loaders, loadersFor(s.Software)),
	}
	if len(v.Files) == 0 {
		return nil
	}
	file := v.Files[0]
	for _, f := range v.Files {
		if f.Primary {
			file = f
		}
	}
	out.FileName, out.Size, out.downloadURL, out.sha512 = file.Filename, file.Size, file.URL, file.Hashes["sha512"]
	for _, d := range v.Dependencies {
		if d.Type == "required" && (d.ProjectID != "" || d.VersionID != "") {
			out.requires = append(out.requires, dependency{d.ProjectID, d.VersionID})
		}
	}
	return out
}

func (a *App) modrinthSearch(ctx context.Context, s *serverRow, kind, q string, offset int) ([]MarketProject, error) {
	var cats []string
	for _, l := range loadersFor(s.Software) {
		cats = append(cats, "categories:"+l)
	}
	facets, _ := json.Marshal([][]string{{"project_type:" + kind}, cats, {"versions:" + s.Version}})
	var res struct {
		Hits []struct {
			ProjectID   string    `json:"project_id"`
			Slug        string    `json:"slug"`
			Title       string    `json:"title"`
			Description string    `json:"description"`
			Author      string    `json:"author"`
			IconURL     string    `json:"icon_url"`
			Downloads   int64     `json:"downloads"`
			Modified    time.Time `json:"date_modified"`
		} `json:"hits"`
	}
	u := modrinthAPI + "/search?limit=24&offset=" + strconv.Itoa(offset) + "&index=relevance&query=" + url.QueryEscape(q) + "&facets=" + url.QueryEscape(string(facets))
	if err := a.fetchJSON(ctx, u, &res); err != nil {
		return nil, err
	}
	out := []MarketProject{}
	for _, h := range res.Hits {
		out = append(out, MarketProject{
			Source: "modrinth", ID: h.ProjectID, Title: h.Title, Description: h.Description, Author: h.Author,
			IconURL: strPtr(h.IconURL), Downloads: h.Downloads, UpdatedAt: h.Modified, URL: "https://modrinth.com/project/" + h.Slug,
		})
	}
	return out, nil
}

func (a *App) modrinthVersions(ctx context.Context, s *serverRow, projectID string, onlyCompatible bool) ([]*MarketVersion, error) {
	u := modrinthAPI + "/project/" + url.PathEscape(projectID) + "/version"
	if onlyCompatible {
		loaders, _ := json.Marshal(loadersFor(s.Software))
		games, _ := json.Marshal([]string{s.Version})
		u += "?loaders=" + url.QueryEscape(string(loaders)) + "&game_versions=" + url.QueryEscape(string(games))
	}
	var raw []modrinthVersion
	if err := a.fetchJSON(ctx, u, &raw); err != nil {
		return nil, err
	}
	out := []*MarketVersion{}
	for i := range raw {
		if v := raw[i].convert(s); v != nil {
			out = append(out, v)
		}
		if len(out) >= 60 {
			break
		}
	}
	preferOwnBuild(out, s.Software)
	return out, nil
}

// preferOwnBuild puts the file made for this server software ahead of the others of one release.
// A project can publish a release as several files (BlueMap has one for Paper and one for
// Spigot); Paper runs both, but the Spigot one misbehaves there, and "newest first" alone would
// pick whichever was uploaded last.
func preferOwnBuild(list []*MarketVersion, software string) {
	own := func(v *MarketVersion) bool { return contains(v.Loaders, software) }
	for i := range list {
		if own(list[i]) {
			continue
		}
		for j := i + 1; j < len(list); j++ {
			gap := list[i].PublishedAt.Sub(list[j].PublishedAt)
			if gap > 24*time.Hour || gap < -24*time.Hour {
				break
			}
			if own(list[j]) && list[j].Compatible == list[i].Compatible {
				moved := list[j]
				copy(list[i+1:j+1], list[i:j])
				list[i] = moved
				break
			}
		}
	}
}

func (a *App) modrinthVersion(ctx context.Context, s *serverRow, versionID string) (*MarketVersion, error) {
	var raw modrinthVersion
	if err := a.fetchJSON(ctx, modrinthAPI+"/version/"+url.PathEscape(versionID), &raw); err != nil {
		return nil, err
	}
	v := raw.convert(s)
	if v == nil {
		return nil, errf(http.StatusBadGateway, "That version has no downloadable file")
	}
	return v, nil
}

// ---- Hangar ----

func (a *App) hangarSearch(ctx context.Context, q string, offset int) ([]MarketProject, error) {
	var res struct {
		Result []struct {
			Name        string    `json:"name"`
			Description string    `json:"description"`
			AvatarURL   string    `json:"avatarUrl"`
			LastUpdated time.Time `json:"lastUpdated"`
			Namespace   struct {
				Owner string `json:"owner"`
				Slug  string `json:"slug"`
			} `json:"namespace"`
			Stats struct {
				Downloads int64 `json:"downloads"`
			} `json:"stats"`
		} `json:"result"`
	}
	u := hangarAPI + "/projects?limit=24&offset=" + strconv.Itoa(offset) + "&platform=PAPER&sort=-downloads"
	if q != "" {
		u += "&q=" + url.QueryEscape(q)
	}
	if err := a.fetchJSON(ctx, u, &res); err != nil {
		return nil, err
	}
	out := []MarketProject{}
	for _, p := range res.Result {
		out = append(out, MarketProject{
			Source: "hangar", ID: p.Namespace.Slug, Title: p.Name, Description: p.Description, Author: p.Namespace.Owner,
			IconURL: strPtr(p.AvatarURL), Downloads: p.Stats.Downloads, UpdatedAt: p.LastUpdated,
			URL: "https://hangar.papermc.io/" + url.PathEscape(p.Namespace.Owner) + "/" + url.PathEscape(p.Namespace.Slug),
		})
	}
	return out, nil
}

func (a *App) hangarVersions(ctx context.Context, s *serverRow, slug string) ([]*MarketVersion, error) {
	var res struct {
		Result []struct {
			Name      string    `json:"name"`
			CreatedAt time.Time `json:"createdAt"`
			Downloads map[string]struct {
				FileInfo *struct {
					Name   string `json:"name"`
					Size   int64  `json:"sizeBytes"`
					SHA256 string `json:"sha256Hash"`
				} `json:"fileInfo"`
				ExternalURL string `json:"externalUrl"`
				DownloadURL string `json:"downloadUrl"`
			} `json:"downloads"`
			PlatformDependencies map[string][]string `json:"platformDependencies"`
			PluginDependencies   map[string][]struct {
				Name        string `json:"name"`
				Required    bool   `json:"required"`
				ExternalURL string `json:"externalUrl"`
			} `json:"pluginDependencies"`
		} `json:"result"`
	}
	u := hangarAPI + "/projects/" + url.PathEscape(slug) + "/versions?limit=25&offset=0&platform=PAPER"
	if err := a.fetchJSON(ctx, u, &res); err != nil {
		return nil, err
	}
	out := []*MarketVersion{}
	for _, v := range res.Result {
		dl, found := v.Downloads["PAPER"]
		if !found {
			continue
		}
		games := v.PlatformDependencies["PAPER"]
		if games == nil {
			games = []string{}
		}
		mv := &MarketVersion{
			ID: v.Name, Name: v.Name, GameVersions: games, Loaders: []string{"paper"}, PublishedAt: v.CreatedAt,
			Compatible: contains(games, s.Version), projectID: slug, FileName: v.Name + ".jar",
		}
		if dl.FileInfo != nil && dl.DownloadURL != "" {
			mv.FileName, mv.Size, mv.sha256, mv.downloadURL = dl.FileInfo.Name, dl.FileInfo.Size, dl.FileInfo.SHA256, dl.DownloadURL
		} else {
			mv.ExternalURL = strPtr(dl.ExternalURL)
			if mv.ExternalURL == nil {
				continue
			}
		}
		for _, d := range v.PluginDependencies["PAPER"] {
			if d.Required && d.ExternalURL == "" && d.Name != "" {
				mv.requires = append(mv.requires, dependency{projectID: d.Name})
			}
		}
		out = append(out, mv)
	}
	return out, nil
}

// ---- HTTP handlers ----

func (a *App) marketAccess(w http.ResponseWriter, r *http.Request, u *User, kind string) (*serverRow, *nodeRow, bool) {
	s, n, found := a.access(w, r, u, addonPermission(kind))
	if !found {
		return nil, nil, false
	}
	if kind != kindFor(s.Software) {
		fail(w, http.StatusBadRequest, "This server's software doesn't support that kind of add-on")
		return nil, nil, false
	}
	return s, n, true
}

func (a *App) handleMarketSearch(w http.ResponseWriter, r *http.Request, u *User) {
	q := r.URL.Query()
	s, _, found := a.marketAccess(w, r, u, q.Get("kind"))
	if !found {
		return
	}
	offset, err := strconv.Atoi(q.Get("offset"))
	if q.Get("offset") != "" && (err != nil || offset < 0) {
		fail(w, http.StatusBadRequest, "Invalid search offset")
		return
	}
	var out []MarketProject
	switch q.Get("source") {
	case "modrinth":
		out, err = a.modrinthSearch(r.Context(), s, q.Get("kind"), q.Get("q"), offset)
	case "curseforge":
		out, err = a.curseforgeSearch(r.Context(), s, q.Get("q"), offset)
	case "hangar":
		if s.Software != "paper" && s.Software != "purpur" {
			fail(w, http.StatusBadRequest, "Hangar lists plugins for Paper servers. Use Modrinth for this server.")
			return
		}
		out, err = a.hangarSearch(r.Context(), q.Get("q"), offset)
	default:
		fail(w, http.StatusBadRequest, "Unknown source")
		return
	}
	if err != nil {
		failErr(w, err)
		return
	}
	reply(w, http.StatusOK, out)
}

func (a *App) versionsOf(ctx context.Context, s *serverRow, source, projectID string, onlyCompatible bool) ([]*MarketVersion, error) {
	switch source {
	case "curseforge":
		return a.curseforgeVersions(ctx, s, projectID, onlyCompatible)
	case "modrinth":
		return a.modrinthVersions(ctx, s, projectID, onlyCompatible)
	case "hangar":
		all, err := a.hangarVersions(ctx, s, projectID)
		if err != nil || !onlyCompatible {
			return all, err
		}
		out := []*MarketVersion{}
		for _, v := range all {
			if v.Compatible && v.ExternalURL == nil {
				out = append(out, v)
			}
		}
		return out, nil
	}
	return nil, errf(http.StatusBadRequest, "Unknown source")
}

func (a *App) handleMarketVersions(w http.ResponseWriter, r *http.Request, u *User) {
	q := r.URL.Query()
	s, _, found := a.marketAccess(w, r, u, q.Get("kind"))
	if !found {
		return
	}
	// compatible=1 asks the source itself for matching releases, so a project with a long
	// release history (BlueMap) still finds the one for this server.
	out, err := a.versionsOf(r.Context(), s, q.Get("source"), q.Get("projectId"), q.Get("compatible") == "1")
	if err != nil {
		failErr(w, err)
		return
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Compatible && !out[j].Compatible })
	reply(w, http.StatusOK, out)
}

// Look up by the saved project ID, never by a guessed plugin name or caller-supplied URL.
func (a *App) projectIcon(ctx context.Context, source, projectID string) (*string, error) {
	if projectID == "" || len(projectID) > 160 || strings.ContainsAny(projectID, "/\\?#%") || projectID == "." || projectID == ".." {
		return nil, errf(http.StatusBadRequest, "Invalid project ID")
	}
	var raw struct {
		IconURL   string `json:"icon_url"`
		AvatarURL string `json:"avatarUrl"`
	}
	var endpoint string
	switch source {
	case "curseforge":
		p, err := a.curseforgeProject(ctx, projectID)
		if err != nil {
			return nil, err
		}
		u, err := url.Parse(p.Logo.URL)
		if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil {
			return nil, nil
		}
		return strPtr(p.Logo.URL), nil
	case "modrinth":
		endpoint = modrinthAPI + "/project/" + url.PathEscape(projectID)
	case "hangar":
		endpoint = hangarAPI + "/projects/" + url.PathEscape(projectID)
	default:
		return nil, errf(http.StatusBadRequest, "Unknown plugin directory")
	}
	if err := a.fetchJSON(ctx, endpoint, &raw); err != nil {
		return nil, err
	}
	icon := raw.IconURL
	if source == "hangar" {
		icon = raw.AvatarURL
	}
	u, err := url.Parse(icon)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil {
		return nil, nil
	}
	return strPtr(icon), nil
}

func (a *App) handleMarketIcon(w http.ResponseWriter, r *http.Request, u *User) {
	q := r.URL.Query()
	if _, _, found := a.marketAccess(w, r, u, q.Get("kind")); !found {
		return
	}
	icon, err := a.projectIcon(r.Context(), q.Get("source"), q.Get("projectId"))
	if err != nil {
		failErr(w, err)
		return
	}
	reply(w, http.StatusOK, map[string]any{"iconUrl": icon})
}

type installedAddon struct {
	File        string  `json:"file"`
	Source      string  `json:"source"`
	ProjectID   *string `json:"projectId"`
	Title       *string `json:"title"`
	VersionID   *string `json:"versionId"`
	VersionName *string `json:"versionName"`
}

func (a *App) handleAddonInstall(w http.ResponseWriter, r *http.Request, u *User) {
	var in struct {
		Kind, Source, ProjectID, VersionID, Title string
		Force                                     bool
	}
	if !decode(w, r, &in) {
		return
	}
	s, n, found := a.marketAccess(w, r, u, in.Kind)
	if !found {
		return
	}
	ctx := r.Context()
	var main *MarketVersion
	var err error
	if in.Source == "modrinth" {
		main, err = a.modrinthVersion(ctx, s, in.VersionID)
	} else if in.Source == "curseforge" {
		main, err = a.curseforgeFile(ctx, s, in.ProjectID, in.VersionID)
	} else {
		var all []*MarketVersion
		all, err = a.versionsOf(ctx, s, in.Source, in.ProjectID, false)
		for _, v := range all {
			if v.ID == in.VersionID {
				main = v
			}
		}
		if err == nil && main == nil {
			err = errf(http.StatusNotFound, "That version is no longer available")
		}
	}
	if err != nil {
		failErr(w, err)
		return
	}
	if main.projectID != in.ProjectID {
		fail(w, http.StatusBadRequest, "That version doesn't belong to this project")
		return
	}
	if main.ExternalURL != nil || main.downloadURL == "" {
		fail(w, http.StatusConflict, "This file is hosted on another site, so it has to be installed by hand")
		return
	}
	// Never install something incompatible unless the user explicitly chose to.
	if !main.Compatible && !in.Force {
		fail(w, http.StatusConflict, fmt.Sprintf("This version doesn't list support for %s %s", s.Software, s.Version))
		return
	}

	var installed []installedAddon
	_ = a.agentCall(ctx, n, "GET", "/v1/servers/"+s.ID+"/addons?kind="+in.Kind, nil, &installed)
	have := map[string]bool{}
	for _, it := range installed {
		if it.ProjectID != nil && it.Source == in.Source {
			have[*it.ProjectID] = true
		}
	}

	type file struct {
		URL         string `json:"url"`
		FileName    string `json:"fileName"`
		SHA512      string `json:"sha512"`
		SHA256      string `json:"sha256"`
		SHA1        string `json:"sha1"`
		DownloadKey string `json:"downloadKey,omitempty"`
		Source      string `json:"source"`
		ProjectID   string `json:"projectId"`
		Title       string `json:"title"`
		VersionID   string `json:"versionId"`
		VersionName string `json:"versionName"`
	}
	toFile := func(v *MarketVersion, title string) file {
		f := file{URL: v.downloadURL, FileName: v.FileName, SHA512: v.sha512, SHA256: v.sha256, SHA1: v.sha1, Source: in.Source, ProjectID: v.projectID, Title: title, VersionID: v.ID, VersionName: v.Name}
		if in.Source == "curseforge" {
			f.DownloadKey = a.cfg.CurseForgeKey
		}
		return f
	}
	title := strings.TrimSpace(in.Title)
	if title == "" || len(title) > 120 {
		title = main.FileName
	}
	files := []file{toFile(main, title)}
	seen := map[string]bool{main.projectID: true}
	queue := main.requires
	var missing []string
	for len(queue) > 0 && len(files) < 12 {
		d := queue[0]
		queue = queue[1:]
		var dep *MarketVersion
		if d.versionID != "" && in.Source == "modrinth" {
			dep, _ = a.modrinthVersion(ctx, s, d.versionID)
		} else if d.projectID != "" {
			if seen[d.projectID] || have[d.projectID] {
				continue
			}
			if list, lerr := a.versionsOf(ctx, s, in.Source, d.projectID, true); lerr == nil && len(list) > 0 {
				dep = list[0]
			}
		}
		if dep == nil || dep.downloadURL == "" {
			missing = append(missing, d.projectID+d.versionID)
			continue
		}
		if seen[dep.projectID] || have[dep.projectID] {
			continue
		}
		seen[dep.projectID] = true
		files = append(files, toFile(dep, dep.FileName))
		queue = append(queue, dep.requires...)
	}
	if len(missing) > 0 && !in.Force {
		fail(w, http.StatusConflict, "A required dependency has no version for this server: "+strings.Join(missing, ", "))
		return
	}

	var res struct {
		Installed []string `json:"installed"`
	}
	callCtx, cancel := context.WithTimeout(ctx, 12*time.Minute)
	defer cancel()
	if err := a.agentCall(callCtx, n, "POST", "/v1/servers/"+s.ID+"/addons", map[string]any{"kind": in.Kind, "files": files}, &res); err != nil {
		failErr(w, err)
		return
	}
	a.audit(u.Username, in.Kind+".install", s.Name, title+" "+main.Name, clientIP(r))
	reply(w, http.StatusOK, res)
}

func (a *App) handleAddonUpdates(w http.ResponseWriter, r *http.Request, u *User) {
	kind := r.URL.Query().Get("kind")
	s, n, found := a.marketAccess(w, r, u, kind)
	if !found {
		return
	}
	var installed []installedAddon
	if err := a.agentCall(r.Context(), n, "GET", "/v1/servers/"+s.ID+"/addons?kind="+kind, nil, &installed); err != nil {
		failErr(w, err)
		return
	}
	out := []map[string]any{}
	for _, it := range installed {
		if it.ProjectID == nil || it.VersionID == nil || (it.Source != "modrinth" && it.Source != "hangar" && it.Source != "curseforge") {
			continue
		}
		list, err := a.versionsOf(r.Context(), s, it.Source, *it.ProjectID, true)
		if err != nil || len(list) == 0 || list[0].ID == *it.VersionID {
			continue
		}
		title, current := it.File, ""
		if it.Title != nil {
			title = *it.Title
		}
		if it.VersionName != nil {
			current = *it.VersionName
		}
		out = append(out, map[string]any{
			"file": it.File, "title": title, "source": it.Source, "projectId": *it.ProjectID,
			"current": current, "latest": list[0].Name, "latestVersionId": list[0].ID,
		})
	}
	reply(w, http.StatusOK, out)
}

// ---- Minecraft versions ----

type versionCache struct {
	mu      sync.Mutex
	entries map[string]versionEntry
}

type versionEntry struct {
	versions []string
	at       time.Time
}

func (a *App) mojangVersions(ctx context.Context) ([]string, error) {
	var m struct {
		Versions []struct {
			ID   string `json:"id"`
			Type string `json:"type"`
		} `json:"versions"`
	}
	if err := a.fetchJSON(ctx, "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json", &m); err != nil {
		return nil, err
	}
	var out []string
	for _, v := range m.Versions {
		if v.Type == "release" {
			out = append(out, v.ID)
		}
	}
	return out, nil
}

func reversed(in []string) []string {
	out := make([]string, len(in))
	for i, v := range in {
		out[len(in)-1-i] = v
	}
	return out
}

func stableOnly(in []string) []string {
	out := []string{}
	for _, v := range in {
		if !strings.ContainsAny(v, "-_ ") && !strings.Contains(v, "pre") && !strings.Contains(v, "rc") {
			out = append(out, v)
		}
	}
	return out
}

// softwareVersions lists versions newest first, from each project's own API where it has one.
func (a *App) softwareVersions(ctx context.Context, software string) ([]string, error) {
	switch software {
	case "paper":
		var fill struct {
			Versions map[string][]string `json:"versions"`
		}
		if a.fetchJSON(ctx, "https://fill.papermc.io/v3/projects/paper", &fill) == nil && len(fill.Versions) > 0 {
			all := []string{}
			for _, group := range fill.Versions {
				all = append(all, group...)
			}
			all = stableOnly(all)
			sort.Slice(all, func(i, j int) bool { return versionLess(all[j], all[i]) })
			if len(all) > 0 {
				return all, nil
			}
		}
		var v2 struct {
			Versions []string `json:"versions"`
		}
		if a.fetchJSON(ctx, "https://api.papermc.io/v2/projects/paper", &v2) == nil && len(v2.Versions) > 0 {
			return stableOnly(reversed(v2.Versions)), nil
		}
	case "purpur":
		var p struct {
			Versions []string `json:"versions"`
		}
		if a.fetchJSON(ctx, "https://api.purpurmc.org/v2/purpur", &p) == nil && len(p.Versions) > 0 {
			return stableOnly(reversed(p.Versions)), nil
		}
	case "fabric", "quilt":
		var f []struct {
			Version string `json:"version"`
			Stable  bool   `json:"stable"`
		}
		if a.fetchJSON(ctx, "https://meta.fabricmc.net/v2/versions/game", &f) == nil && len(f) > 0 {
			out := []string{}
			for _, v := range f {
				if v.Stable {
					out = append(out, v.Version)
				}
			}
			if len(out) > 0 {
				return out, nil
			}
		}
	}
	return a.mojangVersions(ctx)
}

func versionLess(x, y string) bool {
	xs, ys := strings.Split(x, "."), strings.Split(y, ".")
	for i := 0; i < len(xs) || i < len(ys); i++ {
		var xi, yi int
		if i < len(xs) {
			_, _ = fmt.Sscanf(xs[i], "%d", &xi)
		}
		if i < len(ys) {
			_, _ = fmt.Sscanf(ys[i], "%d", &yi)
		}
		if xi != yi {
			return xi < yi
		}
	}
	return false
}

func (a *App) handleVersions(w http.ResponseWriter, r *http.Request, _ *User) {
	software := r.URL.Query().Get("software")
	if !softwareSet[software] {
		fail(w, http.StatusBadRequest, "Unknown server software")
		return
	}
	c := &a.versions
	c.mu.Lock()
	entry, cached := c.entries[software]
	c.mu.Unlock()
	if !cached || time.Since(entry.at) > time.Hour {
		list, err := a.softwareVersions(r.Context(), software)
		if err != nil || len(list) == 0 {
			if !cached {
				fail(w, http.StatusBadGateway, "Couldn't fetch the list of Minecraft versions. Check the VPS's internet connection.")
				return
			}
		} else {
			entry = versionEntry{versions: list, at: time.Now()}
			c.mu.Lock()
			if c.entries == nil {
				c.entries = map[string]versionEntry{}
			}
			c.entries[software] = entry
			c.mu.Unlock()
		}
	}
	type item struct {
		ID   string `json:"id"`
		Java string `json:"java"`
	}
	items := []item{}
	for _, v := range entry.versions {
		items = append(items, item{v, javaFor(v)})
	}
	reply(w, http.StatusOK, map[string]any{"software": software, "recommended": entry.versions[0], "versions": items})
}
