package agent

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

// Player Management reads what Minecraft itself saves about each player (the player file and
// the statistics file of the world in use) and changes players only through the fixed console
// commands in roster_actions.go. No plugin is needed, so it works on Paper, Spigot and Purpur
// alike. A running server keeps players in memory, so a fresh look first asks it to save.

type itemStack struct {
	Slot      string  `json:"slot"`
	ID        string  `json:"id"`
	Count     int     `json:"count"`
	Damage    *int    `json:"damage"`
	Name      *string `json:"name"`
	Enchanted bool    `json:"enchanted"`
}

type playerEffect struct {
	ID        string `json:"id"`
	Amplifier int    `json:"amplifier"`
	// Duration is in game ticks (20 a second); -1 never runs out.
	Duration int `json:"duration"`
}

type playerData struct {
	Health, MaxHealth float64
	Hunger            int
	XpLevel, XpTotal  int
	XpProgress        float64
	Gamemode          string
	Dimension         string
	Pos               []float64
	FirstJoined       int64
	LastSeen          int64
	LastName          string
	Inventory         []itemStack
	Selected          int
	EnderChest        []itemStack
	Effects           []playerEffect
	Frozen, God, Fly  bool
	SavedAt           time.Time
}

type rosterCached struct {
	mod  time.Time
	size int64
	data *playerData
}

var uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

var gamemodes = []string{"survival", "creative", "adventure", "spectator"}

var legacyEffects = []string{"", "speed", "slowness", "haste", "mining_fatigue", "strength", "instant_health", "instant_damage",
	"jump_boost", "nausea", "regeneration", "resistance", "fire_resistance", "water_breathing", "invisibility", "blindness",
	"night_vision", "hunger", "weakness", "poison", "wither", "health_boost", "absorption", "saturation", "glowing", "levitation",
	"luck", "unluck", "slow_falling", "conduit_power", "dolphins_grace", "bad_omen", "hero_of_the_village", "darkness"}

// playerDirs finds where the world in use keeps player files and statistics. Minecraft 26
// moved them under players/; older versions keep them at the top of the world folder.
func (a *Agent) playerDirs(id string) (data, stats string) {
	world, _ := a.activeWorld(id)
	if strings.ContainsAny(world, `/\`) || strings.Trim(world, ".") == "" || !a.realDir(id, world) {
		return "", ""
	}
	root := filepath.Join(a.dataDir(id), world)
	pick := func(options ...string) string {
		for _, o := range options {
			if info, err := os.Lstat(filepath.Join(root, o)); err == nil && info.IsDir() {
				return filepath.Join(root, o)
			}
		}
		return ""
	}
	return pick("players/data", "playerdata"), pick("players/stats", "stats")
}

func shortID(id string) string { return strings.TrimPrefix(id, "minecraft:") }

// textOf flattens a Minecraft text component (plain text, JSON text or a compound) to words.
func textOf(v any, depth int) string {
	if depth > 6 {
		return ""
	}
	switch t := v.(type) {
	case string:
		if s := strings.TrimSpace(t); strings.HasPrefix(s, "{") || strings.HasPrefix(s, "[") || strings.HasPrefix(s, `"`) {
			var parsed any
			if json.Unmarshal([]byte(s), &parsed) == nil {
				return textOf(parsed, depth+1)
			}
		}
		return t
	case map[string]any:
		out := textOf(t["text"], depth+1)
		if out == "" {
			out = textOf(t["translate"], depth+1)
		}
		return out + textOf(t["extra"], depth+1)
	case []any:
		out := ""
		for _, part := range t {
			out += textOf(part, depth+1)
		}
		return out
	}
	return ""
}

