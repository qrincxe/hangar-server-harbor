package agent

import (
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"
)

// Every change to a player is one of the fixed operations below, built from checked values:
// a known player who is online, a slot from the list, an item or effect name made of plain
// letters, and numbers within limits. Nothing a caller types is passed to the console as is.

type rosterParams struct {
	Admin     string  `json:"admin"`
	Mode      string  `json:"mode"`
	Value     float64 `json:"value"`
	Unit      string  `json:"unit"`
	Slot      string  `json:"slot"`
	To        string  `json:"to"`
	Item      string  `json:"item"`
	Count     int     `json:"count"`
	Effect    string  `json:"effect"`
	Seconds   int     `json:"seconds"`
	Infinite  bool    `json:"infinite"`
	Amplifier int     `json:"amplifier"`
}

var (
	itemID   = regexp.MustCompile(`^(?:[a-z0-9_.-]{1,32}:)?[a-z0-9_]{1,64}$`)
	effectID = regexp.MustCompile(`^[a-z_]{2,40}$`)
	slotName = regexp.MustCompile(`^(?:container\.([0-9]|[12][0-9]|3[0-5])|enderchest\.([0-9]|1[0-9]|2[0-6])|armor\.(?:head|chest|legs|feet)|weapon\.offhand)$`)
	// rosterActions lists every operation, so the panel can check a name before logging it.
	rosterActions = map[string]bool{
		"tp-to": true, "tp-here": true, "heal": true, "feed": true, "kill": true, "freeze": true, "unfreeze": true,
		"god-on": true, "god-off": true, "fly-on": true, "fly-off": true, "gamemode": true, "health": true, "xp": true,
		"clear": true, "item-set": true, "item-remove": true, "item-move": true, "item-count": true,
		"effect-add": true, "effect-remove": true, "effect-clear": true,
	}
	// rosterWait is how long a full heal takes to finish before health is lowered to the chosen value.
	rosterWait = 1300 * time.Millisecond
)

const waitStep = "@wait"

func namespaced(id string) string {
	if strings.Contains(id, ":") {
		return id
	}
	return "minecraft:" + id
}

