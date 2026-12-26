package agent

import (
	"bufio"
	"compress/gzip"
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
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

// worldPlan records how a world was (or will be) generated. Minecraft only creates a world
// when the server starts with it selected, so a new world exists as a plan until then.
type worldPlan struct {
	Seed       string    `json:"seed"`
	LevelType  string    `json:"levelType"`
	Structures bool      `json:"structures"`
	CreatedAt  time.Time `json:"createdAt"`
}

type worldInfo struct {
	Name       string     `json:"name"`
	Active     bool       `json:"active"`
	Generated  bool       `json:"generated"`
	Size       int64      `json:"size"`
	Seed       *string    `json:"seed"`
	LevelType  *string    `json:"levelType"`
	Dimensions []string   `json:"dimensions"`
	ModifiedAt *time.Time `json:"modifiedAt"`
}

var (
	worldName  = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$`)
	levelTypes = map[string][2]string{ // modern id, id before Minecraft 1.19
		"normal":       {"minecraft:normal", "default"},
		"flat":         {"minecraft:flat", "flat"},
		"large_biomes": {"minecraft:large_biomes", "largeBiomes"},
		"amplified":    {"minecraft:amplified", "amplified"},
	}
	dimensionSuffixes = []string{"_nether", "_the_end"}
)

func levelTypeValue(version, levelType string) string {
	ids := levelTypes[levelType]
	var major, minor int
	_, _ = sscanVersion(version, &major, &minor)
	if major == 1 && minor < 19 {
		return ids[1]
	}
	return ids[0]
}

func sscanVersion(v string, major, minor *int) (int, error) {
	parts := strings.SplitN(v, ".", 3)
	n := 0
	for i, dst := range []*int{major, minor} {
		if i >= len(parts) {
			break
		}
		x, err := strconv.Atoi(parts[i])
		if err != nil {
			return n, err
		}
		*dst = x
		n++
	}
	return n, nil
}

func validSeed(seed string) bool {
	return len(seed) <= 64 && !strings.ContainsAny(seed, "\n\r\x00") && seed == strings.TrimSpace(seed)
}

func randomSeed() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return strconv.FormatInt(int64(binary.BigEndian.Uint64(b[:])), 10)
}

func (a *Agent) loadWorldPlans(id string) map[string]worldPlan {
	out := map[string]worldPlan{}
	if raw, err := os.ReadFile(a.metaPath(id, "worlds")); err == nil {
		_ = json.Unmarshal(raw, &out)
	}
	return out
}

func (a *Agent) saveWorldPlans(id string, plans map[string]worldPlan) error {
	raw, _ := json.MarshalIndent(plans, "", "  ")
	return os.WriteFile(a.metaPath(id, "worlds"), raw, 0o600)
}

func (a *Agent) propsPath(id string) string {
	return filepath.Join(a.dataDir(id), "server.properties")
}

func (a *Agent) activeWorld(id string) (string, map[string]string) {
	props, _ := readProperties(a.propsPath(id))
	name := strings.TrimSpace(props["level-name"])
	if name == "" {
		name = "world"
	}
	return name, props
}

// realDir reports whether name is a plain folder (never a symlink) directly inside the server.
func (a *Agent) realDir(id, name string) bool {
	info, err := os.Lstat(filepath.Join(a.dataDir(id), name))
	return err == nil && info.IsDir()
}

func (a *Agent) isWorldDir(id, name string) bool {
	if !a.realDir(id, name) {
		return false
	}
	info, err := os.Lstat(filepath.Join(a.dataDir(id), name, "level.dat"))
	return err == nil && info.Mode().IsRegular()
}

// worldDirs lists the folders that belong to one world: Paper keeps the Nether and the End
// beside the main folder, vanilla keeps them inside it.
func (a *Agent) worldDirs(id, name string) []string {
	out := []string{}
	for _, suffix := range append([]string{""}, dimensionSuffixes...) {
		if a.realDir(id, name+suffix) {
			out = append(out, name+suffix)
		}
	}
	return out
}

func (a *Agent) listWorlds(id string) (string, []worldInfo) {
	active, props := a.activeWorld(id)
	plans := a.loadWorldPlans(id)
	names := map[string]bool{}
	items, _ := os.ReadDir(a.dataDir(id))
	for _, it := range items {
		if a.isWorldDir(id, it.Name()) {
			names[it.Name()] = true
		}
	}
	for name := range names {
		for _, suffix := range dimensionSuffixes {
			if base, found := strings.CutSuffix(name, suffix); found && names[base] {
				delete(names, name)
			}
		}
	}
	for name := range plans {
		names[name] = true
	}
	names[active] = true

	out := []worldInfo{}
	for name := range names {
		w := worldInfo{Name: name, Active: name == active, Generated: a.isWorldDir(id, name), Dimensions: []string{}}
		plan, planned := plans[name]
		if planned {
			seed, levelType := plan.Seed, plan.LevelType
			w.Seed, w.LevelType = &seed, &levelType
		} else if w.Active && !w.Generated && props["level-seed"] != "" {
			seed := props["level-seed"]
			w.Seed = &seed
		}
		if w.Generated {
			root := filepath.Join(a.dataDir(id), name)
			if seed, found := readLevelSeed(filepath.Join(root, "level.dat")); found {
				w.Seed = &seed
			}
			w.Dimensions = append(w.Dimensions, "overworld")
			for _, d := range []struct{ label, beside, legacy, modern string }{
				{"nether", name + "_nether", "DIM-1", "the_nether"},
				{"end", name + "_the_end", "DIM1", "the_end"},
			} {
				if a.realDir(id, d.beside) || a.realDir(id, filepath.Join(name, d.legacy)) ||
					a.realDir(id, filepath.Join(name, "dimensions", "minecraft", d.modern)) {
					w.Dimensions = append(w.Dimensions, d.label)
				}
			}
			var latest time.Time
			for _, dir := range a.worldDirs(id, name) {
				_ = filepath.WalkDir(filepath.Join(a.dataDir(id), dir), func(_ string, e fs.DirEntry, err error) error {
					if err != nil || e.IsDir() {
						return nil
					}
					if info, ierr := e.Info(); ierr == nil {
						w.Size += info.Size()
						if info.ModTime().After(latest) {
							latest = info.ModTime()
						}
					}
					return nil
				})
			}
			if !latest.IsZero() {
				w.ModifiedAt = &latest
			}
		}
		out = append(out, w)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Active != out[j].Active {
			return out[i].Active
		}
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	return active, out
}

func (a *Agent) replyWorlds(w http.ResponseWriter, id string) {
	active, worlds := a.listWorlds(id)
	reply(w, http.StatusOK, map[string]any{"active": active, "worlds": worlds})
}

func (a *Agent) handleWorldsList(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, err := a.loadSpec(id); err != nil {
		failErr(w, err)
		return
	}
	a.replyWorlds(w, id)
}

// serverRunning asks Docker directly, so a world is never changed under a live server.
func (a *Agent) serverRunning(id string) (bool, error) {
	if a.runningCheck != nil {
		return a.runningCheck(id)
	}
	a.mu.Lock()
	inst := a.installs[id]
	a.mu.Unlock()
	if inst != nil && !inst.failed {
		return true, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	cs, err := a.docker.Inspect(ctx, containerName(id))
	if isNotFound(err) {
		return false, nil
	}
	if err != nil {
		return false, errors.New("could not check whether the server is stopped")
	}
	return cs.Running || cs.Status == "restarting", nil
}

func (a *Agent) requireStopped(id string) error {
	running, err := a.serverRunning(id)
	if err != nil {
		return err
	}
	if running {
		return conflict("Stop the server before changing its worlds")
	}
	return nil
}

// selectWorld points server.properties at a world. Generation settings are only written for a
// world that does not exist yet; an existing world keeps the ones stored in its own files.
func (a *Agent) selectWorld(id, name string) error {
	values := map[string]string{"level-name": name}
	if plan, planned := a.loadWorldPlans(id)[name]; planned && !a.isWorldDir(id, name) {
		spec, err := a.loadSpec(id)
		if err != nil {
			return err
		}
		values["level-seed"] = plan.Seed
		values["level-type"] = levelTypeValue(spec.Version, plan.LevelType)
		values["generate-structures"] = strconv.FormatBool(plan.Structures)
	}
	if err := writeProperties(a.propsPath(id), values); err != nil {
		return err
	}
	a.ensureWorldMaps(id)
	return nil
}

type worldRequest struct {
	Name       string `json:"name"`
	Seed       string `json:"seed"`
	LevelType  string `json:"levelType"`
	Structures *bool  `json:"structures"`
	Activate   bool   `json:"activate"`
	Backup     bool   `json:"backup"`
}

func (in *worldRequest) plan() (worldPlan, error) {
	if in.LevelType == "" {
		in.LevelType = "normal"
	}
	if _, known := levelTypes[in.LevelType]; !known {
		return worldPlan{}, bad("Choose a supported world type")
	}
	if !validSeed(in.Seed) {
		return worldPlan{}, bad("Seeds can be up to 64 characters on one line")
	}
	seed := in.Seed
	if seed == "" {
		seed = randomSeed()
	}
	return worldPlan{Seed: seed, LevelType: in.LevelType, Structures: in.Structures == nil || *in.Structures, CreatedAt: time.Now()}, nil
}

func (a *Agent) handleWorldCreate(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var in worldRequest
	if err := decode(r, &in); err != nil {
		failErr(w, err)
		return
	}
	if _, err := a.loadSpec(id); err != nil {
		failErr(w, err)
		return
	}
	if !worldName.MatchString(in.Name) {
		failErr(w, bad("World names use letters, numbers, dashes and underscores, up to 32 characters"))
		return
	}
	for _, suffix := range dimensionSuffixes {
		if strings.HasSuffix(strings.ToLower(in.Name), suffix) {
			failErr(w, bad("World names can't end with "+suffix+": Minecraft uses that for dimensions"))
			return
		}
	}
	plans := a.loadWorldPlans(id)
	taken := false
	for name := range plans {
		taken = taken || strings.EqualFold(name, in.Name)
	}
	items, _ := os.ReadDir(a.dataDir(id))
	for _, it := range items {
		taken = taken || strings.EqualFold(it.Name(), in.Name)
	}
	if taken {
		failErr(w, conflict("Something in the server folder already uses that name"))
		return
	}
	plan, err := in.plan()
	if err != nil {
		failErr(w, err)
		return
	}
	if in.Activate {
		if err := a.requireStopped(id); err != nil {
			failErr(w, err)
			return
		}
	}
	plans[in.Name] = plan
	if err := a.saveWorldPlans(id, plans); err != nil {
		failErr(w, err)
		return
	}
	if in.Activate {
		if err := a.selectWorld(id, in.Name); err != nil {
			failErr(w, err)
			return
		}
	}
	a.replyWorlds(w, id)
}

// knownWorld finds a world by exact name among the folders and plans of this server.
func (a *Agent) knownWorld(id, name string) bool {
	if !worldName.MatchString(name) {
		return false
	}
	_, planned := a.loadWorldPlans(id)[name]
	return planned || a.isWorldDir(id, name)
}

func (a *Agent) handleWorldActivate(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var in worldRequest
	if err := decode(r, &in); err != nil {
		failErr(w, err)
		return
	}
	if !a.knownWorld(id, in.Name) {
		failErr(w, os.ErrNotExist)
		return
	}
	if err := a.requireStopped(id); err != nil {
		failErr(w, err)
		return
	}
	if err := a.selectWorld(id, in.Name); err != nil {
		failErr(w, err)
		return
	}
	a.replyWorlds(w, id)
}

func (a *Agent) removeWorldFiles(id, name string) error {
	for _, dir := range a.worldDirs(id, name) {
		if err := os.RemoveAll(filepath.Join(a.dataDir(id), dir)); err != nil {
			return err
		}
	}
	a.mu.Lock()
	delete(a.disk, id)
	a.mu.Unlock()
	return nil
}

// handleWorldRegenerate wipes a world so the next start builds it again from a new seed.
func (a *Agent) handleWorldRegenerate(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var in worldRequest
	if err := decode(r, &in); err != nil {
		failErr(w, err)
		return
	}
	active, _ := a.activeWorld(id)
	if !a.knownWorld(id, in.Name) && !(in.Name == active && worldName.MatchString(in.Name)) {
		failErr(w, os.ErrNotExist)
		return
	}
	plan, err := in.plan()
	if err != nil {
		failErr(w, err)
		return
	}
	if err := a.requireStopped(id); err != nil {
		failErr(w, err)
		return
	}
	if in.Backup {
		if _, err := a.Backup(id, 0); err != nil {
			failErr(w, errors.New("the backup failed, so the world was left untouched: "+err.Error()))
			return
		}
	}
	if err := a.removeWorldFiles(id, in.Name); err != nil {
		failErr(w, err)
		return
	}
	// The drawn map shows the old terrain; BlueMap redraws it on the next start.
	a.removeWorldMaps(id, in.Name, false)
	plans := a.loadWorldPlans(id)
	plans[in.Name] = plan
	if err := a.saveWorldPlans(id, plans); err != nil {
		failErr(w, err)
		return
	}
	if in.Name == active {
		if err := a.selectWorld(id, in.Name); err != nil {
			failErr(w, err)
			return
		}
	}
	a.replyWorlds(w, id)
}

func (a *Agent) handleWorldDelete(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	name := r.URL.Query().Get("name")
	if !a.knownWorld(id, name) {
		failErr(w, os.ErrNotExist)
		return
	}
	if active, _ := a.activeWorld(id); name == active {
		failErr(w, conflict("Switch the server to another world before deleting this one"))
		return
	}
	if err := a.requireStopped(id); err != nil {
		failErr(w, err)
		return
	}
	if err := a.removeWorldFiles(id, name); err != nil {
		failErr(w, err)
		return
	}
	a.removeWorldMaps(id, name, true)
	plans := a.loadWorldPlans(id)
	delete(plans, name)
	if err := a.saveWorldPlans(id, plans); err != nil {
		failErr(w, err)
		return
	}
	a.replyWorlds(w, id)
}

// readLevelSeed pulls the world seed out of level.dat (gzip-compressed NBT).
func readLevelSeed(path string) (string, bool) {
	f, err := os.Open(path)
	if err != nil {
		return "", false
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return "", false
	}
	r := bufio.NewReader(io.LimitReader(gz, 64<<20))
	if tag, err := r.ReadByte(); err != nil || tag != 10 {
		return "", false
	}
	if _, err := nbtString(r); err != nil {
		return "", false
	}
	seed, found, err := nbtFindSeed(r, "", 0, true)
	if err != nil || !found {
		return "", false
	}
	return strconv.FormatInt(seed, 10), true
}

func nbtString(r *bufio.Reader) (string, error) {
	var n uint16
	if err := binary.Read(r, binary.BigEndian, &n); err != nil {
		return "", err
	}
	buf := make([]byte, n)
	_, err := io.ReadFull(r, buf)
	return string(buf), err
}

// nbtFindSeed walks one compound. With match off it only skips past it.
func nbtFindSeed(r *bufio.Reader, parent string, depth int, match bool) (int64, bool, error) {
	if depth > 64 {
		return 0, false, errors.New("nbt too deep")
	}
	for {
		tag, err := r.ReadByte()
		if err != nil {
			return 0, false, err
		}
		if tag == 0 {
			return 0, false, nil
		}
		name, err := nbtString(r)
		if err != nil {
			return 0, false, err
		}
		switch tag {
		case 4:
			var v int64
			if err := binary.Read(r, binary.BigEndian, &v); err != nil {
				return 0, false, err
			}
			if match && ((name == "seed" && parent == "WorldGenSettings") || (name == "RandomSeed" && parent == "Data")) {
				return v, true, nil
			}
		case 10:
			if v, found, err := nbtFindSeed(r, name, depth+1, match); err != nil || found {
				return v, found, err
			}
		default:
			if err := nbtSkip(r, tag, depth+1); err != nil {
				return 0, false, err
			}
		}
	}
}

func nbtSkip(r *bufio.Reader, tag byte, depth int) error {
	if depth > 64 {
		return errors.New("nbt too deep")
	}
	discard := func(n int64) error {
		if n < 0 {
			return errors.New("bad nbt length")
		}
		_, err := io.CopyN(io.Discard, r, n)
		return err
	}
	length := func() (int64, error) {
		var n int32
		err := binary.Read(r, binary.BigEndian, &n)
		return int64(n), err
	}
	switch tag {
	case 1:
		return discard(1)
	case 2:
		return discard(2)
	case 3, 5:
		return discard(4)
	case 4, 6:
		return discard(8)
	case 7, 11, 12:
		n, err := length()
		if err != nil {
			return err
		}
		return discard(n * map[byte]int64{7: 1, 11: 4, 12: 8}[tag])
	case 8:
		_, err := nbtString(r)
		return err
	case 9:
		elem, err := r.ReadByte()
		if err != nil {
			return err
		}
		n, err := length()
		if err != nil {
			return err
		}
		for i := int64(0); i < n; i++ {
			if err := nbtSkip(r, elem, depth+1); err != nil {
				return err
			}
		}
		return nil
	case 10:
		_, _, err := nbtFindSeed(r, "", depth+1, false)
		return err
	}
	return errors.New("unknown nbt tag")
}
