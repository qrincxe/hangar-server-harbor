// Package agent runs on every machine that hosts Minecraft servers. It exposes a small,
// authenticated HTTP API of predefined operations (never arbitrary commands) which the panel
// calls. In standalone mode the panel embeds this same agent on a loopback port.
package agent

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

const Version = "0.1.0"

type Agent struct {
	Root   string // data root, e.g. /var/lib/minepanel
	Token  string // shared secret the panel presents as a bearer token
	docker *Docker

	mu       sync.Mutex
	states   map[string]*State
	installs map[string]*install
	prev     map[string]sample
	dirty    map[string]bool
	disk     map[string]diskCache
	host     hostMetrics

	// runningCheck replaces the Docker lookup in tests.
	runningCheck func(id string) (bool, error)
	// consoleSend replaces the server console in tests.
	consoleSend func(id, command string) (string, error)
	// mapRefreshed is when each server's map was last told to catch up.
	mapRefreshed map[string]time.Time
	// rosterCache holds parsed player files until they change; rosterSaved is when each
	// server was last asked to write its players to disk.
	rosterCache map[string]rosterCached
	rosterSaved map[string]time.Time
}

func New(root, token, dockerSocket string) (*Agent, error) {
	a := &Agent{
		Root: root, Token: token, docker: NewDocker(dockerSocket),
		states: map[string]*State{}, installs: map[string]*install{}, prev: map[string]sample{},
		dirty: map[string]bool{}, disk: map[string]diskCache{}, mapRefreshed: map[string]time.Time{},
	}
	for _, d := range []string{"servers", "backups", "meta"} {
		if err := os.MkdirAll(filepath.Join(root, d), 0o750); err != nil {
			return nil, err
		}
	}
	return a, nil
}

// Run starts the background collectors. It returns immediately.
func (a *Agent) Run() {
	go a.loop(5*time.Second, a.collectHost)
	go a.loop(5*time.Second, a.collectServers)
	go a.loop(20*time.Second, a.collectPlayers)
}

func (a *Agent) loop(every time.Duration, fn func()) {
	for {
		func() {
			defer func() {
				if r := recover(); r != nil {
					log.Printf("agent: collector panic: %v", r)
				}
			}()
			fn()
		}()
		time.Sleep(every)
	}
}

var idPattern = regexp.MustCompile(`^[a-f0-9]{8}$`)

func (a *Agent) dataDir(id string) string   { return filepath.Join(a.Root, "servers", id) }
func (a *Agent) backupDir(id string) string { return filepath.Join(a.Root, "backups", id) }
func (a *Agent) metaPath(id, kind string) string {
	return filepath.Join(a.Root, "meta", id+"."+kind+".json")
}
func containerName(id string) string { return "minepanel-" + id }

