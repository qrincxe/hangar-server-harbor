// Package panel is the MinePanel control plane: authentication, permissions, the REST API
// the web UI uses, and the bookkeeping in PostgreSQL. All work on Minecraft servers is
// delegated to node agents (internal/agent) through authenticated calls.
package panel

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const Version = "0.1.0"

type Config struct {
	DatabaseURL   string
	Listen        string
	DataDir       string
	AssetsDir     string
	SetupToken    string
	HangarToken   string
	CurseForgeKey string
	PublicHost    string // address players use; defaults to the host the panel is opened on
	PanelURL      string // public URL of the panel, used in node install commands
}

func ConfigFromEnv() Config {
	get := func(k, def string) string {
		if v := strings.TrimSpace(os.Getenv(k)); v != "" {
			return v
		}
		return def
	}
	return Config{
		DatabaseURL:   get("DATABASE_URL", ""),
		Listen:        get("LISTEN", ":8080"),
		DataDir:       get("DATA_DIR", "/var/lib/minepanel"),
		AssetsDir:     get("ASSETS_DIR", "/opt/minepanel/assets"),
		SetupToken:    get("SETUP_TOKEN", ""),
		HangarToken:   get("HANGAR_API_TOKEN", ""),
		CurseForgeKey: get("CURSEFORGE_API_KEY", ""),
		PublicHost:    get("PUBLIC_HOST", ""),
		PanelURL:      strings.TrimRight(get("PANEL_URL", ""), "/"),
	}
}

type App struct {
	cfg Config
	db  *sql.DB

	mu      sync.RWMutex
	nodes   map[string]*nodeLive
	history []MetricPoint

	limiter  *limiter
	hangar   hangarAuth
	versions versionCache

	mapMu       sync.Mutex
	mapSessions map[string]*mapSession
}

func New(cfg Config, db *sql.DB) *App {
	return &App{cfg: cfg, db: db, nodes: map[string]*nodeLive{}, limiter: newLimiter()}
}

func (a *App) Handler() http.Handler {
	mux := http.NewServeMux()
	api := func(pattern string, h http.HandlerFunc) {
		method, path, _ := strings.Cut(pattern, " ")
		mux.HandleFunc(method+" /api/v1"+path, h)
	}
	admin := func(h authed) http.HandlerFunc { return a.auth(h, "admin") }
	staff := func(h authed) http.HandlerFunc { return a.auth(h, "admin", "operator") }
	anyone := func(h authed) http.HandlerFunc { return a.auth(h) }

	api("GET /status", a.handleStatus)
	api("POST /setup", a.handleSetup)
	api("POST /auth/login", a.handleLogin)
	api("POST /auth/logout", a.handleLogout)
	api("POST /auth/password", anyone(a.handleChangePassword))
	api("POST /agent/register", a.handleAgentRegister)

	api("GET /dashboard", anyone(a.handleDashboard))
	api("GET /versions", anyone(a.handleVersions))
	api("GET /audit", staff(a.handleAudit))

	api("GET /users", admin(a.handleUsersList))
	api("POST /users", admin(a.handleUsersCreate))
	api("PATCH /users/{id}", admin(a.handleUsersUpdate))
	api("DELETE /users/{id}", admin(a.handleUsersDelete))

	api("GET /nodes", staff(a.handleNodesList))
	api("POST /nodes", admin(a.handleNodesCreate))
	api("POST /nodes/{id}/token", admin(a.handleNodesToken))
	api("PATCH /nodes/{id}", admin(a.handleNodesUpdate))
	api("DELETE /nodes/{id}", admin(a.handleNodesDelete))

	api("GET /servers", anyone(a.handleServersList))
	api("POST /servers", staff(a.handleServersCreate))
	api("GET /servers/{id}", anyone(a.handleServerGet))
	api("PATCH /servers/{id}", anyone(a.handleServerUpdate))
	api("DELETE /servers/{id}", staff(a.handleServerDelete))
	api("POST /servers/{id}/power", anyone(a.handleServerPower))
	api("GET /servers/{id}/marketplace/search", anyone(a.handleMarketSearch))
	api("GET /servers/{id}/marketplace/versions", anyone(a.handleMarketVersions))
	api("GET /servers/{id}/marketplace/icon", anyone(a.handleMarketIcon))
	api("GET /servers/{id}/addons/updates", anyone(a.handleAddonUpdates))
	api("POST /servers/{id}/addons", anyone(a.handleAddonInstall))
	api("GET /servers/{id}/schedules", anyone(a.handleSchedulesList))
	api("POST /servers/{id}/schedules", anyone(a.handleSchedulesCreate))
	api("PATCH /servers/{id}/schedules/{sid}", anyone(a.handleSchedulesUpdate))
	api("DELETE /servers/{id}/schedules/{sid}", anyone(a.handleSchedulesDelete))
	api("POST /servers/{id}/map/session", anyone(a.handleMapSession))
	api("GET /servers/{id}/roster/history", anyone(a.handlePlayerHistory))
	// The map viewer is opened with a short-lived link instead of the login cookie: see mapview.go.
	api("GET /map/{token}/{path...}", a.handleMapFile)
	// Everything else under a server is checked for permission, then passed to its node.
	mux.HandleFunc("/api/v1/servers/{id}/{rest...}", anyone(a.handleServerProxy))

	mux.HandleFunc("GET /install-agent.sh", a.handleAsset("install-agent.sh", "text/x-shellscript"))
	mux.HandleFunc("GET /downloads/{file}", func(w http.ResponseWriter, r *http.Request) {
		file := r.PathValue("file")
		if file != "minepanel-agent-linux-amd64" && file != "minepanel-agent-linux-arm64" {
			http.NotFound(w, r)
			return
		}
		a.handleAsset(file, "application/octet-stream")(w, r)
	})
	mux.HandleFunc("GET /api/v1/health", func(w http.ResponseWriter, r *http.Request) {
		if err := a.db.PingContext(r.Context()); err != nil {
			fail(w, http.StatusServiceUnavailable, "database unavailable")
			return
		}
		okJSON(w)
	})

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "same-origin")
		// CSRF: browsers cannot add this header to a cross-site request without a CORS
		// preflight, which this API never grants. The agent registration call is token-based.
		if r.Method != http.MethodGet && r.Method != http.MethodHead && strings.HasPrefix(r.URL.Path, "/api/") &&
			r.URL.Path != "/api/v1/agent/register" && r.Header.Get("X-Requested-With") != "MinePanel" {
			fail(w, http.StatusForbidden, "missing request header")
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func (a *App) handleAsset(name, contentType string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", contentType)
		http.ServeFile(w, r, filepath.Join(a.cfg.AssetsDir, name))
	}
}

