package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Spec is everything the agent needs to build a server's container.
type Spec struct {
	ID          string            `json:"id"`
	Software    string            `json:"software"`
	Version     string            `json:"version"`
	Java        string            `json:"java"`
	Port        int               `json:"port"`
	RamMB       int               `json:"ramMb"`
	CPULimit    int               `json:"cpuLimit"` // percent, 100 = one core
	Env         map[string]string `json:"env"`
	AutoRestart bool              `json:"autoRestart"`
	StartOnBoot bool              `json:"startOnBoot"`
	// Properties seeds server.properties the first time only.
	Properties map[string]string `json:"properties,omitempty"`
}

// State is the live status the panel shows for a server.
type State struct {
	Status         string   `json:"status"`
	CPUPercent     float64  `json:"cpuPercent"`
	MemUsed        uint64   `json:"memUsed"`
	MemLimit       uint64   `json:"memLimit"`
	NetRx          float64  `json:"netRx"`
	NetTx          float64  `json:"netTx"`
	DiskUsed       uint64   `json:"diskUsed"`
	Uptime         int64    `json:"uptime"`
	PlayersOnline  int      `json:"playersOnline"`
	PlayersMax     int      `json:"playersMax"`
	Players        []string `json:"players"`
	InstallMessage *string  `json:"installMessage"`
}

type install struct {
	message string
	failed  bool
}

type sample struct {
	cpu, system, rx, tx uint64
	at                  time.Time
}

type diskCache struct {
	bytes uint64
	at    time.Time
}

var softwareTypes = map[string]string{
	"vanilla": "VANILLA", "paper": "PAPER", "purpur": "PURPUR", "spigot": "SPIGOT",
	"fabric": "FABRIC", "forge": "FORGE", "neoforge": "NEOFORGE", "quilt": "QUILT",
}

var javaTags = map[string]string{"8": "java8", "11": "java11", "17": "java17", "21": "java21", "25": "java25"}

var (
	versionPattern = regexp.MustCompile(`^[0-9A-Za-z][0-9A-Za-z._-]{0,31}$`)
	envKeyPattern  = regexp.MustCompile(`^[A-Z_][A-Z0-9_]{0,63}$`)
)

const serverImage = "itzg/minecraft-server"

func (s *Spec) validate() error {
	switch {
	case softwareTypes[s.Software] == "":
		return bad("unsupported server software")
	case !versionPattern.MatchString(s.Version):
		return bad("invalid Minecraft version")
	case javaTags[s.Java] == "":
		return bad("unsupported Java version")
	case s.Port < 1024 || s.Port > 65535:
		return bad("port must be between 1024 and 65535")
	case s.RamMB < 1024 || s.RamMB > 1024*1024:
		return bad("memory must be at least 1024 MB")
	case s.CPULimit < 25 || s.CPULimit > 12800:
		return bad("invalid CPU limit")
	}
	for k, v := range s.Env {
		if !envKeyPattern.MatchString(k) || strings.ContainsAny(v, "\n\r\x00") || len(v) > 4096 {
			return bad("invalid environment variable " + k)
		}
	}
	return nil
}

func (a *Agent) loadSpec(id string) (*Spec, error) {
	raw, err := os.ReadFile(a.metaPath(id, "spec"))
	if err != nil {
		return nil, err
	}
	var s Spec
	return &s, json.Unmarshal(raw, &s)
}

