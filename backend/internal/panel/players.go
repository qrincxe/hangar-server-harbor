package panel

import (
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"
)

// PlayerEvent is one line of a player's history: something the game logged, or something a
// panel user did to that player (By names them).
type PlayerEvent struct {
	At   time.Time `json:"at"`
	Kind string    `json:"kind"`
	Text string    `json:"text"`
	By   string    `json:"by"`
}

// playerEventKind groups the panel's own player actions for the history timeline.
func playerEventKind(action string) string {
	switch {
	case strings.HasPrefix(action, "player.item-"), action == "player.clear":
		return "inventory"
	case strings.HasPrefix(action, "player.tp-"):
		return "teleport"
	case action == "player.gamemode":
		return "gamemode"
	case action == "player.kick", action == "player.ban", action == "player.pardon", action == "player.op", action == "player.deop",
		action == "player.whitelist-add", action == "player.whitelist-remove", action == "player.action":
		return "moderation"
	}
	return "admin"
}

// handlePlayerHistory joins what the server logged about a player with what panel users did.
func (a *App) handlePlayerHistory(w http.ResponseWriter, r *http.Request, u *User) {
	s, n, found := a.access(w, r, u, "players")
	if !found {
		return
	}
	var fromNode struct {
		Name   string        `json:"name"`
		Events []PlayerEvent `json:"events"`
	}
	path := "/v1/servers/" + s.ID + "/roster/history?uuid=" + url.QueryEscape(r.URL.Query().Get("uuid"))
	if err := a.agentCall(r.Context(), n, http.MethodGet, path, nil, &fromNode); err != nil {
		failErr(w, err)
		return
	}
	events := fromNode.Events
	if events == nil {
		events = []PlayerEvent{}
	}
	rows, err := a.db.QueryContext(r.Context(), `SELECT at, username, action FROM audit
		WHERE target = $1 AND detail = $2 AND action LIKE 'player.%' ORDER BY id DESC LIMIT 300`, s.Name, fromNode.Name)
	if err != nil {
		failErr(w, err)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var e PlayerEvent
		var action string
		if err := rows.Scan(&e.At, &e.By, &action); err != nil {
			failErr(w, err)
			return
		}
		e.Kind, e.Text = playerEventKind(action), action
		events = append(events, e)
	}
	if err := rows.Err(); err != nil {
		failErr(w, err)
		return
	}
	sort.SliceStable(events, func(i, j int) bool { return events[i].At.After(events[j].At) })
	reply(w, http.StatusOK, events)
}
