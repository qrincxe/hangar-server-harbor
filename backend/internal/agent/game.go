package agent

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

func readProperties(path string) (map[string]string, error) {
	raw, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return map[string]string{}, nil
	}
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	for _, line := range strings.Split(string(raw), "\n") {
		line = strings.TrimRight(line, "\r")
		if strings.HasPrefix(strings.TrimSpace(line), "#") {
			continue
		}
		if k, v, found := strings.Cut(line, "="); found {
			out[strings.TrimSpace(k)] = v
		}
	}
	return out, nil
}

var propKey = regexp.MustCompile(`^[A-Za-z0-9._-]{1,64}$`)

// Settings MinePanel depends on: the in-container port and the RCON link used for the console.
var lockedProps = map[string]bool{"server-port": true, "server-ip": true, "enable-rcon": true, "rcon.port": true, "rcon.password": true, "query.port": true}

func writeProperties(path string, values map[string]string) error {
	existing, err := readProperties(path)
	if err != nil {
		return err
	}
	for k, v := range values {
		if !propKey.MatchString(k) || strings.ContainsAny(v, "\n\r\x00") || len(v) > 2048 {
			return bad("invalid value for " + k)
		}
		if lockedProps[k] {
			continue
		}
		existing[k] = v
	}
	keys := make([]string, 0, len(existing))
	for k := range existing {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var b strings.Builder
	b.WriteString("#Minecraft server properties\n")
	for _, k := range keys {
		b.WriteString(k + "=" + existing[k] + "\n")
	}
	if err := os.WriteFile(path, []byte(b.String()), 0o644); err != nil {
		return err
	}
	own(path)
	return nil
}

func (a *Agent) handlePropsGet(w http.ResponseWriter, r *http.Request) {
	props, err := readProperties(filepath.Join(a.dataDir(r.PathValue("id")), "server.properties"))
	if err != nil {
		failErr(w, err)
		return
	}
	reply(w, http.StatusOK, props)
}

func (a *Agent) handlePropsPut(w http.ResponseWriter, r *http.Request) {
	var values map[string]string
	if err := decode(r, &values); err != nil {
		failErr(w, err)
		return
	}
	path := filepath.Join(a.dataDir(r.PathValue("id")), "server.properties")
	if err := writeProperties(path, values); err != nil {
		failErr(w, err)
		return
	}
	// The world may have been changed here instead of on the Worlds page.
	a.ensureWorldMaps(r.PathValue("id"))
	props, _ := readProperties(path)
	reply(w, http.StatusOK, props)
}

type playerEntry struct {
	Name   string `json:"name"`
	UUID   string `json:"uuid"`
	Reason string `json:"reason,omitempty"`
}

func (a *Agent) readPlayers(id, file string) []playerEntry {
	out := []playerEntry{}
	raw, err := os.ReadFile(filepath.Join(a.dataDir(id), file))
	if err != nil {
		return out
	}
	_ = json.Unmarshal(raw, &out)
	if out == nil {
		out = []playerEntry{}
	}
	return out
}

func (a *Agent) handlePlayersGet(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	a.mu.Lock()
	online, maxPlayers := []string{}, 0
	if s := a.states[id]; s != nil {
		maxPlayers = s.PlayersMax
		if s.Status == "running" && s.Players != nil {
			online = s.Players
		}
	}
	a.mu.Unlock()
	banned := a.readPlayers(id, "banned-players.json")
	for i := range banned {
		if banned[i].Reason == "" {
			banned[i].Reason = "No reason given"
		}
	}
	reply(w, http.StatusOK, map[string]any{
		"online": online, "max": maxPlayers,
		"ops":       a.readPlayers(id, "ops.json"),
		"whitelist": a.readPlayers(id, "whitelist.json"),
		"banned":    banned,
		"known":     a.readPlayers(id, "usercache.json"),
	})
}

var playerName = regexp.MustCompile(`^[A-Za-z0-9_.]{2,32}$`)

var playerCommands = map[string]string{
	"kick": "kick %", "ban": "ban %", "pardon": "pardon %", "op": "op %", "deop": "deop %",
	"whitelist-add": "whitelist add %", "whitelist-remove": "whitelist remove %",
}

func (a *Agent) handlePlayersAction(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Action string `json:"action"`
		Player string `json:"player"`
	}
	if err := decode(r, &body); err != nil {
		failErr(w, err)
		return
	}
	tpl, found := playerCommands[body.Action]
	// The panel records the name and action from the address; they must be the ones carried out.
	q := r.URL.Query()
	if (q.Get("name") != "" && q.Get("name") != body.Player) || (q.Get("do") != "" && q.Get("do") != body.Action) {
		found = false
	}
	if !found || !playerName.MatchString(body.Player) {
		failErr(w, bad("invalid player or action"))
		return
	}
	if _, err := a.rcon(id, strings.Replace(tpl, "%", body.Player, 1)); err != nil {
		failErr(w, conflict("the server must be running to change players"))
		return
	}
	if online, maxPlayers, names, err := a.listPlayers(id); err == nil {
		a.mu.Lock()
		if s := a.states[id]; s != nil {
			s.PlayersOnline, s.PlayersMax, s.Players = online, maxPlayers, names
		}
		a.mu.Unlock()
	}
	ok(w)
}