func itemFrom(m map[string]any, slot string) *itemStack {
	id := nbtText(m["id"])
	count := nbtInt(m["count"])
	if _, modern := m["count"]; !modern {
		count = nbtInt(m["Count"])
	}
	if id == "" || id == "minecraft:air" || count <= 0 || slot == "" {
		return nil
	}
	it := &itemStack{Slot: slot, ID: shortID(id), Count: int(count)}
	setDamage := func(v any) {
		if n, found := nbtNum(v); found && n > 0 {
			d := int(n)
			it.Damage = &d
		}
	}
	setName := func(v any) {
		name := colorCodes.ReplaceAllString(textOf(v, 0), "")
		if name = strings.TrimSpace(name); name != "" {
			if len(name) > 80 {
				name = name[:80]
			}
			it.Name = &name
		}
	}
	if c := nbtMap(m["components"]); c != nil {
		setDamage(c["minecraft:damage"])
		setName(c["minecraft:custom_name"])
		for _, key := range []string{"minecraft:enchantments", "minecraft:stored_enchantments"} {
			e := nbtMap(c[key])
			if levels := nbtMap(e["levels"]); levels != nil {
				e = levels
			}
			it.Enchanted = it.Enchanted || len(e) > 0
		}
	}
	if tag := nbtMap(m["tag"]); tag != nil {
		setDamage(tag["Damage"])
		setName(nbtMap(tag["display"])["Name"])
		it.Enchanted = it.Enchanted || len(nbtList(tag["Enchantments"])) > 0 || len(nbtList(tag["StoredEnchantments"])) > 0
	}
	return it
}

func inventorySlot(n int64) string {
	switch {
	case n >= 0 && n <= 35:
		return "container." + itoa(int(n))
	case n == 100:
		return "armor.feet"
	case n == 101:
		return "armor.legs"
	case n == 102:
		return "armor.chest"
	case n == 103:
		return "armor.head"
	case n == -106:
		return "weapon.offhand"
	}
	return ""
}

func itoa(n int) string {
	raw, _ := json.Marshal(n)
	return string(raw)
}