func (a *Agent) containerConfig(s *Spec) map[string]any {
	heap := s.RamMB - max(256, s.RamMB/5)
	env := map[string]string{}
	for k, v := range s.Env {
		env[k] = v
	}
	// These are owned by MinePanel and cannot be overridden from the settings page.
	env["EULA"] = "TRUE"
	env["TYPE"] = softwareTypes[s.Software]
	env["VERSION"] = s.Version
	env["MEMORY"] = strconv.Itoa(heap) + "M"
	list := make([]string, 0, len(env))
	for k, v := range env {
		list = append(list, k+"="+v)
	}
	sort.Strings(list)

	restart := map[string]any{"Name": "no"}
	if s.StartOnBoot {
		restart = map[string]any{"Name": "unless-stopped"}
	} else if s.AutoRestart {
		restart = map[string]any{"Name": "on-failure", "MaximumRetryCount": 5}
	}
	port := strconv.Itoa(s.Port)
	return map[string]any{
		"Image":        serverImage + ":" + javaTags[s.Java],
		"User":         "1000:1000",
		"Env":          list,
		"Labels":       map[string]string{"minepanel.server": s.ID},
		"ExposedPorts": map[string]any{"25565/tcp": struct{}{}, "25565/udp": struct{}{}},
		"HostConfig": map[string]any{
			"Binds": []string{a.dataDir(s.ID) + ":/data"},
			"PortBindings": map[string]any{
				"25565/tcp": []map[string]string{{"HostPort": port}},
				"25565/udp": []map[string]string{{"HostPort": port}},
			},
			"Memory":        int64(s.RamMB) * 1024 * 1024,
			"MemorySwap":    int64(s.RamMB) * 1024 * 1024,
			"NanoCpus":      int64(s.CPULimit) * 10_000_000,
			"PidsLimit":     4096,
			"CapDrop":       []string{"ALL"},
			"SecurityOpt":   []string{"no-new-privileges"},
			"RestartPolicy": restart,
			"LogConfig":     map[string]any{"Type": "json-file", "Config": map[string]string{"max-size": "10m", "max-file": "3"}},
		},
	}
}

func (a *Agent) setInstall(id, msg string, failed bool) {
	a.mu.Lock()
	a.installs[id] = &install{message: msg, failed: failed}
	a.mu.Unlock()
}

// build (re)creates the container from the stored spec and optionally starts it.
func (a *Agent) build(id string, start bool) error {
	s, err := a.loadSpec(id)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	defer cancel()
	a.setInstall(id, "Downloading the Java "+s.Java+" runtime image…", false)
	if err := a.docker.Pull(ctx, serverImage, javaTags[s.Java], func(status string) {
		a.setInstall(id, "Java "+s.Java+" runtime: "+status, false)
	}); err != nil {
		return fmt.Errorf("could not download the runtime image: %w", err)
	}
	a.setInstall(id, "Creating the isolated container…", false)
	if err := a.docker.Remove(ctx, containerName(id)); err != nil {
		return err
	}
	if err := a.docker.Create(ctx, containerName(id), a.containerConfig(s)); err != nil {
		return err
	}
	a.mu.Lock()
	delete(a.dirty, id)
	a.mu.Unlock()
	if start {
		a.setInstall(id, "Starting. The server downloads its files on first start…", false)
		if err := a.docker.Action(ctx, containerName(id), "start"); err != nil {
			return err
		}
	}
	a.mu.Lock()
	delete(a.installs, id)
	a.mu.Unlock()
	return nil
}

func (a *Agent) buildAsync(id string, start bool) {
	a.setInstall(id, "Preparing…", false)
	go func() {
		if err := a.build(id, start); err != nil {
			a.setInstall(id, "Installation failed: "+err.Error(), true)
		}
	}()
}

func (a *Agent) handlePutServer(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var s Spec
	if err := decode(r, &s); err != nil {
		failErr(w, err)
		return
	}
	s.ID = id
	if err := s.validate(); err != nil {
		failErr(w, err)
		return
	}
	dir := a.dataDir(id)
	_, statErr := os.Stat(a.metaPath(id, "spec"))
	isNew := os.IsNotExist(statErr)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		failErr(w, err)
		return
	}
	own(dir)
	if isNew && len(s.Properties) > 0 {
		if _, err := os.Stat(filepath.Join(dir, "server.properties")); os.IsNotExist(err) {
			if err := writeProperties(filepath.Join(dir, "server.properties"), s.Properties); err != nil {
				failErr(w, err)
				return
			}
		}
	}
	s.Properties = nil
	raw, _ := json.MarshalIndent(s, "", "  ")
	if err := os.WriteFile(a.metaPath(id, "spec"), raw, 0o600); err != nil {
		failErr(w, err)
		return
	}
	if isNew {
		a.buildAsync(id, true)
	} else {
		// Applied when the server next starts, so a running world is never interrupted.
		a.mu.Lock()
		a.dirty[id] = true
		a.mu.Unlock()
	}
	ok(w)
}