// rosterCommands turns one operation into the console commands that carry it out.
func rosterCommands(v mcVersion, do, name string, p rosterParams, t *rosterTarget, essentials bool) ([]string, error) {
	attr := func(key string) string {
		if v.atLeast(21, 2) {
			return "minecraft:" + key
		}
		return "minecraft:generic." + key
	}
	forever := "1000000"
	if v.atLeast(19, 4) {
		forever = "infinite"
	}
	replace := func(slot, rest string) string {
		if v.atLeast(17, 0) {
			return "item replace entity " + name + " " + slot + " with " + rest
		}
		return "replaceitem entity " + name + " " + slot + " " + rest
	}
	needSlot := func(s string) error {
		if !slotName.MatchString(s) {
			return bad("unknown inventory slot")
		}
		return nil
	}
	switch do {
	case "tp-to", "tp-here":
		if !playerName.MatchString(p.Admin) || strings.EqualFold(p.Admin, name) {
			return nil, bad("choose which online player is you")
		}
		if do == "tp-to" {
			return []string{"tp " + p.Admin + " " + name}, nil
		}
		return []string{"tp " + name + " " + p.Admin}, nil
	case "heal":
		return []string{"effect give " + name + " minecraft:instant_health 1 10 true"}, nil
	case "feed":
		return []string{"effect give " + name + " minecraft:saturation 1 255 true"}, nil
	case "kill":
		return []string{"kill " + name}, nil
	case "clear":
		return []string{"clear " + name}, nil
	case "freeze":
		out := []string{"attribute " + name + " " + attr("movement_speed") + " base set 0"}
		if v.atLeast(20, 5) {
			out = append(out, "attribute "+name+" "+attr("jump_strength")+" base set 0")
		}
		return out, nil
	case "unfreeze":
		out := []string{"attribute " + name + " " + attr("movement_speed") + " base set 0.1"}
		if v.atLeast(20, 5) {
			out = append(out, "attribute "+name+" "+attr("jump_strength")+" base set 0.42")
		}
		return out, nil
	case "god-on":
		return []string{"effect give " + name + " minecraft:resistance " + forever + " 4 true"}, nil
	case "god-off":
		return []string{"effect clear " + name + " minecraft:resistance"}, nil
	case "fly-on", "fly-off":
		if !essentials {
			return nil, conflict("Minecraft has no command for flight. Install the EssentialsX plugin and restart the server to switch it from here.")
		}
		return []string{"essentials:fly " + name + " " + strings.TrimPrefix(do, "fly-")}, nil
	case "gamemode":
		for _, m := range gamemodes {
			if m == p.Mode {
				return []string{"gamemode " + m + " " + name}, nil
			}
		}
		return nil, bad("unknown game mode")
	case "health":
		if !v.atLeast(19, 4) {
			return nil, conflict("Setting an exact health needs Minecraft 1.19.4 or newer. Heal still works.")
		}
		limit := 20.0
		if t != nil && t.data != nil {
			limit = t.data.MaxHealth
		}
		if p.Value < 1 || p.Value > limit {
			return nil, bad(fmt.Sprintf("health must be between 1 and %g", limit))
		}
		out := []string{"effect give " + name + " minecraft:instant_health 1 10 true"}
		if lost := limit - p.Value; lost >= 0.5 {
			out = append(out, waitStep, fmt.Sprintf("damage %s %.1f minecraft:out_of_world", name, lost))
		}
		return out, nil
	case "xp":
		if p.Unit != "points" && p.Unit != "levels" {
			return nil, bad("choose points or levels")
		}
		amount := int(p.Value)
		if amount < 1 || amount > 1000000 {
			return nil, bad("experience must be between 1 and 1,000,000")
		}
		return []string{fmt.Sprintf("xp add %s %d %s", name, amount, p.Unit)}, nil
	case "item-set":
		if err := needSlot(p.Slot); err != nil {
			return nil, err
		}
		if !itemID.MatchString(p.Item) || p.Count < 1 || p.Count > 99 {
			return nil, bad("choose an item and a quantity from 1 to 99")
		}
		return []string{replace(p.Slot, fmt.Sprintf("%s %d", namespaced(p.Item), p.Count))}, nil
	case "item-remove":
		if err := needSlot(p.Slot); err != nil {
			return nil, err
		}
		return []string{replace(p.Slot, "minecraft:air")}, nil
	case "item-count":
		if err := needSlot(p.Slot); err != nil {
			return nil, err
		}
		if p.Count < 1 || p.Count > 99 {
			return nil, bad("quantity must be between 1 and 99")
		}
		if !v.atLeast(20, 5) {
			return nil, conflict("Changing a quantity needs Minecraft 1.20.5 or newer. Remove the item and add it again instead.")
		}
		return []string{fmt.Sprintf(`item modify entity %s %s {"function":"minecraft:set_count","count":%d}`, name, p.Slot, p.Count)}, nil
	case "item-move":
		if needSlot(p.Slot) != nil || needSlot(p.To) != nil || p.Slot == p.To {
			return nil, bad("unknown inventory slot")
		}
		if !v.atLeast(17, 0) {
			return nil, conflict("Moving items needs Minecraft 1.17 or newer.")
		}
		if t == nil || t.data == nil {
			return nil, conflict("This player's items haven't been saved yet. Refresh and try again.")
		}
		from, taken := false, false
		for _, it := range append(append([]itemStack{}, t.data.Inventory...), t.data.EnderChest...) {
			from = from || it.Slot == p.Slot
			taken = taken || it.Slot == p.To
		}
		if !from || taken {
			return nil, conflict("Those slots changed in the game. Refresh and try again.")
		}
		return []string{
			"item replace entity " + name + " " + p.To + " from entity " + name + " " + p.Slot,
			"item replace entity " + name + " " + p.Slot + " with minecraft:air",
		}, nil
	case "effect-add":
		if !effectID.MatchString(p.Effect) || p.Amplifier < 0 || p.Amplifier > 255 {
			return nil, bad("choose an effect and a level from 1 to 256")
		}
		length := forever
		if !p.Infinite {
			if p.Seconds < 1 || p.Seconds > 1000000 {
				return nil, bad("duration must be between 1 second and 1,000,000 seconds")
			}
			length = itoa(p.Seconds)
		}
		return []string{fmt.Sprintf("effect give %s minecraft:%s %s %d", name, p.Effect, length, p.Amplifier)}, nil
	case "effect-remove":
		if !effectID.MatchString(p.Effect) {
			return nil, bad("unknown effect")
		}
		return []string{"effect clear " + name + " minecraft:" + p.Effect}, nil
	case "effect-clear":
		return []string{"effect clear " + name}, nil
	}
	return nil, bad("unknown action")
}

