package panel

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httputil"
	"net/url"
	"regexp"
	"strings"
	"time"
)

type serverRow struct {
	ID, Name, Description, NodeID, Software, Version, Java string
	Port, RamMB, CPULimit, DiskMB, MaxPlayers              int
	AutoRestart, StartOnBoot                               bool
	Env                                                    map[string]string
	CreatedAt                                              time.Time
}

const serverColumns = `id, name, description, node_id, software, version, java, port, ram_mb, cpu_limit, disk_mb, max_players, auto_restart, start_on_boot, env, created_at`

func scanServer(s interface{ Scan(...any) error }) (*serverRow, error) {
	var v serverRow
	var env []byte
	err := s.Scan(&v.ID, &v.Name, &v.Description, &v.NodeID, &v.Software, &v.Version, &v.Java, &v.Port, &v.RamMB,
		&v.CPULimit, &v.DiskMB, &v.MaxPlayers, &v.AutoRestart, &v.StartOnBoot, &env, &v.CreatedAt)
	v.Env = map[string]string{}
	_ = json.Unmarshal(env, &v.Env)
	return &v, err
}

var serverIDPattern = regexp.MustCompile(`^[a-f0-9]{8}$`)

func (a *App) loadServer(ctx context.Context, id string) (*serverRow, error) {
	if !serverIDPattern.MatchString(id) {
		return nil, sql.ErrNoRows
	}
	return scanServer(a.db.QueryRowContext(ctx, `SELECT `+serverColumns+` FROM servers WHERE id = $1`, id))
}

// access loads a server and checks the user holds the permission ("" = any access at all).
func (a *App) access(w http.ResponseWriter, r *http.Request, u *User, permission string) (*serverRow, *nodeRow, bool) {
	s, err := a.loadServer(r.Context(), r.PathValue("id"))
	if err != nil || u.permissionsFor(s.ID) == nil {
		// Same answer for "missing" and "not yours", so server IDs can't be probed.
		fail(w, http.StatusNotFound, "Server not found")
		return nil, nil, false
	}
	if permission != "" && !u.can(s.ID, permission) {
		fail(w, http.StatusForbidden, "You don't have permission to do that on this server")
		return nil, nil, false
	}
	n, err := a.loadNode(r.Context(), s.NodeID)
	if err != nil {
		failErr(w, err)
		return nil, nil, false
	}
	return s, n, true
}

func (a *App) serverJSON(s *serverRow, n *nodeRow, u *User, r *http.Request) map[string]any {
	l := a.liveNode(s.NodeID)
	status := "unknown"
	var stats any
	if st, found := l.servers[s.ID]; found && l.online {
		status = st.Status
		stats = st
	} else if l.online {
		status = "stopped"
	}
	return map[string]any{
		"id": s.ID, "name": s.Name, "description": s.Description, "nodeId": s.NodeID, "nodeName": n.Name,
		"software": s.Software, "version": s.Version, "port": s.Port,
		"address": fmt.Sprintf("%s:%d", a.nodeHost(n, r), s.Port),
		"ramMb":   s.RamMB, "cpuLimit": s.CPULimit, "diskMb": s.DiskMB, "maxPlayers": s.MaxPlayers, "java": s.Java,
		"autoRestart": s.AutoRestart, "startOnBoot": s.StartOnBoot, "env": s.Env, "createdAt": s.CreatedAt,
		"status": status, "stats": stats, "permissions": u.permissionsFor(s.ID),
	}
}

func (a *App) visibleServers(ctx context.Context, u *User) ([]*serverRow, map[string]*nodeRow, error) {
	nodes, err := a.loadNodes(ctx)
	if err != nil {
		return nil, nil, err
	}
	byID := map[string]*nodeRow{}
	for _, n := range nodes {
		byID[n.ID] = n
	}
	rows, err := a.db.QueryContext(ctx, `SELECT `+serverColumns+` FROM servers ORDER BY created_at DESC`)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	var out []*serverRow
	for rows.Next() {
		s, err := scanServer(rows)
		if err != nil {
			return nil, nil, err
		}
		if u.permissionsFor(s.ID) != nil && byID[s.NodeID] != nil {
			out = append(out, s)
		}
	}
	return out, byID, rows.Err()
}

func (a *App) handleServersList(w http.ResponseWriter, r *http.Request, u *User) {
	servers, nodes, err := a.visibleServers(r.Context(), u)
	if err != nil {
		failErr(w, err)
		return
	}
	out := []map[string]any{}
	for _, s := range servers {
		out = append(out, a.serverJSON(s, nodes[s.NodeID], u, r))
	}
	reply(w, http.StatusOK, out)
}