func (a *Agent) handleDeleteServer(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
	defer cancel()
	if err := a.docker.Remove(ctx, containerName(id)); err != nil {
		failErr(w, err)
		return
	}
	// World files and metadata go; backups are kept on purpose.
	_ = os.RemoveAll(a.dataDir(id))
	_ = os.Remove(a.metaPath(id, "spec"))
	_ = os.Remove(a.metaPath(id, "addons"))
	a.mu.Lock()
	delete(a.states, id)
	delete(a.installs, id)
	delete(a.prev, id)
	delete(a.dirty, id)
	delete(a.disk, id)
	a.mu.Unlock()
	ok(w)
}

func (a *Agent) handlePower(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Action string `json:"action"`
	}
	if err := decode(r, &body); err != nil {
		failErr(w, err)
		return
	}
	if err := a.Power(id, body.Action); err != nil {
		failErr(w, err)
		return
	}
	ok(w)
}

// Power performs start, stop, restart or kill.
func (a *Agent) Power(id, action string) error {
	if _, err := a.loadSpec(id); err != nil {
		return err
	}
	a.mu.Lock()
	inst := a.installs[id]
	dirty := a.dirty[id]
	a.mu.Unlock()
	if inst != nil && !inst.failed {
		return conflict("the server is still installing")
	}
	name := containerName(id)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	_, inspectErr := a.docker.Inspect(ctx, name)
	missing := isNotFound(inspectErr)
	switch action {
	case "start", "restart":
		// BlueMap only reads its map list while starting.
		a.ensureWorldMaps(id)
		if missing || dirty || (inst != nil && inst.failed) {
			if !missing && action == "restart" {
				_ = a.docker.Action(ctx, name, "stop")
			}
			a.buildAsync(id, true)
			return nil
		}
		return a.docker.Action(ctx, name, action)
	case "stop", "kill":
		if missing {
			return nil
		}
		err := a.docker.Action(ctx, name, action)
		var de *dockerError
		if asDocker(err, &de) && (de.Status == http.StatusNotModified || de.Status == http.StatusConflict) {
			return nil
		}
		return err
	}
	return bad("unknown power action")
}

func asDocker(err error, target **dockerError) bool {
	de, ok := err.(*dockerError)
	if ok {
		*target = de
	}
	return ok
}

func (a *Agent) handleList(w http.ResponseWriter, _ *http.Request) {
	a.mu.Lock()
	out := make(map[string]State, len(a.states))
	for id, s := range a.states {
		out[id] = *s
	}
	a.mu.Unlock()
	reply(w, http.StatusOK, out)
}

func (a *Agent) collectServers() {
	entries, err := os.ReadDir(filepath.Join(a.Root, "meta"))
	if err != nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	for _, e := range entries {
		id, found := strings.CutSuffix(e.Name(), ".spec.json")
		if !found || !idPattern.MatchString(id) {
			continue
		}
		spec, err := a.loadSpec(id)
		if err != nil {
			continue
		}
		st := State{Status: "stopped", MemLimit: uint64(spec.RamMB) * 1024 * 1024, Players: []string{}, DiskUsed: a.diskUsage(id)}
		a.mu.Lock()
		if old := a.states[id]; old != nil {
			st.PlayersMax = old.PlayersMax
		}
		inst := a.installs[id]
		a.mu.Unlock()

		cs, err := a.docker.Inspect(ctx, containerName(id))
		switch {
		case inst != nil:
			msg := inst.message
			st.InstallMessage = &msg
			st.Status = "installing"
			if inst.failed {
				st.Status = "crashed"
			}
		case err != nil:
			if !isNotFound(err) {
				st.Status = "unknown"
			}
		case cs.Running:
			st.Status = "running"
			if cs.Health != nil && cs.Health.Status == "starting" {
				st.Status = "starting"
			}
			if t, perr := time.Parse(time.RFC3339Nano, cs.StartedAt); perr == nil {
				st.Uptime = int64(time.Since(t).Seconds())
			}
			a.fillStats(ctx, id, &st)
		case cs.Status == "restarting":
			st.Status = "starting"
		case cs.Status == "exited" && cs.ExitCode != 0 && cs.ExitCode != 130 && cs.ExitCode != 137 && cs.ExitCode != 143:
			st.Status = "crashed"
		}
		a.mu.Lock()
		if old := a.states[id]; old != nil && st.Status == "running" {
			st.PlayersOnline, st.Players = old.PlayersOnline, old.Players
		}
		a.states[id] = &st
		a.mu.Unlock()
	}
}