func parsePlayer(root map[string]any) *playerData {
	p := &playerData{MaxHealth: 20, Inventory: []itemStack{}, EnderChest: []itemStack{}, Effects: []playerEffect{}}
	if v, found := nbtNum(root["Health"]); found {
		p.Health = v
	}
	p.Hunger = int(nbtInt(root["foodLevel"]))
	p.Selected = int(nbtInt(root["SelectedItemSlot"]))
	p.XpLevel = int(nbtInt(root["XpLevel"]))
	p.XpTotal = int(nbtInt(root["XpTotal"]))
	p.XpProgress, _ = nbtNum(root["XpP"])
	if mode := nbtInt(root["playerGameType"]); mode >= 0 && int(mode) < len(gamemodes) {
		p.Gamemode = gamemodes[mode]
	}
	switch d := root["Dimension"].(type) {
	case string:
		p.Dimension = d
	case int64:
		p.Dimension = map[int64]string{-1: "minecraft:the_nether", 0: "minecraft:overworld", 1: "minecraft:the_end"}[d]
	}
	for _, v := range nbtList(root["Pos"]) {
		if n, found := nbtNum(v); found {
			p.Pos = append(p.Pos, n)
		}
	}
	if len(p.Pos) != 3 {
		p.Pos = nil
	}
	bukkit := nbtMap(root["bukkit"])
	p.FirstJoined, p.LastSeen, p.LastName = nbtInt(bukkit["firstPlayed"]), nbtInt(bukkit["lastPlayed"]), nbtText(bukkit["lastKnownName"])

	attrs := nbtList(root["attributes"])
	if attrs == nil {
		attrs = nbtList(root["Attributes"])
	}
	for _, raw := range attrs {
		m := nbtMap(raw)
		name := nbtText(m["id"]) + nbtText(m["Name"])
		base, found := nbtNum(m["base"])
		if !found {
			base, found = nbtNum(m["Base"])
		}
		if !found {
			continue
		}
		if strings.HasSuffix(name, "max_health") && base > 0 {
			p.MaxHealth = base
		}
		if strings.HasSuffix(name, "movement_speed") && base == 0 {
			p.Frozen = true
		}
	}
	for _, raw := range nbtList(root["Inventory"]) {
		m := nbtMap(raw)
		if it := itemFrom(m, inventorySlot(nbtInt(m["Slot"]))); it != nil {
			p.Inventory = append(p.Inventory, *it)
		}
	}
	// Minecraft 1.21.5 and later keep worn items apart from the inventory list.
	equipment := nbtMap(root["equipment"])
	for key, slot := range map[string]string{"head": "armor.head", "chest": "armor.chest", "legs": "armor.legs", "feet": "armor.feet", "offhand": "weapon.offhand"} {
		if it := itemFrom(nbtMap(equipment[key]), slot); it != nil {
			p.Inventory = append(p.Inventory, *it)
		}
	}
	for _, raw := range nbtList(root["EnderItems"]) {
		m := nbtMap(raw)
		if n := nbtInt(m["Slot"]); n >= 0 && n <= 26 {
			if it := itemFrom(m, "enderchest."+itoa(int(n))); it != nil {
				p.EnderChest = append(p.EnderChest, *it)
			}
		}
	}
	sort.Slice(p.Inventory, func(i, j int) bool { return p.Inventory[i].Slot < p.Inventory[j].Slot })
	for _, raw := range nbtList(root["active_effects"]) {
		m := nbtMap(raw)
		if id := shortID(nbtText(m["id"])); id != "" {
			p.Effects = append(p.Effects, playerEffect{ID: id, Amplifier: int(nbtInt(m["amplifier"])) & 255, Duration: int(nbtInt(m["duration"]))})
		}
	}
	for _, raw := range nbtList(root["ActiveEffects"]) {
		m := nbtMap(raw)
		if n := nbtInt(m["Id"]); n > 0 && int(n) < len(legacyEffects) {
			p.Effects = append(p.Effects, playerEffect{ID: legacyEffects[n], Amplifier: int(nbtInt(m["Amplifier"])) & 255, Duration: int(nbtInt(m["Duration"]))})
		}
	}
	for _, e := range p.Effects {
		if e.ID == "resistance" && e.Amplifier >= 4 {
			p.God = true
		}
	}
	p.Fly = nbtInt(nbtMap(root["abilities"])["mayfly"]) == 1
	return p
}

// loadPlayer reads one player file, reusing the last reading while the file is unchanged.
func (a *Agent) loadPlayer(dir, uuid string) (*playerData, error) {
	path := filepath.Join(dir, uuid+".dat")
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	a.mu.Lock()
	if a.rosterCache == nil {
		a.rosterCache = map[string]rosterCached{}
	}
	hit, found := a.rosterCache[path]
	a.mu.Unlock()
	if found && hit.mod.Equal(info.ModTime()) && hit.size == info.Size() {
		return hit.data, nil
	}
	root, err := readNBTFile(path)
	if err != nil {
		return nil, err
	}
	p := parsePlayer(root)
	p.SavedAt = info.ModTime()
	a.mu.Lock()
	if len(a.rosterCache) > 4000 {
		a.rosterCache = map[string]rosterCached{}
	}
	a.rosterCache[path] = rosterCached{info.ModTime(), info.Size(), p}
	a.mu.Unlock()
	return p, nil
}

type statsFile struct {
	Stats map[string]map[string]float64 `json:"stats"`
}

type countOf struct {
	ID    string  `json:"id"`
	Count float64 `json:"count"`
}

type playerStats struct {
	Playtime    float64   `json:"playtime"` // seconds
	PlayerKills float64   `json:"playerKills"`
	Deaths      float64   `json:"deaths"`
	MobKills    float64   `json:"mobKills"`
	Mined       float64   `json:"mined"`
	Used        float64   `json:"used"`
	Distance    float64   `json:"distance"` // blocks
	Jumps       float64   `json:"jumps"`
	DistanceBy  []countOf `json:"distanceBy"`
	TopMined    []countOf `json:"topMined"`
}

