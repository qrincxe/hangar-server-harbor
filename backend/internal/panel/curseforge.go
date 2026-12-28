package panel

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
)

const curseforgeAPI = "https://api.curseforge.com/v1"

type curseforgeProject struct {
	ID           int       `json:"id"`
	GameID       int       `json:"gameId"`
	ClassID      int       `json:"classId"`
	Name         string    `json:"name"`
	Slug         string    `json:"slug"`
	Summary      string    `json:"summary"`
	Downloads    int64     `json:"downloadCount"`
	Modified     time.Time `json:"dateModified"`
	Available    bool      `json:"isAvailable"`
	Distribution *bool     `json:"allowModDistribution"`
	Authors      []struct {
		Name string `json:"name"`
	} `json:"authors"`
	Logo struct {
		URL string `json:"url"`
	} `json:"logo"`
}

type curseforgeFile struct {
	ID          int       `json:"id"`
	ModID       int       `json:"modId"`
	Name        string    `json:"displayName"`
	FileName    string    `json:"fileName"`
	Size        int64     `json:"fileLength"`
	Date        time.Time `json:"fileDate"`
	Available   bool      `json:"isAvailable"`
	DownloadURL string    `json:"downloadUrl"`
	Games       []string  `json:"gameVersions"`
	Hashes      []struct {
		Value string `json:"value"`
		Algo  int    `json:"algo"`
	} `json:"hashes"`
	Dependencies []struct {
		ModID    int `json:"modId"`
		Relation int `json:"relationType"`
	} `json:"dependencies"`
}

// Use a dedicated client: the private header must never follow an API redirect.
func (a *App) curseforgeJSON(ctx context.Context, path string, out any) error {
	if a.cfg.CurseForgeKey == "" {
		return errf(http.StatusServiceUnavailable, "CurseForge needs CURSEFORGE_API_KEY in the private .env file on your VPS. Apply the panel update after saving it.")
	}
	req, err := http.NewRequestWithContext(ctx, "GET", curseforgeAPI+path, nil)
	if err != nil {
		return errf(http.StatusBadGateway, "Couldn't contact CurseForge")
	}
	req.Header.Set("x-api-key", a.cfg.CurseForgeKey)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", userAgent)
	client := *marketClient
	client.CheckRedirect = func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }
	res, err := client.Do(req)
	if err != nil {
		return errf(http.StatusBadGateway, "CurseForge isn't responding right now")
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case 200:
		if json.NewDecoder(io.LimitReader(res.Body, 16<<20)).Decode(out) != nil {
			return errf(http.StatusBadGateway, "CurseForge returned an unreadable response")
		}
		return nil
	case 401, 403:
		return errf(http.StatusBadGateway, "CurseForge rejected the VPS API key. Check that it is active and approved for API access.")
	case 404:
		return errf(http.StatusNotFound, "That CurseForge project or file no longer exists")
	case 429:
		return errf(http.StatusBadGateway, "CurseForge is busy. Try again later.")
	}
	return errf(http.StatusBadGateway, "CurseForge returned an error. Try again later.")
}

func curseforgeID(id string) bool {
	n, err := strconv.ParseInt(id, 10, 32)
	return err == nil && n > 0 && strconv.FormatInt(n, 10) == id
}

func curseforgePage(p *curseforgeProject) string {
	return "https://www.curseforge.com/minecraft/bukkit-plugins/" + url.PathEscape(p.Slug)
}

func (a *App) curseforgeProject(ctx context.Context, id string) (*curseforgeProject, error) {
	if !curseforgeID(id) {
		return nil, errf(http.StatusBadRequest, "Invalid CurseForge project ID")
	}
	var res struct {
		Data curseforgeProject `json:"data"`
	}
	if err := a.curseforgeJSON(ctx, "/mods/"+id, &res); err != nil {
		return nil, err
	}
	if res.Data.GameID != 432 || res.Data.ClassID != 5 || !res.Data.Available || strconv.Itoa(res.Data.ID) != id {
		return nil, errf(http.StatusBadRequest, "This isn't an available Minecraft Bukkit plugin")
	}
	return &res.Data, nil
}

func (a *App) curseforgeSearch(ctx context.Context, s *serverRow, q string, offset int) ([]MarketProject, error) {
	if kindFor(s.Software) != "plugin" {
		return nil, errf(http.StatusBadRequest, "CurseForge here lists Bukkit plugins, not mods")
	}
	if offset > 9976 {
		return []MarketProject{}, nil
	}
	query := url.Values{"gameId": {"432"}, "classId": {"5"}, "gameVersion": {s.Version}, "searchFilter": {q}, "pageSize": {"24"}, "index": {strconv.Itoa(offset)}, "sortField": {"2"}, "sortOrder": {"desc"}}
	var res struct {
		Data []curseforgeProject `json:"data"`
	}
	if err := a.curseforgeJSON(ctx, "/mods/search?"+query.Encode(), &res); err != nil {
		return nil, err
	}
	out := []MarketProject{}
	for _, p := range res.Data {
		if p.GameID != 432 || p.ClassID != 5 || !p.Available {
			continue
		}
		authors := []string{}
		for _, author := range p.Authors {
			authors = append(authors, author.Name)
		}
		id := strconv.Itoa(p.ID)
		out = append(out, MarketProject{Source: "curseforge", ID: id, Title: p.Name, Description: p.Summary, Author: strings.Join(authors, ", "), IconURL: strPtr(p.Logo.URL), Downloads: p.Downloads, UpdatedAt: p.Modified, URL: curseforgePage(&p)})
	}
	return out, nil
}