func (a *App) handleServerGet(w http.ResponseWriter, r *http.Request, u *User) {
	s, n, found := a.access(w, r, u, "")
	if !found {
		return
	}
	reply(w, http.StatusOK, a.serverJSON(s, n, u, r))
}

var softwareSet = map[string]bool{"vanilla": true, "paper": true, "purpur": true, "spigot": true, "fabric": true, "forge": true, "neoforge": true, "quilt": true}
var versionPattern = regexp.MustCompile(`^[0-9A-Za-z][0-9A-Za-z._-]{0,31}$`)

func validateResources(name string, ram, cpu, disk, port, players int) error {
	switch {
	case len(strings.TrimSpace(name)) < 2 || len(name) > 48:
		return errf(http.StatusBadRequest, "Server names are 2 to 48 characters")
	case ram < 1024:
		return errf(http.StatusBadRequest, "A server needs at least 1024 MB of memory")
	case cpu < 25 || cpu > 12800:
		return errf(http.StatusBadRequest, "CPU limit must be between 25% and 12800%")
	case disk < 1024:
		return errf(http.StatusBadRequest, "Disk allowance must be at least 1 GB")
	case port < 1024 || port > 65535:
		return errf(http.StatusBadRequest, "Ports must be between 1024 and 65535")
	case players < 1 || players > 100000:
		return errf(http.StatusBadRequest, "Maximum players must be at least 1")
	}
	return nil
}

// checkCapacity refuses to allocate more memory than the node physically has.
func (a *App) checkCapacity(ctx context.Context, n *nodeRow, ramMB int, excludeID string) error {
	l := a.liveNode(n.ID)
	if !l.online {
		return errf(http.StatusConflict, "Node "+n.Name+" is offline")
	}
	var allocated int
	if err := a.db.QueryRowContext(ctx, `SELECT coalesce(sum(ram_mb),0) FROM servers WHERE node_id = $1 AND id <> $2`,
		n.ID, excludeID).Scan(&allocated); err != nil {
		return err
	}
	totalMB := int(l.info.MemTotal / 1024 / 1024)
	if allocated+ramMB > totalMB {
		return errf(http.StatusConflict, fmt.Sprintf("Not enough memory on %s: %d MB of %d MB is already allocated", n.Name, allocated, totalMB))
	}
	return nil
}

func (s *serverRow) spec(props map[string]string) map[string]any {
	return map[string]any{
		"software": s.Software, "version": s.Version, "java": s.Java, "port": s.Port, "ramMb": s.RamMB,
		"cpuLimit": s.CPULimit, "env": s.Env, "autoRestart": s.AutoRestart, "startOnBoot": s.StartOnBoot, "properties": props,
	}
}