func top(m map[string]float64, limit int, scale float64, trim string) []countOf {
	out := []countOf{}
	for id, n := range m {
		if n > 0 {
			out = append(out, countOf{strings.TrimSuffix(shortID(id), trim), n / scale})
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].ID < out[j].ID
	})
	if len(out) > limit {
		out = out[:limit]
	}
	return out
}

func readStats(dir, uuid string) *playerStats {
	if dir == "" {
		return nil
	}
	path := filepath.Join(dir, uuid+".json")
	if info, err := os.Lstat(path); err != nil || !info.Mode().IsRegular() || info.Size() > 8<<20 {
		return nil
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	var f statsFile
	if json.Unmarshal(raw, &f) != nil || f.Stats == nil {
		return nil
	}
	custom := f.Stats["minecraft:custom"]
	ticks := custom["minecraft:play_time"]
	if ticks == 0 {
		ticks = custom["minecraft:play_one_minute"] // the name before Minecraft 1.17
	}
	s := &playerStats{
		Playtime: ticks / 20, PlayerKills: custom["minecraft:player_kills"], Deaths: custom["minecraft:deaths"],
		MobKills: custom["minecraft:mob_kills"], Jumps: custom["minecraft:jump"],
	}
	for _, n := range f.Stats["minecraft:mined"] {
		s.Mined += n
	}
	for _, n := range f.Stats["minecraft:used"] {
		s.Used += n
	}
	travel := map[string]float64{}
	for id, n := range custom {
		if strings.HasSuffix(id, "_one_cm") {
			travel[id] = n
			s.Distance += n / 100
		}
	}
	s.DistanceBy = top(travel, 8, 100, "_one_cm")
	s.TopMined = top(f.Stats["minecraft:mined"], 6, 1, "")
	return s
}

func millis(ms int64) any {
	if ms <= 0 {
		return nil
	}
	return time.UnixMilli(ms).UTC().Format(time.RFC3339)
}

// rosterNames maps player IDs to names from the server's own record of who has joined.
func (a *Agent) rosterNames(id string) (byID map[string]string, byName map[string]string) {
	byID, byName = map[string]string{}, map[string]string{}
	for _, e := range a.readPlayers(id, "usercache.json") {
		uuid := strings.ToLower(e.UUID)
		if uuidPattern.MatchString(uuid) && playerName.MatchString(e.Name) {
			byID[uuid] = e.Name
			byName[strings.ToLower(e.Name)] = uuid
		}
	}
	return byID, byName
}

// onlineNow asks the running server who is online; a stopped server has nobody.
func (a *Agent) onlineNow(id string) (names []string, maxPlayers int, running bool) {
	names = []string{}
	a.mu.Lock()
	if s := a.states[id]; s != nil {
		maxPlayers = s.PlayersMax
	}
	a.mu.Unlock()
	if up, err := a.serverRunning(id); err != nil || !up {
		return names, maxPlayers, false
	}
	if a.consoleSend != nil {
		out, err := a.consoleSend(id, "list")
		if err != nil {
			return names, maxPlayers, true
		}
		if m := listPattern.FindStringSubmatch(colorCodes.ReplaceAllString(out, "")); m != nil {
			for _, n := range strings.Split(m[3], ",") {
				if n = strings.TrimSpace(n); n != "" {
					names = append(names, n)
				}
			}
		}
		return names, maxPlayers, true
	}
	online, limit, list, err := a.listPlayers(id)
	if err != nil {
		// Still starting: fall back to what the collector last saw.
		a.mu.Lock()
		if s := a.states[id]; s != nil && s.Players != nil {
			names = append(names, s.Players...)
		}
		a.mu.Unlock()
		return names, maxPlayers, true
	}
	a.mu.Lock()
	if s := a.states[id]; s != nil {
		s.PlayersOnline, s.PlayersMax, s.Players = online, limit, list
	}
	a.mu.Unlock()
	return list, limit, true
}

func (a *Agent) send(id, command string) (string, error) {
	if a.consoleSend != nil {
		return a.consoleSend(id, command)
	}
	return a.rcon(id, command)
}

// savePlayers asks a running server to write its players to disk, at most once every few seconds.
func (a *Agent) savePlayers(id string) {
	a.mu.Lock()
	if a.rosterSaved == nil {
		a.rosterSaved = map[string]time.Time{}
	}
	recent := time.Since(a.rosterSaved[id]) < 4*time.Second
	if !recent {
		a.rosterSaved[id] = time.Now()
	}
	a.mu.Unlock()
	if !recent {
		_, _ = a.send(id, "save-all")
	}
}

func (a *Agent) playerSummary(uuid, name string, online bool, p *playerData, stats *playerStats) map[string]any {
	out := map[string]any{
		"uuid": uuid, "name": name, "online": online, "health": nil, "maxHealth": nil, "gamemode": nil,
		"dimension": nil, "playtime": nil, "firstJoined": nil, "lastSeen": nil, "ping": nil,
	}
	if p != nil {
		out["health"], out["maxHealth"] = p.Health, p.MaxHealth
		if p.Gamemode != "" {
			out["gamemode"] = p.Gamemode
		}
		if p.Dimension != "" {
			out["dimension"] = p.Dimension
		}
		out["firstJoined"] = millis(p.FirstJoined)
		out["lastSeen"] = millis(p.LastSeen)
		if p.LastSeen <= 0 {
			out["lastSeen"] = p.SavedAt.UTC().Format(time.RFC3339)
		}
	}
	if stats != nil {
		out["playtime"] = stats.Playtime
	}
	return out
}

func (a *Agent) handleRoster(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	online, maxPlayers, running := a.onlineNow(id)
	isOnline := map[string]bool{}
	for _, n := range online {
		isOnline[strings.ToLower(n)] = true
	}
	byID, byName := a.rosterNames(id)
	dataDir, statsDir := a.playerDirs(id)
	players := []map[string]any{}
	seen := map[string]bool{}
	if dataDir != "" {
		entries, _ := os.ReadDir(dataDir)
		for _, e := range entries {
			uuid := strings.TrimSuffix(e.Name(), ".dat")
			if !strings.HasSuffix(e.Name(), ".dat") || !uuidPattern.MatchString(uuid) || len(players) >= 2000 {
				continue
			}
			p, err := a.loadPlayer(dataDir, uuid)
			if err != nil {
				continue
			}
			name := byID[uuid]
			if name == "" && playerName.MatchString(p.LastName) {
				name = p.LastName
			}
			if name == "" {
				continue
			}
			seen[uuid] = true
			players = append(players, a.playerSummary(uuid, name, isOnline[strings.ToLower(name)], p, readStats(statsDir, uuid)))
		}
	}
	// Someone who joined for the first time moments ago has no saved file yet.
	for _, n := range online {
		if uuid := byName[strings.ToLower(n)]; uuid != "" && !seen[uuid] {
			players = append(players, a.playerSummary(uuid, n, true, nil, nil))
		}
	}
	reply(w, http.StatusOK, map[string]any{"running": running, "max": maxPlayers, "players": players})
}

type rosterTarget struct {
	uuid, name string
	online     bool
	data       *playerData
	dataDir    string
	statsDir   string
}

// rosterPlayer finds one known player by ID. fresh asks a running server to save first.
func (a *Agent) rosterPlayer(id, uuid string, fresh bool) (*rosterTarget, []string, error) {
	uuid = strings.ToLower(uuid)
	if !uuidPattern.MatchString(uuid) {
		return nil, nil, bad("invalid player")
	}
	online, _, _ := a.onlineNow(id)
	byID, _ := a.rosterNames(id)
	t := &rosterTarget{uuid: uuid, name: byID[uuid]}
	t.dataDir, t.statsDir = a.playerDirs(id)
	for _, n := range online {
		if t.name != "" && strings.EqualFold(n, t.name) {
			t.online, t.name = true, n
		}
	}
	if fresh && t.online {
		a.savePlayers(id)
	}
	if t.dataDir != "" {
		if p, err := a.loadPlayer(t.dataDir, uuid); err == nil {
			t.data = p
			if t.name == "" && playerName.MatchString(p.LastName) {
				t.name = p.LastName
			}
		}
	}
	if t.name == "" || (t.data == nil && !t.online) {
		return nil, nil, os.ErrNotExist
	}
	return t, online, nil
}

func (a *Agent) handleRosterPlayer(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	t, _, err := a.rosterPlayer(id, r.URL.Query().Get("uuid"), r.URL.Query().Get("fresh") == "1")
	if err != nil {
		failErr(w, err)
		return
	}
	stats := readStats(t.statsDir, t.uuid)
	out := a.playerSummary(t.uuid, t.name, t.online, t.data, stats)
	v := a.serverVersion(id)
	out["stats"] = stats
	if spec, err := a.loadSpec(id); err == nil {
		out["version"] = spec.Version
	}
	out["capabilities"] = map[string]bool{
		"flight": a.hasEssentials(id), "health": v.atLeast(19, 4), "itemCount": v.atLeast(20, 5), "itemMove": v.atLeast(17, 0),
	}
	out["hunger"], out["xpLevel"], out["xpTotal"], out["xpProgress"], out["pos"], out["savedAt"] = nil, nil, nil, nil, nil, nil
	out["inventory"], out["enderChest"], out["effects"] = []itemStack{}, []itemStack{}, []playerEffect{}
	out["frozen"], out["god"], out["fly"] = false, false, false
	if p := t.data; p != nil {
		out["hunger"], out["xpLevel"], out["xpTotal"], out["xpProgress"] = p.Hunger, p.XpLevel, p.XpTotal, p.XpProgress
		if p.Pos != nil {
			out["pos"] = p.Pos
		}
		out["savedAt"] = p.SavedAt.UTC().Format(time.RFC3339)
		out["inventory"], out["enderChest"], out["effects"] = p.Inventory, p.EnderChest, p.Effects
		out["frozen"], out["god"], out["fly"] = p.Frozen, p.God, p.Fly
		out["selectedSlot"] = p.Selected
	}
	reply(w, http.StatusOK, out)
}

type mcVersion struct {
	major, minor, patch int
	known               bool
}

var versionNumbers = regexp.MustCompile(`^(\d+)\.(\d+)(?:\.(\d+))?$`)

func parseMC(v string) mcVersion {
	m := versionNumbers.FindStringSubmatch(v)
	if m == nil {
		return mcVersion{}
	}
	n := func(s string) int {
		var out int
		for _, c := range s {
			out = out*10 + int(c-'0')
		}
		return out
	}
	return mcVersion{n(m[1]), n(m[2]), n(m[3]), true}
}

// atLeast reports whether this is Minecraft 1.<minor>.<patch> or newer. A version that can't be
// read (a snapshot) and the year-numbered releases after 1.x count as newer.
func (v mcVersion) atLeast(minor, patch int) bool {
	if !v.known || v.major > 1 {
		return true
	}
	return v.minor > minor || (v.minor == minor && v.patch >= patch)
}

func (a *Agent) serverVersion(id string) mcVersion {
	spec, err := a.loadSpec(id)
	if err != nil {
		return mcVersion{}
	}
	return parseMC(spec.Version)
}

var essentialsJar = regexp.MustCompile(`(?i)^essentialsx?-[0-9].*\.jar$`)

// hasEssentials reports whether EssentialsX is installed: Minecraft has no command of its own
// that lets a survival player fly, so flight is switched through that plugin's.
func (a *Agent) hasEssentials(id string) bool {
	entries, _ := os.ReadDir(filepath.Join(a.dataDir(id), "plugins"))
	for _, e := range entries {
		if !e.IsDir() && essentialsJar.MatchString(e.Name()) {
			return true
		}
	}
	return false
}
