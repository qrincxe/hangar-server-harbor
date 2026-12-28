package panel

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/mail"
	"regexp"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"
)

type ServerAccess struct {
	ServerID    string   `json:"serverId"`
	Permissions []string `json:"permissions"`
}

type User struct {
	ID        string         `json:"id"`
	Username  string         `json:"username"`
	Email     string         `json:"email"`
	Role      string         `json:"role"`
	CreatedAt time.Time      `json:"createdAt"`
	Access    []ServerAccess `json:"access"`
}

var allPermissions = []string{"console", "power", "files", "plugins", "mods", "players", "worlds", "backups", "schedules", "settings"}

const sessionCookie = "mp_session"
const sessionLife = 30 * 24 * time.Hour

var usernamePattern = regexp.MustCompile(`^[A-Za-z0-9_.-]{3,32}$`)

type authed func(http.ResponseWriter, *http.Request, *User)

// auth wraps a handler so it only runs for a signed-in user, optionally limited to roles.
func (a *App) auth(h authed, roles ...string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u, err := a.currentUser(r)
		if err != nil {
			fail(w, http.StatusUnauthorized, "Please sign in")
			return
		}
		if len(roles) > 0 {
			allowed := false
			for _, role := range roles {
				allowed = allowed || role == u.Role
			}
			if !allowed {
				fail(w, http.StatusForbidden, "You don't have permission to do that")
				return
			}
		}
		h(w, r, u)
	}
}

func (a *App) currentUser(r *http.Request) (*User, error) {
	c, err := r.Cookie(sessionCookie)
	if err != nil || c.Value == "" {
		return nil, errors.New("no session")
	}
	var id string
	err = a.db.QueryRowContext(r.Context(),
		`SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()`, hashToken(c.Value)).Scan(&id)
	if err != nil {
		return nil, err
	}
	return a.loadUser(r.Context(), "id", id)
}

func (a *App) loadUser(ctx context.Context, column, value string) (*User, error) {
	q := `SELECT id, username, email, role, created_at FROM users WHERE id = $1`
	if column == "login" {
		q = `SELECT id, username, email, role, created_at FROM users WHERE lower(username) = lower($1) OR lower(email) = lower($1)`
	}
	u := &User{Access: []ServerAccess{}}
	if err := a.db.QueryRowContext(ctx, q, value).Scan(&u.ID, &u.Username, &u.Email, &u.Role, &u.CreatedAt); err != nil {
		return nil, err
	}
	rows, err := a.db.QueryContext(ctx, `SELECT server_id, permissions FROM server_users WHERE user_id = $1`, u.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var sa ServerAccess
		var raw []byte
		if err := rows.Scan(&sa.ServerID, &raw); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(raw, &sa.Permissions)
		u.Access = append(u.Access, sa)
	}
	return u, rows.Err()
}

// permissionsFor lists what a user may do on a server; nil means no access at all.
func (u *User) permissionsFor(serverID string) []string {
	if u.Role == "admin" || u.Role == "operator" {
		return allPermissions
	}
	for _, a := range u.Access {
		if a.ServerID == serverID {
			return a.Permissions
		}
	}
	return nil
}

func (u *User) can(serverID, permission string) bool {
	for _, p := range u.permissionsFor(serverID) {
		if p == permission {
			return true
		}
	}
	return false
}

func (a *App) startSession(w http.ResponseWriter, r *http.Request, userID string) error {
	token := randomHex(32)
	if _, err := a.db.ExecContext(r.Context(), `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)`,
		hashToken(token), userID, time.Now().Add(sessionLife)); err != nil {
		return err
	}
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: token, Path: "/", HttpOnly: true, Secure: isHTTPS(r),
		SameSite: http.SameSiteLaxMode, MaxAge: int(sessionLife.Seconds()),
	})
	return nil
}

func validatePassword(p string) error {
	if len(p) < 10 || len(p) > 72 {
		return errf(http.StatusBadRequest, "Passwords must be between 10 and 72 characters")
	}
	return nil
}