// Run starts background work: node polling and the schedule runner.
func (a *App) Run(ctx context.Context) {
	go a.every(ctx, 5*time.Second, a.pollNodes)
	go a.every(ctx, 20*time.Second, a.runSchedules)
	go a.every(ctx, time.Hour, func() {
		_, _ = a.db.Exec(`DELETE FROM sessions WHERE expires_at < now()`)
		_, _ = a.db.Exec(`DELETE FROM node_tokens WHERE expires_at < now() - interval '1 day'`)
		_, _ = a.db.Exec(`DELETE FROM audit WHERE at < now() - interval '180 days'`)
	})
}

func (a *App) every(ctx context.Context, d time.Duration, fn func()) {
	for {
		func() {
			defer func() {
				if r := recover(); r != nil {
					log.Printf("panel: background task panic: %v", r)
				}
			}()
			fn()
		}()
		select {
		case <-ctx.Done():
			return
		case <-time.After(d):
		}
	}
}

// ---- helpers ----

func reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func okJSON(w http.ResponseWriter) { reply(w, http.StatusOK, map[string]bool{"ok": true}) }

func fail(w http.ResponseWriter, status int, msg string) {
	reply(w, status, map[string]string{"error": msg})
}

type apiError struct {
	status int
	msg    string
}

func (e *apiError) Error() string { return e.msg }
func errf(status int, msg string) error {
	return &apiError{status, msg}
}

func failErr(w http.ResponseWriter, err error) {
	var ae *apiError
	switch {
	case errors.As(err, &ae):
		fail(w, ae.status, ae.msg)
	case errors.Is(err, sql.ErrNoRows):
		fail(w, http.StatusNotFound, "Not found")
	default:
		log.Printf("panel: %v", err)
		fail(w, http.StatusInternalServerError, "Something went wrong on the panel. Check its logs.")
	}
}

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(v); err != nil {
		fail(w, http.StatusBadRequest, "Invalid request")
		return false
	}
	return true
}

func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

func hashToken(t string) string {
	sum := sha256.Sum256([]byte(t))
	return hex.EncodeToString(sum[:])
}

// clientIP trusts X-Forwarded-For because the panel only listens behind the bundled proxy.
func clientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		first, _, _ := strings.Cut(xff, ",")
		if ip := net.ParseIP(strings.TrimSpace(first)); ip != nil {
			return ip.String()
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func isHTTPS(r *http.Request) bool {
	return r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https"
}

type limiter struct {
	mu   sync.Mutex
	hits map[string][]time.Time
}

func newLimiter() *limiter { return &limiter{hits: map[string][]time.Time{}} }

// allow reports whether key may act again: at most max times per window.
func (l *limiter) allow(key string, max int, window time.Duration) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	cutoff := time.Now().Add(-window)
	kept := l.hits[key][:0]
	for _, t := range l.hits[key] {
		if t.After(cutoff) {
			kept = append(kept, t)
		}
	}
	if len(kept) >= max {
		l.hits[key] = kept
		return false
	}
	l.hits[key] = append(kept, time.Now())
	if len(l.hits) > 10000 {
		l.hits = map[string][]time.Time{}
	}
	return true
}

func (a *App) audit(username, action, target, detail, ip string) {
	if _, err := a.db.Exec(`INSERT INTO audit (username, action, target, detail, ip) VALUES ($1,$2,$3,$4,$5)`,
		username, action, target, detail, ip); err != nil {
		log.Printf("panel: audit: %v", err)
	}
}

type AuditEntry struct {
	ID       int64     `json:"id"`
	At       time.Time `json:"at"`
	Username string    `json:"username"`
	Action   string    `json:"action"`
	Target   string    `json:"target"`
	Detail   string    `json:"detail"`
}

func (a *App) auditList(ctx context.Context, limit int, serverNames []string) ([]AuditEntry, error) {
	rows, err := a.db.QueryContext(ctx, `SELECT id, at, username, action, target, detail FROM audit ORDER BY id DESC LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AuditEntry{}
	for rows.Next() {
		var e AuditEntry
		if err := rows.Scan(&e.ID, &e.At, &e.Username, &e.Action, &e.Target, &e.Detail); err != nil {
			return nil, err
		}
		if serverNames != nil {
			visible := false
			for _, n := range serverNames {
				visible = visible || n == e.Target
			}
			if !visible {
				continue
			}
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func (a *App) handleAudit(w http.ResponseWriter, r *http.Request, _ *User) {
	list, err := a.auditList(r.Context(), 300, nil)
	if err != nil {
		failErr(w, err)
		return
	}
	reply(w, http.StatusOK, list)
}