func (a *Agent) fillStats(ctx context.Context, id string, st *State) {
	raw, err := a.docker.Stats(ctx, containerName(id))
	if err != nil {
		return
	}
	cur := sample{cpu: raw.CPU.Usage.Total, system: raw.CPU.System, at: time.Now()}
	for _, n := range raw.Networks {
		cur.rx += n.Rx
		cur.tx += n.Tx
	}
	st.MemUsed = raw.Memory.Usage
	if inactive := raw.Memory.Stats["inactive_file"]; inactive < st.MemUsed {
		st.MemUsed -= inactive
	}
	a.mu.Lock()
	prev, had := a.prev[id]
	a.prev[id] = cur
	a.mu.Unlock()
	if !had || cur.system <= prev.system || cur.cpu < prev.cpu {
		return
	}
	cores := raw.CPU.Online
	if cores == 0 {
		cores = 1
	}
	st.CPUPercent = float64(cur.cpu-prev.cpu) / float64(cur.system-prev.system) * float64(cores) * 100
	if secs := cur.at.Sub(prev.at).Seconds(); secs > 0 && cur.rx >= prev.rx && cur.tx >= prev.tx {
		st.NetRx = float64(cur.rx-prev.rx) / secs
		st.NetTx = float64(cur.tx-prev.tx) / secs
	}
}

func (a *Agent) diskUsage(id string) uint64 {
	a.mu.Lock()
	c, found := a.disk[id]
	a.mu.Unlock()
	if found && time.Since(c.at) < time.Minute {
		return c.bytes
	}
	var total uint64
	_ = filepath.WalkDir(a.dataDir(id), func(_ string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			if info, ierr := d.Info(); ierr == nil {
				total += uint64(info.Size())
			}
		}
		return nil
	})
	a.mu.Lock()
	a.disk[id] = diskCache{bytes: total, at: time.Now()}
	a.mu.Unlock()
	return total
}

var listPattern = regexp.MustCompile(`There are (\d+) of a max(?: of)? (\d+) players online:?\s*(.*)`)
var colorCodes = regexp.MustCompile(`§.|\x1b\[[0-9;?]*[a-zA-Z]`)

func (a *Agent) collectPlayers() {
	a.mu.Lock()
	var running []string
	for id, s := range a.states {
		if s.Status == "running" {
			running = append(running, id)
		}
	}
	a.mu.Unlock()
	for _, id := range running {
		online, maxPlayers, names, err := a.listPlayers(id)
		if err != nil {
			continue
		}
		a.mu.Lock()
		if s := a.states[id]; s != nil {
			s.PlayersOnline, s.PlayersMax, s.Players = online, maxPlayers, names
		}
		a.mu.Unlock()
	}
}

func (a *Agent) listPlayers(id string) (int, int, []string, error) {
	out, err := a.rcon(id, "list")
	if err != nil {
		return 0, 0, nil, err
	}
	m := listPattern.FindStringSubmatch(colorCodes.ReplaceAllString(out, ""))
	if m == nil {
		return 0, 0, nil, fmt.Errorf("unexpected list output")
	}
	online, _ := strconv.Atoi(m[1])
	maxPlayers, _ := strconv.Atoi(m[2])
	names := []string{}
	for _, n := range strings.Split(m[3], ",") {
		if n = strings.TrimSpace(n); n != "" {
			names = append(names, n)
		}
	}
	return online, maxPlayers, names, nil
}

// rcon sends one console command through the server's own RCON client.
func (a *Agent) rcon(id, command string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	return a.docker.Exec(ctx, containerName(id), []string{"rcon-cli", command})
}
