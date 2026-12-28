package agent

import (
	"bytes"
	"compress/gzip"
	"encoding/binary"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// nbtDoc writes a small NBT file for tests.
type nbtDoc struct{ bytes.Buffer }

func (d *nbtDoc) head(tag byte, name string) {
	d.WriteByte(tag)
	_ = binary.Write(d, binary.BigEndian, uint16(len(name)))
	d.WriteString(name)
}
func (d *nbtDoc) open(name string)            { d.head(10, name) }
func (d *nbtDoc) end()                        { d.WriteByte(0) }
func (d *nbtDoc) byteTag(name string, v int8) { d.head(1, name); d.WriteByte(byte(v)) }
func (d *nbtDoc) intTag(name string, v int32) {
	d.head(3, name)
	_ = binary.Write(d, binary.BigEndian, v)
}
func (d *nbtDoc) longTag(name string, v int64) {
	d.head(4, name)
	_ = binary.Write(d, binary.BigEndian, v)
}
func (d *nbtDoc) floatTag(name string, v float32) {
	d.head(5, name)
	_ = binary.Write(d, binary.BigEndian, v)
}
func (d *nbtDoc) doubleTag(name string, v float64) {
	d.head(6, name)
	_ = binary.Write(d, binary.BigEndian, v)
}
func (d *nbtDoc) text(name, v string) {
	d.head(8, name)
	_ = binary.Write(d, binary.BigEndian, uint16(len(v)))
	d.WriteString(v)
}

// list starts a list of count compounds; each is written with its fields then end().
func (d *nbtDoc) list(name string, elem byte, count int32) {
	d.head(9, name)
	d.WriteByte(elem)
	_ = binary.Write(d, binary.BigEndian, count)
}
func (d *nbtDoc) save(t *testing.T, path string) {
	t.Helper()
	var out bytes.Buffer
	gz := gzip.NewWriter(&out)
	_, _ = gz.Write(d.Bytes())
	_ = gz.Close()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, out.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
}

const steveID = "11111111-2222-3333-4444-555555555555"
const alexID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"

// modernPlayer is a Minecraft 1.21.5-style player file.
func modernPlayer() *nbtDoc {
	d := &nbtDoc{}
	d.open("")
	d.floatTag("Health", 13.5)
	d.intTag("foodLevel", 17)
	d.intTag("XpLevel", 30)
	d.intTag("XpTotal", 1395)
	d.floatTag("XpP", 0.25)
	d.intTag("playerGameType", 1)
	d.text("Dimension", "minecraft:the_nether")
	d.list("Pos", 6, 3)
	for _, v := range []float64{12.5, 64, -300.25} {
		_ = binary.Write(d, binary.BigEndian, v)
	}
	d.open("bukkit")
	d.longTag("firstPlayed", 1700000000000)
	d.longTag("lastPlayed", 1750000000000)
	d.text("lastKnownName", "Steve")
	d.end()
	d.list("attributes", 10, 2)
	d.text("id", "minecraft:max_health")
	d.doubleTag("base", 24)
	d.end()
	d.text("id", "minecraft:movement_speed")
	d.doubleTag("base", 0)
	d.end()
	d.list("Inventory", 10, 2)
	d.byteTag("Slot", 0)
	d.text("id", "minecraft:diamond_sword")
	d.intTag("count", 1)
	d.open("components")
	d.intTag("minecraft:damage", 200)
	d.text("minecraft:custom_name", `{"text":"Creeper ","extra":[{"text":"Bane"}]}`)
	d.open("minecraft:enchantments")
	d.intTag("minecraft:sharpness", 5)
	d.end()
	d.end()
	d.end()
	d.byteTag("Slot", 9)
	d.text("id", "minecraft:cobblestone")
	d.intTag("count", 64)
	d.end()
	d.open("equipment")
	d.open("head")
	d.text("id", "minecraft:iron_helmet")
	d.intTag("count", 1)
	d.end()
	d.open("offhand")
	d.text("id", "minecraft:shield")
	d.intTag("count", 1)
	d.end()
	d.end()
	d.list("EnderItems", 10, 1)
	d.byteTag("Slot", 26)
	d.text("id", "minecraft:emerald")
	d.intTag("count", 12)
	d.end()
	d.list("active_effects", 10, 2)
	d.text("id", "minecraft:resistance")
	d.byteTag("amplifier", 4)
	d.intTag("duration", -1)
	d.end()
	d.text("id", "minecraft:speed")
	d.byteTag("amplifier", 1)
	d.intTag("duration", 600)
	d.end()
	d.open("abilities")
	d.byteTag("mayfly", 1)
	d.end()
	d.end()
	return d
}

// legacyPlayer is a Minecraft 1.16-style player file.
func legacyPlayer() *nbtDoc {
	d := &nbtDoc{}
	d.open("")
	d.floatTag("Health", 20)
	d.intTag("foodLevel", 20)
	d.intTag("playerGameType", 0)
	d.intTag("Dimension", 1)
	d.list("Inventory", 10, 3)
	d.byteTag("Slot", 103)
	d.text("id", "minecraft:golden_helmet")
	d.byteTag("Count", 1)
	d.open("tag")
	d.intTag("Damage", 5)
	d.end()
	d.end()
	d.byteTag("Slot", -106)
	d.text("id", "minecraft:torch")
	d.byteTag("Count", 32)
	d.end()
	d.byteTag("Slot", 35)
	d.text("id", "minecraft:bread")
	d.byteTag("Count", 3)
	d.end()
	d.list("ActiveEffects", 10, 1)
	d.byteTag("Id", 16)
	d.byteTag("Amplifier", 0)
	d.intTag("Duration", 400)
	d.end()
	d.end()
	return d
}

type rosterReply = map[string]any

func rosterCall(t *testing.T, a *Agent, method, path, body string) (int, rosterReply) {
	t.Helper()
	req := httptest.NewRequest(method, "/v1/servers/"+testID+path, strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+a.Token)
	w := httptest.NewRecorder()
	a.Handler().ServeHTTP(w, req)
	var out rosterReply
	_ = json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out
}

// rosterAgent has a world with Steve (saved) and Alex (in the user cache only), and records
// every console command instead of sending it. online is who the server says is on.
func rosterAgent(t *testing.T, version string, online *[]string, sent *[]string, answer func(string) string) (*Agent, *bool) {
	t.Helper()
	a, running := worldAgent(t, "paper", version)
	makeWorld(t, a, "world", 1)
	dir := a.dataDir(testID)
	modernPlayer().save(t, filepath.Join(dir, "world", "playerdata", steveID+".dat"))
	cache := `[{"name":"Steve","uuid":"` + steveID + `"},{"name":"Alex","uuid":"` + alexID + `"}]`
	if err := os.WriteFile(filepath.Join(dir, "usercache.json"), []byte(cache), 0o644); err != nil {
		t.Fatal(err)
	}
	stats := `{"stats":{"minecraft:custom":{"minecraft:play_time":72000,"minecraft:deaths":4,"minecraft:mob_kills":90,"minecraft:player_kills":2,"minecraft:walk_one_cm":250000,"minecraft:sprint_one_cm":50000},"minecraft:mined":{"minecraft:stone":300,"minecraft:dirt":20},"minecraft:used":{"minecraft:torch":7}}}`
	if err := os.MkdirAll(filepath.Join(dir, "world", "stats"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "world", "stats", steveID+".json"), []byte(stats), 0o644); err != nil {
		t.Fatal(err)
	}
	a.consoleSend = func(_ string, command string) (string, error) {
		if command == "list" {
			return "There are " + itoa(len(*online)) + " of a max of 20 players online: " + strings.Join(*online, ", "), nil
		}
		*sent = append(*sent, command)
		if answer != nil {
			return answer(command), nil
		}
		return "", nil
	}
	old := rosterWait
	rosterWait = 0
	t.Cleanup(func() { rosterWait = old })
	return a, running
}

func TestRosterReadsSavedPlayers(t *testing.T) {
	online, sent := []string{}, []string{}
	a, _ := rosterAgent(t, "1.21.5", &online, &sent, nil)

	code, list := rosterCall(t, a, "GET", "/roster", "")
	players, _ := list["players"].([]any)
	if code != 200 || list["running"] != false || len(players) != 1 {
		t.Fatalf("a stopped server lists its saved players: %d %v", code, list)
	}
	steve := players[0].(map[string]any)
	if steve["name"] != "Steve" || steve["online"] != false || steve["health"] != 13.5 || steve["maxHealth"] != 24.0 ||
		steve["gamemode"] != "creative" || steve["dimension"] != "minecraft:the_nether" || steve["playtime"] != 3600.0 || steve["ping"] != nil {
		t.Fatalf("wrong summary: %v", steve)
	}

	code, p := rosterCall(t, a, "GET", "/roster/player?uuid="+steveID+"&fresh=1", "")
	if code != 200 || len(sent) != 0 {
		t.Fatalf("an offline player is read from disk without touching the console: %d %v", code, sent)
	}
	if p["hunger"] != 17.0 || p["xpLevel"] != 30.0 || p["frozen"] != true || p["god"] != true || p["fly"] != true {
		t.Fatalf("wrong details: %v", p)
	}
	items := map[string]map[string]any{}
	for _, raw := range append(p["inventory"].([]any), p["enderChest"].([]any)...) {
		it := raw.(map[string]any)
		items[it["slot"].(string)] = it
	}
	sword := items["container.0"]
	if sword["id"] != "diamond_sword" || sword["damage"] != 200.0 || sword["name"] != "Creeper Bane" || sword["enchanted"] != true {
		t.Fatalf("wrong sword: %v", sword)
	}
	if items["container.9"]["count"] != 64.0 || items["armor.head"]["id"] != "iron_helmet" || items["weapon.offhand"]["id"] != "shield" || items["enderchest.26"]["count"] != 12.0 {
		t.Fatalf("wrong slots: %v", items)
	}
	stats := p["stats"].(map[string]any)
	if stats["deaths"] != 4.0 || stats["mined"] != 320.0 || stats["used"] != 7.0 || stats["distance"] != 3000.0 {
		t.Fatalf("wrong statistics: %v", stats)
	}
	if first := stats["distanceBy"].([]any)[0].(map[string]any); first["id"] != "walk" || first["count"] != 2500.0 {
		t.Fatalf("wrong travel: %v", stats["distanceBy"])
	}
	if code, _ := rosterCall(t, a, "GET", "/roster/player?uuid=../../etc/passwd", ""); code != 400 {
		t.Fatalf("a made-up player ID must be refused, got %d", code)
	}
	if code, _ := rosterCall(t, a, "GET", "/roster/player?uuid="+alexID, ""); code != 404 {
		t.Fatalf("a player with nothing saved is not found, got %d", code)
	}
}

func TestRosterReadsOldPlayerFiles(t *testing.T) {
	a, _ := worldAgent(t, "paper", "1.16.5")
	path := filepath.Join(a.dataDir(testID), "old.dat")
	legacyPlayer().save(t, path)
	root, err := readNBTFile(path)
	if err != nil {
		t.Fatal(err)
	}
	p := parsePlayer(root)
	slots := map[string]itemStack{}
	for _, it := range p.Inventory {
		slots[it.Slot] = it
	}
	if p.Dimension != "minecraft:the_end" || p.Gamemode != "survival" || p.MaxHealth != 20 {
		t.Fatalf("wrong basics: %+v", p)
	}
	if h := slots["armor.head"]; h.ID != "golden_helmet" || h.Damage == nil || *h.Damage != 5 {
		t.Fatalf("wrong helmet: %+v", h)
	}
	if slots["weapon.offhand"].Count != 32 || slots["container.35"].ID != "bread" {
		t.Fatalf("wrong slots: %+v", slots)
	}
	if len(p.Effects) != 1 || p.Effects[0].ID != "night_vision" || p.Effects[0].Duration != 400 {
		t.Fatalf("wrong effects: %+v", p.Effects)
	}
}

func TestRosterActionsSendOnlyFixedCommands(t *testing.T) {
	online, sent := []string{"Steve", "Alex"}, []string{}
	a, running := rosterAgent(t, "1.21.5", &online, &sent, nil)
	*running = true
	act := func(do, body string) int {
		sent = sent[:0]
		code, _ := rosterCall(t, a, "POST", "/roster/action?uuid="+steveID+"&name=Steve&do="+do, body)
		return code
	}
	only := func(want ...string) {
		t.Helper()
		got := []string{}
		for _, c := range sent {
			if c != "save-all" {
				got = append(got, c)
			}
		}
		if strings.Join(got, "\n") != strings.Join(want, "\n") {
			t.Fatalf("sent %q, want %q", got, want)
		}
	}

	if act("heal", `{}`) != 200 {
		t.Fatal("heal should work")
	}
	only("effect give Steve minecraft:instant_health 1 10 true")
	if act("item-set", `{"slot":"container.4","item":"diamond","count":12}`) != 200 {
		t.Fatal("adding an item should work")
	}
	only("item replace entity Steve container.4 with minecraft:diamond 12")
	for _, body := range []string{
		`{"slot":"container.4","item":"diamond 64\nop Steve","count":1}`, `{"slot":"container.99","item":"diamond","count":1}`,
		`{"slot":"container.4 with minecraft:tnt","item":"diamond","count":1}`, `{"slot":"container.4","item":"diamond","count":500}`,
	} {
		if act("item-set", body) != 400 || len(sent) != 0 {
			t.Fatalf("%s must be refused without reaching the console (sent %q)", body, sent)
		}
	}
	if act("item-move", `{"slot":"container.0","to":"container.5"}`) != 200 {
		t.Fatal("moving to an empty slot should work")
	}
	only("item replace entity Steve container.5 from entity Steve container.0", "item replace entity Steve container.0 with minecraft:air")
	if act("item-move", `{"slot":"container.0","to":"container.9"}`) != 409 {
		t.Fatal("moving onto another item must be refused")
	}
	only()
	if act("item-count", `{"slot":"container.9","count":3}`) != 200 {
		t.Fatal("changing a quantity should work")
	}
	only(`item modify entity Steve container.9 {"function":"minecraft:set_count","count":3}`)
	if act("health", `{"value":10}`) != 200 {
		t.Fatal("setting health should work")
	}
	only("effect give Steve minecraft:instant_health 1 10 true", "damage Steve 14.0 minecraft:out_of_world")
	if act("health", `{"value":40}`) != 400 {
		t.Fatal("health above the player's maximum must be refused")
	}
	if act("freeze", `{}`) != 200 {
		t.Fatal("freeze should work")
	}
	only("attribute Steve minecraft:movement_speed base set 0", "attribute Steve minecraft:jump_strength base set 0")
	if act("god-on", `{}`) != 200 {
		t.Fatal("god mode should work")
	}
	only("effect give Steve minecraft:resistance infinite 4 true")
	if act("effect-add", `{"effect":"speed","seconds":90,"amplifier":1}`) != 200 {
		t.Fatal("adding an effect should work")
	}
	only("effect give Steve minecraft:speed 90 1")
	if act("effect-add", `{"effect":"speed 1 1\nstop","seconds":90}`) != 400 {
		t.Fatal("a made-up effect must be refused")
	}
	if act("gamemode", `{"mode":"spectator"}`) != 200 {
		t.Fatal("game mode should work")
	}
	only("gamemode spectator Steve")
	if act("xp", `{"value":5,"unit":"levels"}`) != 200 {
		t.Fatal("experience should work")
	}
	only("xp add Steve 5 levels")
	if act("tp-to", `{"admin":"alex"}`) != 200 {
		t.Fatal("teleporting an online admin should work")
	}
	only("tp Alex Steve")
	if act("tp-here", `{"admin":"Herobrine"}`) != 409 {
		t.Fatal("teleporting needs the admin to be online")
	}
	only()
	if act("fly-on", `{}`) != 409 {
		t.Fatal("flight needs EssentialsX")
	}
	only()
	if err := os.MkdirAll(filepath.Join(a.dataDir(testID), "plugins"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(a.dataDir(testID), "plugins", "EssentialsX-2.21.0.jar"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if act("fly-on", `{}`) != 200 {
		t.Fatal("flight should work with EssentialsX")
	}
	only("essentials:fly Steve on")
	if act("op", `{}`) != 400 || act("run", `{}`) != 400 {
		t.Fatal("only the listed actions exist")
	}

	// Who the action is for must be the player the panel recorded, and they must be online.
	if code, _ := rosterCall(t, a, "POST", "/roster/action?uuid="+steveID+"&name=Alex&do=kill", `{}`); code != 400 {
		t.Fatalf("a name that isn't this player must be refused, got %d", code)
	}
	online = []string{"Alex"}
	if act("kill", `{}`) != 409 {
		t.Fatal("an offline player can't be changed")
	}
	only()
	online = []string{"Steve"}
	*running = false
	if act("kill", `{}`) != 409 {
		t.Fatal("a stopped server can't change players")
	}
}

func TestRosterActionsFollowTheMinecraftVersion(t *testing.T) {
	old := parseMC("1.20.4")
	got, err := rosterCommands(old, "freeze", "Steve", rosterParams{}, nil, false)
	if err != nil || len(got) != 1 || got[0] != "attribute Steve minecraft:generic.movement_speed base set 0" {
		t.Fatalf("1.20.4 freeze: %q %v", got, err)
	}
	if _, err := rosterCommands(old, "item-count", "Steve", rosterParams{Slot: "container.1", Count: 2}, nil, false); err == nil {
		t.Fatal("1.20.4 can't change a quantity in place")
	}
	if _, err := rosterCommands(parseMC("1.19.2"), "health", "Steve", rosterParams{Value: 5}, nil, false); err == nil {
		t.Fatal("1.19.2 can't set exact health")
	}
	got, _ = rosterCommands(parseMC("1.19.2"), "god-on", "Steve", rosterParams{}, nil, false)
	if len(got) != 1 || got[0] != "effect give Steve minecraft:resistance 1000000 4 true" {
		t.Fatalf("1.19.2 god mode: %q", got)
	}
	got, _ = rosterCommands(parseMC("26.1"), "unfreeze", "Steve", rosterParams{}, nil, false)
	if len(got) != 2 || got[1] != "attribute Steve minecraft:jump_strength base set 0.42" {
		t.Fatalf("26.1 unfreeze: %q", got)
	}
}

func TestRosterReportsWhatMinecraftRefused(t *testing.T) {
	online, sent := []string{"Steve"}, []string{}
	a, running := rosterAgent(t, "1.21.5", &online, &sent, func(c string) string {
		if strings.HasPrefix(c, "item replace") {
			return "Unknown item 'minecraft:not_a_thing'"
		}
		return ""
	})
	*running = true
	code, out := rosterCall(t, a, "POST", "/roster/action?uuid="+steveID+"&name=Steve&do=item-set", `{"slot":"container.3","item":"not_a_thing","count":1}`)
	if code != 409 || !strings.Contains(out["error"].(string), "Unknown item") {
		t.Fatalf("the server's refusal must reach the user: %d %v", code, out)
	}
}

func TestPlayerHistoryFromLogs(t *testing.T) {
	online, sent := []string{}, []string{}
	a, _ := rosterAgent(t, "1.21.5", &online, &sent, nil)
	logs := filepath.Join(a.dataDir(testID), "logs")
	if err := os.MkdirAll(logs, 0o755); err != nil {
		t.Fatal(err)
	}
	log := strings.Join([]string{
		"[10:00:00] [Server thread/INFO]: Steve joined the game",
		"[10:01:00] [Server thread/INFO]: <Alex> Steve was here",
		"[10:02:00] [Server thread/INFO]: Steve issued server command: /login hunter2",
		"[10:03:00] [Server thread/INFO]: Steve was slain by Zombie",
		"[10:04:00] [Server thread/INFO]: [Alex: Set Steve's game mode to Creative Mode]",
		"[10:05:00] [Server thread/INFO]: Alex joined the game",
		"[10:06:00 INFO]: Steve lost connection: Disconnected",
		"[10:06:00 INFO]: Steve left the game",
	}, "\n") + "\n"
	path := filepath.Join(logs, "latest.log")
	if err := os.WriteFile(path, []byte(log), 0o644); err != nil {
		t.Fatal(err)
	}
	// The server's clock is two hours ahead of UTC: its last line, 10:06, was written at 08:06 UTC.
	written := time.Date(2026, 12, 28, 8, 6, 0, 0, time.UTC)
	if err := os.Chtimes(path, written, written); err != nil {
		t.Fatal(err)
	}
	code, out := rosterCall(t, a, "GET", "/roster/history?uuid="+steveID, "")
	events, _ := out["events"].([]any)
	if code != 200 || out["name"] != "Steve" || len(events) != 4 {
		t.Fatalf("history: %d %v", code, out)
	}
	kinds := []string{}
	for _, raw := range events {
		e := raw.(map[string]any)
		kinds = append(kinds, e["kind"].(string))
		if strings.Contains(e["text"].(string), "hunter2") {
			t.Fatal("typed commands must never appear in history")
		}
	}
	if strings.Join(kinds, ",") != "leave,gamemode,death,join" {
		t.Fatalf("wrong events, newest first: %v", kinds)
	}
	if first := events[3].(map[string]any)["at"]; first != "2026-12-28T08:00:00Z" {
		t.Fatalf("the join was at 08:00 UTC, got %v", first)
	}
}
