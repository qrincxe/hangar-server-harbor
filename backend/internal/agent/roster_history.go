package agent

import (
	"bufio"
	"compress/gzip"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

// Player history comes from the server's own log files: joins, leaves, deaths, game mode
// changes and teleports. Chat and the commands players type are never included.

type historyEvent struct {
	At   time.Time `json:"at"`
	Kind string    `json:"kind"`
	Text string    `json:"text"`
	By   string    `json:"by"`
}

var (
	logLine    = regexp.MustCompile(`^\[(\d\d):(\d\d):(\d\d)[^\]]*\](?: \[[^\]]*\])?:? (.*)$`)
	logArchive = regexp.MustCompile(`^(\d{4}-\d\d-\d\d)-\d+\.log\.gz$`)
	deathWords = []string{"was ", "died", "drowned", "fell ", "hit the ground", "burned ", "went up in flames", "walked into ",
		"tried to swim in lava", "blew up", "suffocated", "starved", "withered away", "froze to death", "experienced kinetic energy",
		"discovered the floor was lava", "left the confines of this world", "didn't want to live", "went off with a bang",
		"walked on danger zone", "got finished off", "has been killed"}
)

// historyOf picks the events about one player out of a log message.
func historyOf(name, msg string) (kind, text string) {
	if strings.HasPrefix(msg, "<") || strings.HasPrefix(msg, "[Not Secure]") || strings.Contains(msg, "issued server command") {
		return "", ""
	}
	rest, own := strings.CutPrefix(msg, name+" ")
	switch {
	case own && rest == "joined the game":
		return "join", "Joined the server"
	case own && rest == "left the game":
		return "leave", "Left the server"
	case own && strings.HasPrefix(rest, "lost connection"):
		return "", ""
	case strings.Contains(msg, "Set "+name+"'s game mode to "):
		_, mode, _ := strings.Cut(msg, "game mode to ")
		return "gamemode", "Game mode set to " + strings.TrimRight(mode, "]")
	case strings.HasPrefix(msg, "["+name+": Set own game mode to "):
		_, mode, _ := strings.Cut(msg, "game mode to ")
		return "gamemode", "Game mode set to " + strings.TrimRight(mode, "]")
	case strings.Contains(msg, "Teleported "+name+" to "):
		_, where, _ := strings.Cut(msg, "Teleported "+name+" to ")
		return "teleport", "Teleported to " + strings.TrimRight(where, "]")
	case strings.HasPrefix(msg, "Kicked "+name+":"), strings.HasPrefix(msg, "Banned "+name+":"), strings.HasPrefix(msg, "Unbanned "+name):
		return "moderation", msg
	case own:
		for _, w := range deathWords {
			if strings.HasPrefix(rest, w) {
				return "death", name + " " + rest
			}
		}
	}
	return "", ""
}

type logRead struct {
	seconds []int // time of day of every line, in the log's own clock
	events  []historyEvent
	at      []int // index into seconds for each event
}

func scanLog(rd io.Reader, name string) logRead {
	var out logRead
	sc := bufio.NewScanner(io.LimitReader(rd, 24<<20))
	sc.Buffer(make([]byte, 64<<10), 1<<20)
	for sc.Scan() {
		m := logLine.FindStringSubmatch(colorCodes.ReplaceAllString(sc.Text(), ""))
		if m == nil {
			continue
		}
		n := func(s string) int { return int(s[0]-'0')*10 + int(s[1]-'0') }
		out.seconds = append(out.seconds, n(m[1])*3600+n(m[2])*60+n(m[3]))
		if kind, text := historyOf(name, m[4]); kind != "" {
			if len(text) > 240 {
				text = text[:240]
			}
			out.events = append(out.events, historyEvent{Kind: kind, Text: text})
			out.at = append(out.at, len(out.seconds)-1)
		}
	}
	return out
}

const day = 24 * 3600

// playerHistory reads the current log and the most recent archived ones.
func (a *Agent) playerHistory(id, name string) []historyEvent {
	dir := filepath.Join(a.dataDir(id), "logs")
	events := []historyEvent{}
	offset := 0 // seconds the log's clock is ahead of UTC
	if info, err := os.Lstat(filepath.Join(dir, "latest.log")); err == nil && info.Mode().IsRegular() {
		if f, err := os.Open(filepath.Join(dir, "latest.log")); err == nil {
			read := scanLog(f, name)
			f.Close()
			if len(read.seconds) > 0 {
				// The last line was written when the file last changed: that fixes both the day
				// of every line and the clock the server writes its log in.
				end := info.ModTime().UTC()
				last := read.seconds[len(read.seconds)-1]
				utc := end.Hour()*3600 + end.Minute()*60 + end.Second()
				offset = ((last-utc+day+450)/900*900+day/2)%day - day/2
				for i, e := range read.events {
					back := ((last-read.seconds[read.at[i]])%day + day) % day
					e.At = end.Add(-time.Duration(back) * time.Second)
					events = append(events, e)
				}
			}
		}
	}
	entries, _ := os.ReadDir(dir)
	archives := []string{}
	for _, e := range entries {
		if !e.IsDir() && logArchive.MatchString(e.Name()) {
			archives = append(archives, e.Name())
		}
	}
	sort.Sort(sort.Reverse(sort.StringSlice(archives)))
	if len(archives) > 6 {
		archives = archives[:6]
	}
	for _, file := range archives {
		date, err := time.Parse("2006-01-02", logArchive.FindStringSubmatch(file)[1])
		if info, lerr := os.Lstat(filepath.Join(dir, file)); err != nil || lerr != nil || !info.Mode().IsRegular() {
			continue
		}
		f, err := os.Open(filepath.Join(dir, file))
		if err != nil {
			continue
		}
		if gz, err := gzip.NewReader(f); err == nil {
			read := scanLog(gz, name)
			for i, e := range read.events {
				e.At = date.Add(time.Duration(read.seconds[read.at[i]]-offset) * time.Second)
				events = append(events, e)
			}
			gz.Close()
		}
		f.Close()
	}
	sort.SliceStable(events, func(i, j int) bool { return events[i].At.After(events[j].At) })
	if len(events) > 400 {
		events = events[:400]
	}
	return events
}

func (a *Agent) handleRosterHistory(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	t, _, err := a.rosterPlayer(id, r.URL.Query().Get("uuid"), false)
	if err != nil {
		failErr(w, err)
		return
	}
	reply(w, http.StatusOK, map[string]any{"name": t.name, "events": a.playerHistory(id, t.name)})
}