var commandErrors = []string{"unknown ", "incorrect argument", "no player was found", "no entity was found", "invalid ", "expected ",
	"could not ", "can't ", "cannot ", "unable to ", "can only ", "doesn't have ", "<--[here]", "player not found", "that player", "no such ", "error:", "failed"}

// commandProblem reports what the server said when it refused a command.
func commandProblem(out string) string {
	clean := strings.TrimSpace(colorCodes.ReplaceAllString(out, ""))
	lower := strings.ToLower(clean)
	for _, marker := range commandErrors {
		if strings.Contains(lower, marker) {
			if line, _, _ := strings.Cut(clean, "\n"); len(line) > 0 {
				if len(line) > 200 {
					line = line[:200]
				}
				return line
			}
		}
	}
	return ""
}

func (a *Agent) handleRosterAction(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	do := r.URL.Query().Get("do")
	var p rosterParams
	if err := decode(r, &p); err != nil {
		failErr(w, err)
		return
	}
	if !rosterActions[do] {
		failErr(w, bad("unknown action"))
		return
	}
	if running, err := a.serverRunning(id); err != nil || !running {
		failErr(w, conflict("Start the server first: players can only be changed while it runs"))
		return
	}
	// Moving an item relies on which slots are empty, so look at what the game has right now.
	if do == "item-move" || do == "health" {
		a.mu.Lock()
		delete(a.rosterSaved, id)
		a.mu.Unlock()
	}
	t, online, err := a.rosterPlayer(id, r.URL.Query().Get("uuid"), do == "item-move" || do == "health")
	if err != nil {
		failErr(w, err)
		return
	}
	// The panel records the name it was given; refuse when that isn't this player.
	if named := r.URL.Query().Get("name"); named != "" && !strings.EqualFold(named, t.name) {
		failErr(w, bad("player name and ID don't match"))
		return
	}
	if !t.online {
		failErr(w, conflict(t.name+" is offline. Players can only be changed while they are on the server"))
		return
	}
	if do == "tp-to" || do == "tp-here" {
		found := false
		for _, n := range online {
			if strings.EqualFold(n, p.Admin) {
				found, p.Admin = true, n
			}
		}
		if !found {
			failErr(w, conflict("That player isn't online. Join the server, then try again"))
			return
		}
	}
	commands, err := rosterCommands(a.serverVersion(id), do, t.name, p, t, a.hasEssentials(id))
	if err != nil {
		failErr(w, err)
		return
	}
	for _, c := range commands {
		if c == waitStep {
			sleep(r.Context(), rosterWait)
			continue
		}
		out, err := a.send(id, c)
		if err != nil {
			failErr(w, conflict("The server didn't take the command. Wait until it has finished starting, then try again"))
			return
		}
		if problem := commandProblem(out); problem != "" {
			failErr(w, conflict("Minecraft refused: "+problem))
			return
		}
	}
	// The next look at this player must come from a new save.
	a.mu.Lock()
	delete(a.rosterSaved, id)
	a.mu.Unlock()
	ok(w)
}