func (a *Agent) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/info", a.handleInfo)
	mux.HandleFunc("GET /v1/servers", a.handleList)
	s := "/v1/servers/{id}"
	mux.HandleFunc("PUT "+s, a.handlePutServer)
	mux.HandleFunc("DELETE "+s, a.handleDeleteServer)
	mux.HandleFunc("POST "+s+"/power", a.handlePower)
	mux.HandleFunc("GET "+s+"/console", a.handleConsole)
	mux.HandleFunc("POST "+s+"/command", a.handleCommand)
	mux.HandleFunc("GET "+s+"/files", a.handleFileList)
	mux.HandleFunc("GET "+s+"/files/search", a.handleFileSearch)
	mux.HandleFunc("GET "+s+"/files/content", a.handleFileRead)
	mux.HandleFunc("PUT "+s+"/files/content", a.handleFileWrite)
	mux.HandleFunc("GET "+s+"/files/download", a.handleFileDownload)
	mux.HandleFunc("POST "+s+"/files/upload", a.handleFileUpload)
	mux.HandleFunc("POST "+s+"/files/mkdir", a.handleFileMkdir)
	mux.HandleFunc("POST "+s+"/files/rename", a.handleFileRename)
	mux.HandleFunc("POST "+s+"/files/delete", a.handleFileDelete)
	mux.HandleFunc("POST "+s+"/files/unzip", a.handleFileUnzip)
	mux.HandleFunc("GET "+s+"/properties", a.handlePropsGet)
	mux.HandleFunc("PUT "+s+"/properties", a.handlePropsPut)
	mux.HandleFunc("GET "+s+"/players", a.handlePlayersGet)
	mux.HandleFunc("POST "+s+"/players", a.handlePlayersAction)
	mux.HandleFunc("GET "+s+"/roster", a.handleRoster)
	mux.HandleFunc("GET "+s+"/roster/player", a.handleRosterPlayer)
	mux.HandleFunc("GET "+s+"/roster/history", a.handleRosterHistory)
	mux.HandleFunc("POST "+s+"/roster/action", a.handleRosterAction)
	mux.HandleFunc("GET "+s+"/addons", a.handleAddonsList)
	mux.HandleFunc("POST "+s+"/addons", a.handleAddonsInstall)
	mux.HandleFunc("POST "+s+"/addons/upload", a.handleAddonUpload)
	mux.HandleFunc("DELETE "+s+"/addons", a.handleAddonsRemove)
	mux.HandleFunc("GET "+s+"/worlds", a.handleWorldsList)
	mux.HandleFunc("POST "+s+"/worlds", a.handleWorldCreate)
	mux.HandleFunc("POST "+s+"/worlds/activate", a.handleWorldActivate)
	mux.HandleFunc("POST "+s+"/worlds/regenerate", a.handleWorldRegenerate)
	mux.HandleFunc("DELETE "+s+"/worlds", a.handleWorldDelete)
	mux.HandleFunc("GET "+s+"/map/status", a.handleMapStatus)
	mux.HandleFunc("POST "+s+"/map/accept", a.handleMapAccept)
	mux.HandleFunc("POST "+s+"/map/refresh", a.handleMapRefresh)
	mux.HandleFunc("GET "+s+"/map/files/{path...}", a.handleMapFile)
	mux.HandleFunc("GET "+s+"/backups", a.handleBackupList)
	mux.HandleFunc("POST "+s+"/backups", a.handleBackupCreate)
	mux.HandleFunc("DELETE "+s+"/backups", a.handleBackupDelete)
	mux.HandleFunc("POST "+s+"/backups/restore", a.handleBackupRestore)
	mux.HandleFunc("GET "+s+"/backups/download", a.handleBackupDownload)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if a.Token == "" || subtle.ConstantTimeCompare([]byte(got), []byte(a.Token)) != 1 {
			fail(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		if id := pathID(r.URL.Path); id != "" && !idPattern.MatchString(id) {
			fail(w, http.StatusBadRequest, "invalid server id")
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func pathID(p string) string {
	parts := strings.Split(strings.TrimPrefix(p, "/v1/servers/"), "/")
	if !strings.HasPrefix(p, "/v1/servers/") || len(parts) == 0 {
		return ""
	}
	return parts[0]
}

// ---- small HTTP helpers ----

func reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func ok(w http.ResponseWriter) { reply(w, http.StatusOK, map[string]bool{"ok": true}) }

func fail(w http.ResponseWriter, status int, msg string) {
	reply(w, status, map[string]string{"error": msg})
}

type userError struct {
	status int
	msg    string
}

func (e *userError) Error() string { return e.msg }
func bad(msg string) error         { return &userError{http.StatusBadRequest, msg} }
func conflict(msg string) error    { return &userError{http.StatusConflict, msg} }

func failErr(w http.ResponseWriter, err error) {
	var ue *userError
	switch {
	case errors.As(err, &ue):
		fail(w, ue.status, ue.msg)
	case errors.Is(err, os.ErrNotExist) || isNotFound(err):
		fail(w, http.StatusNotFound, "not found")
	default:
		log.Printf("agent: %v", err)
		fail(w, http.StatusInternalServerError, err.Error())
	}
}

func decode(r *http.Request, v any) error {
	if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 8<<20)).Decode(v); err != nil {
		return bad("invalid request body")
	}
	return nil
}

// own hands a path to the unprivileged user the Minecraft containers run as.
func own(path string) { _ = os.Chown(path, 1000, 1000) }

func ownTree(root string) {
	_ = filepath.WalkDir(root, func(p string, _ os.DirEntry, err error) error {
		if err == nil {
			_ = os.Lchown(p, 1000, 1000)
		}
		return nil
	})
}