func validateIdentity(username, email string) error {
	if !usernamePattern.MatchString(username) {
		return errf(http.StatusBadRequest, "Usernames are 3 to 32 letters, numbers, dots, dashes or underscores")
	}
	if _, err := mail.ParseAddress(email); err != nil || len(email) > 254 || !strings.Contains(email, "@") {
		return errf(http.StatusBadRequest, "Enter a valid email address")
	}
	return nil
}

func (a *App) setupRequired(ctx context.Context) (bool, error) {
	var n int
	err := a.db.QueryRowContext(ctx, `SELECT count(*) FROM users`).Scan(&n)
	return n == 0, err
}

func (a *App) handleStatus(w http.ResponseWriter, r *http.Request) {
	needs, err := a.setupRequired(r.Context())
	if err != nil {
		failErr(w, err)
		return
	}
	u, _ := a.currentUser(r)
	reply(w, http.StatusOK, map[string]any{
		"app": "minepanel", "version": Version, "setupRequired": needs, "user": u,
		"hangarConfigured":     a.cfg.HangarToken != "",
		"curseforgeConfigured": a.cfg.CurseForgeKey != "",
	})
}

func (a *App) handleSetup(w http.ResponseWriter, r *http.Request) {
	if !a.limiter.allow("setup:"+clientIP(r), 10, 10*time.Minute) {
		fail(w, http.StatusTooManyRequests, "Too many attempts. Wait a few minutes.")
		return
	}
	var body struct {
		SetupToken, Username, Email, Password string
	}
	if !decode(w, r, &body) {
		return
	}
	if a.cfg.SetupToken == "" || subtle.ConstantTimeCompare([]byte(strings.TrimSpace(body.SetupToken)), []byte(a.cfg.SetupToken)) != 1 {
		fail(w, http.StatusForbidden, "That setup code isn't right. It was printed by the installer and is stored as SETUP_TOKEN in the .env file.")
		return
	}
	if err := validateIdentity(body.Username, body.Email); err != nil {
		failErr(w, err)
		return
	}
	if err := validatePassword(body.Password); err != nil {
		failErr(w, err)
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(body.Password), 12)
	if err != nil {
		failErr(w, err)
		return
	}
	// The WHERE clause makes the first-admin creation atomic: it only succeeds while no user exists.
	var id string
	err = a.db.QueryRowContext(r.Context(), `INSERT INTO users (username, email, password_hash, role)
		SELECT $1, $2, $3, 'admin' WHERE NOT EXISTS (SELECT 1 FROM users) RETURNING id`,
		body.Username, strings.ToLower(body.Email), string(hash)).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, http.StatusConflict, "Setup has already been completed. Sign in instead.")
		return
	}
	if err != nil {
		failErr(w, err)
		return
	}
	if err := a.startSession(w, r, id); err != nil {
		failErr(w, err)
		return
	}
	a.audit(body.Username, "user.create", body.Username, "First administrator", clientIP(r))
	okJSON(w)
}

// A fixed hash to compare against when the account doesn't exist, so timing doesn't reveal it.
var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("minepanel-dummy-password"), 12)

func (a *App) handleLogin(w http.ResponseWriter, r *http.Request) {
	ip := clientIP(r)
	if !a.limiter.allow("login:"+ip, 10, 5*time.Minute) {
		fail(w, http.StatusTooManyRequests, "Too many sign-in attempts. Wait a few minutes.")
		return
	}
	var body struct{ Login, Password string }
	if !decode(w, r, &body) {
		return
	}
	var id, username, hash string
	err := a.db.QueryRowContext(r.Context(),
		`SELECT id, username, password_hash FROM users WHERE lower(username) = lower($1) OR lower(email) = lower($1)`,
		strings.TrimSpace(body.Login)).Scan(&id, &username, &hash)
	if err != nil {
		_ = bcrypt.CompareHashAndPassword(dummyHash, []byte(body.Password))
		a.audit(strings.TrimSpace(body.Login), "auth.failed", "", "", ip)
		fail(w, http.StatusUnauthorized, "Wrong username or password")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(body.Password)) != nil {
		a.audit(username, "auth.failed", "", "", ip)
		fail(w, http.StatusUnauthorized, "Wrong username or password")
		return
	}
	if err := a.startSession(w, r, id); err != nil {
		failErr(w, err)
		return
	}
	a.audit(username, "auth.login", "", "", ip)
	okJSON(w)
}

