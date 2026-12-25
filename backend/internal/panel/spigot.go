package panel

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const spigotAPI = "https://api.spigotmc.org/simple/0.2/index.php"

// Spigot's public API exposes metadata, not an authenticated JAR download API.
// Keep every version external, including free plugins, without fetching author URLs.
type spigotResource struct {
	ID      json.Number `json:"id"`
	Title   string      `json:"title"`
	Tag     string      `json:"tag"`
	Icon    string      `json:"icon_link"`
	Updated json.Number `json:"last_update"`
	Author  struct {
		Username string `json:"username"`
	} `json:"author"`
	Stats struct {
		Downloads json.Number `json:"downloads"`
	} `json:"stats"`
}

func spigotResourceURL(id string) string { return "https://www.spigotmc.org/resources/" + id + "/" }
func validSpigotID(id string) bool {
	n, err := strconv.ParseInt(id, 10, 64)
	return err == nil && n > 0 && !strings.HasPrefix(id, "+")
}
func (p spigotResource) project() MarketProject {
	downloads, _ := p.Stats.Downloads.Int64()
	updated, _ := p.Updated.Int64()
	return MarketProject{Source: "spigot", ID: p.ID.String(), Title: p.Title, Description: p.Tag, Author: p.Author.Username,
		IconURL: strPtr(p.Icon), Downloads: downloads, UpdatedAt: time.Unix(updated, 0).UTC(), URL: spigotResourceURL(p.ID.String())}
}

func (a *App) spigotSearch(ctx context.Context, q string, offset int) ([]MarketProject, error) {
	params := url.Values{}
	if q != "" {
		if !validSpigotID(q) {
			return nil, errf(http.StatusBadRequest, "SpigotMC does not support name search. Enter a numeric resource ID, or leave it empty to browse.")
		}
		params.Set("action", "getResource")
		params.Set("id", q)
		var p spigotResource
		if err := a.fetchJSON(ctx, spigotAPI+"?"+params.Encode(), &p); err != nil {
			return nil, err
		}
		if !validSpigotID(p.ID.String()) {
			return nil, errf(http.StatusNotFound, "That SpigotMC resource was not found")
		}
		return []MarketProject{p.project()}, nil
	}
	params.Set("action", "listResources")
	params.Set("category", "4")
	params.Set("limit", "20")
	params.Set("page", strconv.Itoa(offset/20+1))
	params.Set("order", "last_update")
	params.Set("direction", "DESC")
	var raw []spigotResource
	if err := a.fetchJSON(ctx, spigotAPI+"?"+params.Encode(), &raw); err != nil {
		return nil, err
	}
	out := make([]MarketProject, 0, len(raw))
	for _, p := range raw {
		out = append(out, p.project())
	}
	return out, nil
}

func (a *App) spigotVersions(ctx context.Context, id string) ([]*MarketVersion, error) {
	if !validSpigotID(id) {
		return nil, errf(http.StatusBadRequest, "Invalid SpigotMC resource ID")
	}
	params := url.Values{"action": {"getResourceVersions"}, "id": {id}, "limit": {"20"}, "order": {"release_date"}, "direction": {"DESC"}}
	var raw []struct {
		ID         json.Number `json:"id"`
		ResourceID json.Number `json:"resource_id"`
		Name       string      `json:"version"`
		Released   json.Number `json:"release_date"`
	}
	if err := a.fetchJSON(ctx, spigotAPI+"?"+params.Encode(), &raw); err != nil {
		return nil, err
	}
	out := make([]*MarketVersion, 0, len(raw))
	for _, v := range raw {
		if v.ResourceID.String() != id {
			continue
		}
		released, _ := v.Released.Int64()
		out = append(out, &MarketVersion{ID: v.ID.String(), Name: v.Name, GameVersions: []string{}, Loaders: []string{},
			PublishedAt: time.Unix(released, 0).UTC(), ExternalURL: strPtr(spigotResourceURL(id)), projectID: id})
	}
	return out, nil
}