func (a *App) handleServersCreate(w http.ResponseWriter, r *http.Request, u *User) {
	var in struct {
		Name, Description, NodeID, Software, Version string
		RamMB                                        int  `json:"ramMb"`
		CPULimit                                     int  `json:"cpuLimit"`
		DiskMB                                       int  `json:"diskMb"`
		Port                                         *int `json:"port"`
		MaxPlayers                                   int  `json:"maxPlayers"`
		AcceptEula                                   bool `json:"acceptEula"`
		Properties                                   map[string]string
	}
	if !decode(w, r, &in) {
		return
	}
	ctx := r.Context()
	if !in.AcceptEula {
		fail(w, http.StatusBadRequest, "You must accept the Minecraft EULA to create a server")
		return
	}
	if !softwareSet[in.Software] || !versionPattern.MatchString(in.Version) {
		fail(w, http.StatusBadRequest, "Choose a supported server software and version")
		return
	}
	port := 25565
	if in.Port != nil {
		port = *in.Port
	}
	if err := validateResources(in.Name, in.RamMB, in.CPULimit, in.DiskMB, port, in.MaxPlayers); err != nil {
		failErr(w, err)
		return
	}
	n, err := a.loadNode(ctx, in.NodeID)
	if err != nil {
		fail(w, http.StatusBadRequest, "Choose a node for this server")
		return
	}
	if n.Maintenance {
		fail(w, http.StatusConflict, "That node is in maintenance mode")
		return
	}
	if err := a.checkCapacity(ctx, n, in.RamMB, ""); err != nil {
		failErr(w, err)
		return
	}
	used := map[int]bool{}
	rows, err := a.db.QueryContext(ctx, `SELECT port FROM servers WHERE node_id = $1`, n.ID)
	if err != nil {
		failErr(w, err)
		return
	}
	for rows.Next() {
		var p int
		_ = rows.Scan(&p)
		used[p] = true
	}
	rows.Close()
	if in.Port == nil {
		for used[port] && port < 65535 {
			port++
		}
	} else if used[port] {
		fail(w, http.StatusConflict, fmt.Sprintf("Port %d is already used by another server on this node", port))
		return
	}
	s := &serverRow{
		ID: randomHex(4), Name: strings.TrimSpace(in.Name), Description: strings.TrimSpace(in.Description), NodeID: n.ID,
		Software: in.Software, Version: in.Version, Java: javaFor(in.Version), Port: port, RamMB: in.RamMB,
		CPULimit: in.CPULimit, DiskMB: in.DiskMB, MaxPlayers: in.MaxPlayers, AutoRestart: true, StartOnBoot: true,
		Env: map[string]string{}, CreatedAt: time.Now(),
	}
	if len(s.Description) > 200 {
		s.Description = s.Description[:200]
	}
	if _, err := a.db.ExecContext(ctx, `INSERT INTO servers (id, name, description, node_id, software, version, java, port, ram_mb, cpu_limit, disk_mb, max_players)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, s.ID, s.Name, s.Description, s.NodeID, s.Software, s.Version, s.Java,
		s.Port, s.RamMB, s.CPULimit, s.DiskMB, s.MaxPlayers); err != nil {
		failErr(w, err)
		return
	}
	props := initialServerProperties(in.Properties, s.MaxPlayers)
	if err := a.agentCall(ctx, n, "PUT", "/v1/servers/"+s.ID, s.spec(props), nil); err != nil {
		_, _ = a.db.ExecContext(ctx, `DELETE FROM servers WHERE id = $1`, s.ID)
		failErr(w, err)
		return
	}
	a.audit(u.Username, "server.create", s.Name, s.Software+" "+s.Version, clientIP(r))
	out := a.serverJSON(s, n, u, r)
	out["status"] = "installing"
	reply(w, http.StatusOK, out)
}

// Only game settings chosen during creation may seed server.properties.
func initialServerProperties(input map[string]string, maxPlayers int) map[string]string {
	props := map[string]string{}
	for _, k := range []string{"motd", "level-seed", "gamemode", "difficulty", "pvp", "online-mode", "view-distance", "simulation-distance", "white-list"} {
		if v, found := input[k]; found {
			props[k] = v
		}
	}
	props["max-players"] = fmt.Sprint(maxPlayers)
	return props
}

func (a *App) handleServerUpdate(w http.ResponseWriter, r *http.Request, u *User) {
	s, n, found := a.access(w, r, u, "settings")
	if !found {
		return
	}
	var in struct {
		Name, Description, Version, Java *string
		RamMB                            *int               `json:"ramMb"`
		CPULimit                         *int               `json:"cpuLimit"`
		DiskMB                           *int               `json:"diskMb"`
		Port                             *int               `json:"port"`
		AutoRestart                      *bool              `json:"autoRestart"`
		StartOnBoot                      *bool              `json:"startOnBoot"`
		Env                              *map[string]string `json:"env"`
	}
	if !decode(w, r, &in) {
		return
	}
	ctx := r.Context()
	// Resource limits are infrastructure decisions, so only staff may change them.
	staff := u.Role != "user"
	if in.Name != nil {
		s.Name = strings.TrimSpace(*in.Name)
	}
	if in.Description != nil && len(*in.Description) <= 200 {
		s.Description = strings.TrimSpace(*in.Description)
	}
	if in.Version != nil {
		if !versionPattern.MatchString(*in.Version) {
			fail(w, http.StatusBadRequest, "Invalid Minecraft version")
			return
		}
		s.Version = *in.Version
	}
	if in.Java != nil {
		if !map[string]bool{"8": true, "11": true, "17": true, "21": true, "25": true}[*in.Java] {
			fail(w, http.StatusBadRequest, "Unsupported Java version")
			return
		}
		s.Java = *in.Java
	}
	if in.AutoRestart != nil {
		s.AutoRestart = *in.AutoRestart
	}
	if in.StartOnBoot != nil {
		s.StartOnBoot = *in.StartOnBoot
	}
	if in.Env != nil {
		s.Env = *in.Env
	}
	if staff {
		if in.RamMB != nil {
			s.RamMB = *in.RamMB
		}
		if in.CPULimit != nil {
			s.CPULimit = *in.CPULimit
		}
		if in.DiskMB != nil {
			s.DiskMB = *in.DiskMB
		}
		if in.Port != nil {
			s.Port = *in.Port
		}
	}
	if err := validateResources(s.Name, s.RamMB, s.CPULimit, s.DiskMB, s.Port, s.MaxPlayers); err != nil {
		failErr(w, err)
		return
	}
	if err := a.checkCapacity(ctx, n, s.RamMB, s.ID); err != nil {
		failErr(w, err)
		return
	}
	var clash int
	_ = a.db.QueryRowContext(ctx, `SELECT count(*) FROM servers WHERE node_id=$1 AND port=$2 AND id<>$3`, s.NodeID, s.Port, s.ID).Scan(&clash)
	if clash > 0 {
		fail(w, http.StatusConflict, fmt.Sprintf("Port %d is already used by another server on this node", s.Port))
		return
	}
	// The agent validates the spec (including environment variables) before anything is saved.
	if err := a.agentCall(ctx, n, "PUT", "/v1/servers/"+s.ID, s.spec(nil), nil); err != nil {
		failErr(w, err)
		return
	}
	env, _ := json.Marshal(s.Env)
	if _, err := a.db.ExecContext(ctx, `UPDATE servers SET name=$1, description=$2, version=$3, java=$4, port=$5, ram_mb=$6,
		cpu_limit=$7, disk_mb=$8, auto_restart=$9, start_on_boot=$10, env=$11 WHERE id=$12`, s.Name, s.Description, s.Version, s.Java,
		s.Port, s.RamMB, s.CPULimit, s.DiskMB, s.AutoRestart, s.StartOnBoot, env, s.ID); err != nil {
		failErr(w, err)
		return
	}
	a.audit(u.Username, "server.update", s.Name, "", clientIP(r))
	reply(w, http.StatusOK, a.serverJSON(s, n, u, r))
}

func (a *App) handleServerDelete(w http.ResponseWriter, r *http.Request, u *User) {
	s, n, found := a.access(w, r, u, "")
	if !found {
		return
	}
	if err := a.agentCall(r.Context(), n, "DELETE", "/v1/servers/"+s.ID, nil, nil); err != nil {
		var ae *apiError
		if !errors.As(err, &ae) || ae.status != http.StatusNotFound {
			failErr(w, err)
			return
		}
	}
	if _, err := a.db.ExecContext(r.Context(), `DELETE FROM servers WHERE id = $1`, s.ID); err != nil {
		failErr(w, err)
		return
	}
	a.audit(u.Username, "server.delete", s.Name, "", clientIP(r))
	okJSON(w)
}

func (a *App) handleServerPower(w http.ResponseWriter, r *http.Request, u *User) {
	s, n, found := a.access(w, r, u, "power")
	if !found {
		return
	}
	var in struct{ Action string }
	if !decode(w, r, &in) {
		return
	}
	if in.Action != "start" && in.Action != "stop" && in.Action != "restart" && in.Action != "kill" {
		fail(w, http.StatusBadRequest, "Unknown action")
		return
	}
	if n.Maintenance && (in.Action == "start" || in.Action == "restart") {
		fail(w, http.StatusConflict, "This server's node is in maintenance mode")
		return
	}
	if err := a.agentCall(r.Context(), n, "POST", "/v1/servers/"+s.ID+"/power", map[string]string{"action": in.Action}, nil); err != nil {
		failErr(w, err)
		return
	}
	a.audit(u.Username, "server."+in.Action, s.Name, "", clientIP(r))
	okJSON(w)
}

// proxyRule maps an agent endpoint to the permission it needs and the audit entry it leaves.
type proxyRule struct {
	method, path, permission, audit string
}

var proxyRules = []proxyRule{
	{"GET", "console", "console", ""},
	{"POST", "command", "console", "console.command"},
	{"GET", "files", "files", ""},
	{"GET", "files/search", "files", ""},
	{"GET", "files/content", "files", ""},
	{"GET", "files/download", "files", ""},
	{"PUT", "files/content", "files", "files.write"},
	{"POST", "files/upload", "files", "files.upload"},
	{"POST", "files/mkdir", "files", ""},
	{"POST", "files/rename", "files", ""},
	{"POST", "files/delete", "files", "files.delete"},
	{"POST", "files/unzip", "files", ""},
	{"GET", "properties", "settings", ""},
	{"PUT", "properties", "settings", "properties.update"},
	{"GET", "players", "players", ""},
	{"POST", "players", "players", "player.action"},
	{"GET", "roster", "players", ""},
	{"GET", "roster/player", "players", ""},
	{"POST", "roster/action", "players", "player.manage"},
	{"GET", "backups", "backups", ""},
	{"GET", "backups/download", "backups", ""},
	{"POST", "backups", "backups", "backup.create"},
	{"POST", "backups/restore", "backups", "backup.restore"},
	{"DELETE", "backups", "backups", "backup.delete"},
	{"GET", "worlds", "worlds", ""},
	{"POST", "worlds", "worlds", "world.create"},
	{"POST", "worlds/activate", "worlds", "world.switch"},
	{"POST", "worlds/regenerate", "worlds", "world.regenerate"},
	{"DELETE", "worlds", "worlds", "world.delete"},
	{"GET", "map/status", "worlds", ""},
	{"POST", "map/accept", "worlds", "map.enable"},
	{"POST", "map/refresh", "worlds", ""},
	{"POST", "addons/upload", "", ""},
	{"GET", "addons", "", ""},
	{"DELETE", "addons", "", ""},
}

var (
	playerAction = regexp.MustCompile(`^[a-z][a-z-]{1,23}$`)
	auditName    = regexp.MustCompile(`^[A-Za-z0-9_.]{2,32}$`)
)

func addonPermission(kind string) string {
	if kind == "mod" {
		return "mods"
	}
	return "plugins"
}

func (a *App) handleServerProxy(w http.ResponseWriter, r *http.Request, u *User) {
	rest := r.PathValue("rest")
	var rule *proxyRule
	for i := range proxyRules {
		if proxyRules[i].method == r.Method && proxyRules[i].path == rest {
			rule = &proxyRules[i]
		}
	}
	if rule == nil {
		fail(w, http.StatusNotFound, "Not found")
		return
	}
	permission, auditAction := rule.permission, rule.audit
	if rest == "addons" || rest == "addons/upload" {
		permission = addonPermission(r.URL.Query().Get("kind"))
		if rest == "addons/upload" {
			auditAction = strings.TrimSuffix(permission, "s") + ".upload"
		}
		if r.Method == http.MethodDelete {
			auditAction = strings.TrimSuffix(permission, "s") + ".remove"
		}
	}
	auditDetail := r.URL.Query().Get("file") + r.URL.Query().Get("name")
	if r.Method == http.MethodPost && (rest == "players" || rest == "roster/action") {
		// Record which player was changed and how, so it shows in Activity and in that player's history.
		if do := r.URL.Query().Get("do"); playerAction.MatchString(do) {
			auditAction = "player." + do
		}
		if name := r.URL.Query().Get("name"); !auditName.MatchString(name) {
			auditDetail = ""
		}
	}
	s, n, found := a.access(w, r, u, permission)
	if !found {
		return
	}
	if rest == "console" {
		// A WebSocket carries the session cookie automatically, so insist it comes from this site.
		origin, err := url.Parse(r.Header.Get("Origin"))
		if err != nil || origin.Host != r.Host {
			fail(w, http.StatusForbidden, "cross-site console connections are not allowed")
			return
		}
	}
	if n.URL == "" {
		fail(w, http.StatusBadGateway, "This node's agent has not connected yet")
		return
	}
	target, err := url.Parse(n.URL)
	if err != nil {
		failErr(w, err)
		return
	}
	if auditAction != "" {
		a.audit(u.Username, auditAction, s.Name, auditDetail, clientIP(r))
	}
	proxy := &httputil.ReverseProxy{
		Transport: transportFor(n),
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(target)
			pr.Out.URL.Path = "/v1/servers/" + s.ID + "/" + rest
			pr.Out.URL.RawPath = ""
			pr.Out.Header.Del("Cookie")
			pr.Out.Header.Set("Authorization", "Bearer "+n.Secret)
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) {
			fail(w, http.StatusBadGateway, "Node "+n.Name+" is not reachable right now")
		},
	}
	proxy.ServeHTTP(w, r)
}

// javaFor mirrors javaFor in src/lib/format.ts.
func javaFor(version string) string {
	var major, minor, patch int
	_, _ = fmt.Sscanf(version, "%d.%d.%d", &major, &minor, &patch)
	switch {
	case major != 1:
		return "25"
	case minor >= 21 || (minor == 20 && patch >= 5):
		return "21"
	case minor >= 17:
		return "17"
	}
	return "8"
}
