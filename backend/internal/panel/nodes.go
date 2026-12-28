package panel

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

type nodeRow struct {
	ID, Name, Location, Host, URL, Secret, Fingerprint string
	IsLocal, Maintenance                               bool
	LastSeen                                           sql.NullTime
}

type hostInfo struct {
	OS           string  `json:"os"`
	AgentVersion string  `json:"agentVersion"`
	CPUCores     int     `json:"cpuCores"`
	CPUPercent   float64 `json:"cpuPercent"`
	MemTotal     uint64  `json:"memTotal"`
	MemUsed      uint64  `json:"memUsed"`
	DiskTotal    uint64  `json:"diskTotal"`
	DiskUsed     uint64  `json:"diskUsed"`
	NetRx        float64 `json:"netRx"`
	NetTx        float64 `json:"netTx"`
}

type ServerState struct {
	Status         string   `json:"-"`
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

func (s *ServerState) UnmarshalJSON(b []byte) error {
	type plain ServerState
	aux := struct {
		Status string `json:"status"`
		*plain
	}{plain: (*plain)(s)}
	if err := json.Unmarshal(b, &aux); err != nil {
		return err
	}
	s.Status = aux.Status
	if s.Players == nil {
		s.Players = []string{}
	}
	return nil
}

// nodeLive is what the poller last learned about a node.
type nodeLive struct {
	online  bool
	info    hostInfo
	servers map[string]ServerState
}

type MetricPoint struct {
	T   int64   `json:"t"`
	CPU float64 `json:"cpu"`
	Mem float64 `json:"mem"`
	Rx  float64 `json:"rx"`
	Tx  float64 `json:"tx"`
}

const nodeColumns = `id, name, location, host, url, secret, fingerprint, is_local, maintenance, last_seen`

func scanNode(s interface{ Scan(...any) error }) (*nodeRow, error) {
	var n nodeRow
	err := s.Scan(&n.ID, &n.Name, &n.Location, &n.Host, &n.URL, &n.Secret, &n.Fingerprint, &n.IsLocal, &n.Maintenance, &n.LastSeen)
	return &n, err
}

func (a *App) loadNodes(ctx context.Context) ([]*nodeRow, error) {
	rows, err := a.db.QueryContext(ctx, `SELECT `+nodeColumns+` FROM nodes ORDER BY is_local DESC, created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*nodeRow
	for rows.Next() {
		n, err := scanNode(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

func (a *App) loadNode(ctx context.Context, id string) (*nodeRow, error) {
	return scanNode(a.db.QueryRowContext(ctx, `SELECT `+nodeColumns+` FROM nodes WHERE id = $1`, id))
}

// RegisterLocal records the agent embedded in this panel process as the built-in node.
func (a *App) RegisterLocal(ctx context.Context, url, secret string) error {
	_, err := a.db.ExecContext(ctx, `INSERT INTO nodes (name, url, secret, is_local) VALUES ('This server', $1, $2, true)
		ON CONFLICT (is_local) WHERE is_local DO UPDATE SET url = $1, secret = $2`, url, secret)
	return err
}

var (
	transportsMu sync.Mutex
	transports   = map[string]*http.Transport{}
)

// transportFor returns a transport that only trusts the certificate the agent presented when
// it registered (pinned by SHA-256 fingerprint). The local agent is plain HTTP on loopback.
func transportFor(n *nodeRow) *http.Transport {
	transportsMu.Lock()
	defer transportsMu.Unlock()
	key := n.ID + n.Fingerprint
	if t := transports[key]; t != nil {
		return t
	}
	t := &http.Transport{
		DialContext:         (&net.Dialer{Timeout: 5 * time.Second}).DialContext,
		TLSHandshakeTimeout: 5 * time.Second,
		MaxIdleConnsPerHost: 8,
		IdleConnTimeout:     60 * time.Second,
	}
	if !n.IsLocal {
		want := n.Fingerprint
		t.TLSClientConfig = &tls.Config{
			MinVersion:         tls.VersionTLS12,
			InsecureSkipVerify: true, // replaced by the pin check below
			VerifyPeerCertificate: func(raw [][]byte, _ [][]*x509.Certificate) error {
				if len(raw) == 0 {
					return errors.New("agent presented no certificate")
				}
				sum := sha256.Sum256(raw[0])
				if want == "" || hex.EncodeToString(sum[:]) != want {
					return errors.New("agent certificate does not match the one it registered with")
				}
				return nil
			},
		}
	}
	transports[key] = t
	return t
}

// agentCall performs one authenticated request against a node's agent.
func (a *App) agentCall(ctx context.Context, n *nodeRow, method, path string, body, out any) error {
	if n.URL == "" {
		return errf(http.StatusBadGateway, "This node's agent has not connected yet")
	}
	var rd io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return err
		}
		rd = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, n.URL+path, rd)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+n.Secret)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	// Fixed agent addresses must never redirect credentials or private download payloads.
	res, err := (&http.Client{Transport: transportFor(n), CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
		return http.ErrUseLastResponse
	}}).Do(req)
	if err != nil {
		return errf(http.StatusBadGateway, "Node "+n.Name+" is not reachable right now")
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		var m struct {
			Error string `json:"error"`
		}
		_ = json.NewDecoder(io.LimitReader(res.Body, 8192)).Decode(&m)
		if m.Error == "" {
			m.Error = "The node reported an error"
		}
		status := res.StatusCode
		if status == http.StatusUnauthorized {
			status = http.StatusBadGateway
		}
		return errf(status, m.Error)
	}
	if out != nil {
		return json.NewDecoder(res.Body).Decode(out)
	}
	return nil
}

func (a *App) pollNodes() {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	nodes, err := a.loadNodes(ctx)
	if err != nil {
		return
	}
	live := map[string]*nodeLive{}
	var wg sync.WaitGroup
	var mu sync.Mutex
	for _, n := range nodes {
		if n.URL == "" {
			continue
		}
		wg.Add(1)
		go func(n *nodeRow) {
			defer wg.Done()
			l := &nodeLive{servers: map[string]ServerState{}}
			if a.agentCall(ctx, n, "GET", "/v1/info", nil, &l.info) == nil &&
				a.agentCall(ctx, n, "GET", "/v1/servers", nil, &l.servers) == nil {
				l.online = true
				_, _ = a.db.ExecContext(ctx, `UPDATE nodes SET last_seen = now() WHERE id = $1`, n.ID)
			}
			mu.Lock()
			live[n.ID] = l
			mu.Unlock()
		}(n)
	}
	wg.Wait()

	point := MetricPoint{T: time.Now().UnixMilli()}
	var memTotal, memUsed uint64
	count := 0
	for _, l := range live {
		if !l.online {
			continue
		}
		count++
		point.CPU += l.info.CPUPercent
		point.Rx += l.info.NetRx
		point.Tx += l.info.NetTx
		memTotal += l.info.MemTotal
		memUsed += l.info.MemUsed
	}
	if count > 0 {
		point.CPU /= float64(count)
	}
	if memTotal > 0 {
		point.Mem = float64(memUsed) / float64(memTotal) * 100
	}
	a.mu.Lock()
	a.nodes = live
	a.history = append(a.history, point)
	if len(a.history) > 180 {
		a.history = a.history[len(a.history)-180:]
	}
	a.mu.Unlock()
}

func (a *App) liveNode(id string) *nodeLive {
	a.mu.RLock()
	defer a.mu.RUnlock()
	if l := a.nodes[id]; l != nil {
		return l
	}
	return &nodeLive{servers: map[string]ServerState{}}
}

func (a *App) nodeHost(n *nodeRow, r *http.Request) string {
	if n.IsLocal {
		if a.cfg.PublicHost != "" {
			return a.cfg.PublicHost
		}
		host, _, err := net.SplitHostPort(r.Host)
		if err != nil {
			return r.Host
		}
		return host
	}
	return n.Host
}

func (a *App) nodeJSON(ctx context.Context, n *nodeRow, r *http.Request) map[string]any {
	l := a.liveNode(n.ID)
	total, running := 0, 0
	rows, err := a.db.QueryContext(ctx, `SELECT id FROM servers WHERE node_id = $1`, n.ID)
	if err == nil {
		for rows.Next() {
			var id string
			_ = rows.Scan(&id)
			total++
			if st, found := l.servers[id]; found && (st.Status == "running" || st.Status == "starting") {
				running++
			}
		}
		rows.Close()
	}
	var lastSeen any
	if n.LastSeen.Valid {
		lastSeen = n.LastSeen.Time
	}
	return map[string]any{
		"id": n.ID, "name": n.Name, "location": n.Location, "host": a.nodeHost(n, r), "isLocal": n.IsLocal,
		"maintenance": n.Maintenance, "online": l.online, "lastSeen": lastSeen, "os": l.info.OS,
		"agentVersion": l.info.AgentVersion, "cpuCores": l.info.CPUCores, "cpuPercent": l.info.CPUPercent,
		"memTotal": l.info.MemTotal, "memUsed": l.info.MemUsed, "diskTotal": l.info.DiskTotal, "diskUsed": l.info.DiskUsed,
		"netRx": l.info.NetRx, "netTx": l.info.NetTx, "serversTotal": total, "serversRunning": running,
	}
}

func (a *App) handleNodesList(w http.ResponseWriter, r *http.Request, _ *User) {
	nodes, err := a.loadNodes(r.Context())
	if err != nil {
		failErr(w, err)
		return
	}
	out := []map[string]any{}
	for _, n := range nodes {
		out = append(out, a.nodeJSON(r.Context(), n, r))
	}
	reply(w, http.StatusOK, out)
}

func (a *App) panelURL(r *http.Request) string {
	if a.cfg.PanelURL != "" {
		return a.cfg.PanelURL
	}
	scheme := "http"
	if isHTTPS(r) {
		scheme = "https"
	}
	return scheme + "://" + r.Host
}

func (a *App) enroll(w http.ResponseWriter, r *http.Request, n *nodeRow) {
	token := randomHex(24)
	expires := time.Now().Add(15 * time.Minute)
	if _, err := a.db.ExecContext(r.Context(), `INSERT INTO node_tokens (token_hash, node_id, expires_at) VALUES ($1,$2,$3)`,
		hashToken(token), n.ID, expires); err != nil {
		failErr(w, err)
		return
	}
	base := a.panelURL(r)
	reply(w, http.StatusOK, map[string]any{
		"node":      a.nodeJSON(r.Context(), n, r),
		"command":   fmt.Sprintf("curl -fsSL %s/install-agent.sh | sudo bash -s -- --panel %s --token %s", base, base, token),
		"expiresAt": expires,
	})
}

func (a *App) handleNodesCreate(w http.ResponseWriter, r *http.Request, me *User) {
	var body struct{ Name, Location string }
	if !decode(w, r, &body) {
		return
	}
	body.Name, body.Location = strings.TrimSpace(body.Name), strings.TrimSpace(body.Location)
	if len(body.Name) < 2 || len(body.Name) > 48 || len(body.Location) > 48 {
		fail(w, http.StatusBadRequest, "Give the node a name of 2 to 48 characters")
		return
	}
	n, err := scanNode(a.db.QueryRowContext(r.Context(),
		`INSERT INTO nodes (name, location) VALUES ($1,$2) RETURNING `+nodeColumns, body.Name, body.Location))
	if err != nil {
		failErr(w, err)
		return
	}
	a.audit(me.Username, "node.add", n.Name, "", clientIP(r))
	a.enroll(w, r, n)
}

func (a *App) handleNodesToken(w http.ResponseWriter, r *http.Request, _ *User) {
	n, err := a.loadNode(r.Context(), r.PathValue("id"))
	if err != nil || n.IsLocal {
		fail(w, http.StatusNotFound, "Node not found")
		return
	}
	a.enroll(w, r, n)
}

func (a *App) handleNodesUpdate(w http.ResponseWriter, r *http.Request, _ *User) {
	n, err := a.loadNode(r.Context(), r.PathValue("id"))
	if err != nil {
		fail(w, http.StatusNotFound, "Node not found")
		return
	}
	var body struct {
		Name        *string `json:"name"`
		Location    *string `json:"location"`
		Maintenance *bool   `json:"maintenance"`
	}
	if !decode(w, r, &body) {
		return
	}
	if body.Name != nil && len(strings.TrimSpace(*body.Name)) >= 2 && len(*body.Name) <= 48 {
		n.Name = strings.TrimSpace(*body.Name)
	}
	if body.Location != nil && len(*body.Location) <= 48 {
		n.Location = strings.TrimSpace(*body.Location)
	}
	if body.Maintenance != nil {
		n.Maintenance = *body.Maintenance
	}
	if _, err := a.db.ExecContext(r.Context(), `UPDATE nodes SET name=$1, location=$2, maintenance=$3 WHERE id=$4`,
		n.Name, n.Location, n.Maintenance, n.ID); err != nil {
		failErr(w, err)
		return
	}
	reply(w, http.StatusOK, a.nodeJSON(r.Context(), n, r))
}

func (a *App) handleNodesDelete(w http.ResponseWriter, r *http.Request, me *User) {
	n, err := a.loadNode(r.Context(), r.PathValue("id"))
	if err != nil {
		fail(w, http.StatusNotFound, "Node not found")
		return
	}
	if n.IsLocal {
		fail(w, http.StatusBadRequest, "The built-in node can't be removed")
		return
	}
	var count int
	_ = a.db.QueryRowContext(r.Context(), `SELECT count(*) FROM servers WHERE node_id = $1`, n.ID).Scan(&count)
	if count > 0 {
		fail(w, http.StatusConflict, "Delete this node's servers first")
		return
	}
	if _, err := a.db.ExecContext(r.Context(), `DELETE FROM nodes WHERE id = $1`, n.ID); err != nil {
		failErr(w, err)
		return
	}
	a.audit(me.Username, "node.remove", n.Name, "", clientIP(r))
	okJSON(w)
}

var (
	hex64       = regexp.MustCompile(`^[a-f0-9]{64}$`)
	hostPattern = regexp.MustCompile(`^[A-Za-z0-9.:-]{1,253}$`)
)

// handleAgentRegister is called by "minepanel-agent register" with a one-time token.
func (a *App) handleAgentRegister(w http.ResponseWriter, r *http.Request) {
	ip := clientIP(r)
	if !a.limiter.allow("register:"+ip, 10, 10*time.Minute) {
		fail(w, http.StatusTooManyRequests, "too many attempts")
		return
	}
	var body struct {
		Token, Secret, Fingerprint, Host string
		Port                             int
	}
	if !decode(w, r, &body) {
		return
	}
	if body.Host == "" {
		body.Host = ip
	}
	if !hex64.MatchString(body.Secret) || !hex64.MatchString(body.Fingerprint) || !hostPattern.MatchString(body.Host) || body.Port < 1 || body.Port > 65535 {
		fail(w, http.StatusBadRequest, "invalid registration")
		return
	}
	var nodeID string
	err := a.db.QueryRowContext(r.Context(), `UPDATE node_tokens SET used = true
		WHERE token_hash = $1 AND NOT used AND expires_at > now() RETURNING node_id`, hashToken(body.Token)).Scan(&nodeID)
	if err != nil {
		fail(w, http.StatusForbidden, "this registration token is invalid, already used or expired")
		return
	}
	agentURL := (&url.URL{Scheme: "https", Host: net.JoinHostPort(body.Host, fmt.Sprint(body.Port))}).String()
	var name string
	if err := a.db.QueryRowContext(r.Context(), `UPDATE nodes SET url=$1, secret=$2, fingerprint=$3, host=$4 WHERE id=$5 RETURNING name`,
		agentURL, body.Secret, body.Fingerprint, body.Host, nodeID).Scan(&name); err != nil {
		failErr(w, err)
		return
	}
	a.audit("system", "node.register", name, body.Host, ip)
	okJSON(w)
}