func (a *App) handleLogout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(sessionCookie); err == nil {
		_, _ = a.db.ExecContext(r.Context(), `DELETE FROM sessions WHERE token_hash = $1`, hashToken(c.Value))
	}
	http.SetCookie(w, &http.Cookie{Name: sessionCookie, Value: "", Path: "/", HttpOnly: true, MaxAge: -1})
	okJSON(w)
}

func (a *App) handleChangePassword(w http.ResponseWriter, r *http.Request, u *User) {
	var body struct{ Current, Next string }
	if !decode(w, r, &body) {
		return
	}
	var hash string
	if err := a.db.QueryRowContext(r.Context(), `SELECT password_hash FROM users WHERE id = $1`, u.ID).Scan(&hash); err != nil {
		failErr(w, err)
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(body.Current)) != nil {
		fail(w, http.StatusForbidden, "Your current password isn't right")
		return
	}
	if err := a.setPassword(r.Context(), u.ID, body.Next); err != nil {
		failErr(w, err)
		return
	}
	// Every other session is revoked; this browser gets a fresh one.
	if err := a.startSession(w, r, u.ID); err != nil {
		failErr(w, err)
		return
	}
	okJSON(w)
}

// setPassword stores a new password and signs the user out everywhere.
func (a *App) setPassword(ctx context.Context, userID, password string) error {
	if err := validatePassword(password); err != nil {
		return err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), 12)
	if err != nil {
		return err
	}
	if _, err := a.db.ExecContext(ctx, `UPDATE users SET password_hash = $1 WHERE id = $2`, string(hash), userID); err != nil {
		return err
	}
	_, err = a.db.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = $1`, userID)
	return err
}

// ResetPassword is used by the "minepanel reset-password" command on the VPS.
func (a *App) ResetPassword(ctx context.Context, login string) (string, error) {
	u, err := a.loadUser(ctx, "login", login)
	if err != nil {
		return "", errors.New("no user with that username or email")
	}
	password := randomHex(10)
	return password, a.setPassword(ctx, u.ID, password)
}

// ---- user management (administrators only) ----

func (a *App) handleUsersList(w http.ResponseWriter, r *http.Request, _ *User) {
	rows, err := a.db.QueryContext(r.Context(), `SELECT id FROM users ORDER BY created_at`)
	if err != nil {
		failErr(w, err)
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		_ = rows.Scan(&id)
		ids = append(ids, id)
	}
	rows.Close()
	out := []*User{}
	for _, id := range ids {
		if u, err := a.loadUser(r.Context(), "id", id); err == nil {
			out = append(out, u)
		}
	}
	reply(w, http.StatusOK, out)
}

func validRole(role string) bool { return role == "admin" || role == "operator" || role == "user" }

func (a *App) handleUsersCreate(w http.ResponseWriter, r *http.Request, me *User) {
	var body struct {
		Username, Email, Password, Role string
		Access                          []ServerAccess `json:"access"`
	}
	if !decode(w, r, &body) {
		return
	}
	if err := validateIdentity(body.Username, body.Email); err != nil {
		failErr(w, err)
		return
	}
	if err := validatePassword(body.Password); err != nil {
		failErr(w, err)
		return
	}
	if !validRole(body.Role) {
		fail(w, http.StatusBadRequest, "Unknown role")
		return
	}
	access, err := newUserAccess(body.Role, body.Access)
	if err != nil {
		failErr(w, err)
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(body.Password), 12)
	if err != nil {
		failErr(w, err)
		return
	}
	tx, err := a.db.BeginTx(r.Context(), nil)
	if err != nil {
		failErr(w, err)
		return
	}
	defer tx.Rollback()
	var id string
	err = tx.QueryRowContext(r.Context(), `INSERT INTO users (username, email, password_hash, role) VALUES ($1,$2,$3,$4)
		ON CONFLICT DO NOTHING RETURNING id`, body.Username, strings.ToLower(body.Email), string(hash), body.Role).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, http.StatusConflict, "That username or email is already in use")
		return
	}
	if err != nil {
		failErr(w, err)
		return
	}
	for _, sa := range access {
		raw, _ := json.Marshal(sa.Permissions)
		result, err := tx.ExecContext(r.Context(), `INSERT INTO server_users (server_id, user_id, permissions)
			SELECT id, $2, $3 FROM servers WHERE id = $1`, sa.ServerID, id, raw)
		if err != nil {
			failErr(w, err)
			return
		}
		n, err := result.RowsAffected()
		if err != nil {
			failErr(w, err)
			return
		}
		if n != 1 {
			fail(w, http.StatusBadRequest, "A selected server no longer exists. Refresh the server list and try again.")
			return
		}
	}
	if err := tx.Commit(); err != nil {
		failErr(w, err)
		return
	}
	a.audit(me.Username, "user.create", body.Username, body.Role, clientIP(r))
	u, err := a.loadUser(r.Context(), "id", id)
	if err != nil {
		failErr(w, err)
		return
	}
	reply(w, http.StatusOK, u)
}

func (a *App) handleUsersUpdate(w http.ResponseWriter, r *http.Request, me *User) {
	id := r.PathValue("id")
	target, err := a.loadUser(r.Context(), "id", id)
	if err != nil {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	var body struct {
		Role     *string         `json:"role"`
		Password *string         `json:"password"`
		Access   *[]ServerAccess `json:"access"`
	}
	if !decode(w, r, &body) {
		return
	}
	if body.Role != nil && *body.Role != target.Role {
		if !validRole(*body.Role) {
			fail(w, http.StatusBadRequest, "Unknown role")
			return
		}
		if target.ID == me.ID {
			fail(w, http.StatusBadRequest, "You can't change your own role")
			return
		}
		if _, err := a.db.ExecContext(r.Context(), `UPDATE users SET role = $1 WHERE id = $2`, *body.Role, id); err != nil {
			failErr(w, err)
			return
		}
	}
	if body.Password != nil && *body.Password != "" {
		if err := a.setPassword(r.Context(), id, *body.Password); err != nil {
			failErr(w, err)
			return
		}
	}
	if body.Access != nil {
		tx, err := a.db.BeginTx(r.Context(), nil)
		if err != nil {
			failErr(w, err)
			return
		}
		defer tx.Rollback()
		if _, err := tx.Exec(`DELETE FROM server_users WHERE user_id = $1`, id); err != nil {
			failErr(w, err)
			return
		}
		for _, sa := range *body.Access {
			clean := []string{}
			for _, p := range sa.Permissions {
				for _, known := range allPermissions {
					if p == known {
						clean = append(clean, p)
					}
				}
			}
			if len(clean) == 0 {
				continue
			}
			raw, _ := json.Marshal(clean)
			if _, err := tx.Exec(`INSERT INTO server_users (server_id, user_id, permissions)
				SELECT id, $2, $3 FROM servers WHERE id = $1`, sa.ServerID, id, raw); err != nil {
				failErr(w, err)
				return
			}
		}
		if err := tx.Commit(); err != nil {
			failErr(w, err)
			return
		}
	}
	a.audit(me.Username, "user.update", target.Username, "", clientIP(r))
	u, err := a.loadUser(r.Context(), "id", id)
	if err != nil {
		failErr(w, err)
		return
	}
	reply(w, http.StatusOK, u)
}

func (a *App) handleUsersDelete(w http.ResponseWriter, r *http.Request, me *User) {
	id := r.PathValue("id")
	if id == me.ID {
		fail(w, http.StatusBadRequest, "You can't delete your own account")
		return
	}
	target, err := a.loadUser(r.Context(), "id", id)
	if err != nil {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	if _, err := a.db.ExecContext(r.Context(), `DELETE FROM users WHERE id = $1`, id); err != nil {
		failErr(w, err)
		return
	}
	a.audit(me.Username, "user.delete", target.Username, "", clientIP(r))
	okJSON(w)
}