func curseforgeVersion(f curseforgeFile, p *curseforgeProject, s *serverRow) *MarketVersion {
	loaders := []string{}
	for _, tag := range f.Games {
		l := strings.ToLower(tag)
		if contains([]string{"paper", "purpur", "spigot", "bukkit", "folia"}, l) {
			loaders = append(loaders, l)
		}
	}
	// Class 5 is Bukkit plugins; many older files list only Minecraft versions.
	if len(loaders) == 0 {
		loaders = []string{"bukkit"}
	}
	v := &MarketVersion{ID: strconv.Itoa(f.ID), Name: f.Name, GameVersions: f.Games, Loaders: loaders, PublishedAt: f.Date, FileName: f.FileName, Size: f.Size, projectID: strconv.Itoa(p.ID), Compatible: contains(f.Games, s.Version) && overlaps(loaders, loadersFor(s.Software))}
	if f.Available && (p.Distribution == nil || *p.Distribution) && f.DownloadURL != "" {
		u, err := url.Parse(f.DownloadURL)
		if err == nil && u.Scheme == "https" && u.User == nil && u.Port() == "" && (u.Hostname() == "edge.forgecdn.net" || u.Hostname() == "mediafilez.forgecdn.net") && u.RawQuery == "" {
			v.downloadURL = f.DownloadURL
		}
	}
	if v.downloadURL == "" {
		v.ExternalURL = strPtr(curseforgePage(p) + "/files/" + v.ID)
	}
	for _, h := range f.Hashes {
		if h.Algo == 1 {
			v.sha1 = h.Value
		}
	}
	for _, d := range f.Dependencies {
		if d.Relation == 3 && d.ModID > 0 {
			v.requires = append(v.requires, dependency{projectID: strconv.Itoa(d.ModID)})
		}
	}
	return v
}

func (a *App) curseforgeVersions(ctx context.Context, s *serverRow, id string, compatible bool) ([]*MarketVersion, error) {
	if kindFor(s.Software) != "plugin" {
		return nil, errf(http.StatusBadRequest, "CurseForge here lists Bukkit plugins, not mods")
	}
	p, err := a.curseforgeProject(ctx, id)
	if err != nil {
		return nil, err
	}
	query := url.Values{"pageSize": {"50"}, "index": {"0"}}
	if compatible {
		query.Set("gameVersion", s.Version)
	}
	out := []*MarketVersion{}
	// Bounded pagination finds matching files even when a release has several builds.
	for index := 0; index < 200; index += 50 {
		query.Set("index", strconv.Itoa(index))
		var res struct {
			Data []curseforgeFile `json:"data"`
		}
		if err := a.curseforgeJSON(ctx, "/mods/"+id+"/files?"+query.Encode(), &res); err != nil {
			return nil, err
		}
		for _, f := range res.Data {
			if f.ModID != p.ID || !f.Available || !strings.HasSuffix(strings.ToLower(f.FileName), ".jar") {
				continue
			}
			v := curseforgeVersion(f, p, s)
			if !compatible || (v.Compatible && v.ExternalURL == nil) {
				out = append(out, v)
			}
		}
		if len(res.Data) < 50 {
			break
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].PublishedAt.After(out[j].PublishedAt) })
	preferOwnBuild(out, s.Software)
	return out, nil
}

func (a *App) curseforgeFile(ctx context.Context, s *serverRow, projectID, fileID string) (*MarketVersion, error) {
	if kindFor(s.Software) != "plugin" || !curseforgeID(fileID) {
		return nil, errf(http.StatusBadRequest, "Invalid CurseForge plugin file")
	}
	p, err := a.curseforgeProject(ctx, projectID)
	if err != nil {
		return nil, err
	}
	var res struct {
		Data curseforgeFile `json:"data"`
	}
	if err := a.curseforgeJSON(ctx, "/mods/"+projectID+"/files/"+fileID, &res); err != nil {
		return nil, err
	}
	if res.Data.ModID != p.ID || strconv.Itoa(res.Data.ID) != fileID || !res.Data.Available || !strings.HasSuffix(strings.ToLower(res.Data.FileName), ".jar") {
		return nil, errf(http.StatusBadRequest, "That file isn't an available JAR for this plugin")
	}
	return curseforgeVersion(res.Data, p, s), nil
}
