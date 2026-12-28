package panel

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	_ "github.com/jackc/pgx/v5/stdlib"
)

func TestNewUserAccess(t *testing.T) {
	input := []ServerAccess{{"one", []string{"console", "console"}}, {"one", []string{"power"}}, {"two", []string{}}}
	out, err := newUserAccess("user", input)
	if err != nil || len(out) != 1 || len(out[0].Permissions) != 2 {
		t.Fatalf("must merge grants and omit empty selections: %v, %v", out, err)
	}
	u := &User{Role: "user", Access: out}
	if !u.can("one", "console") || u.can("one", "files") || u.permissionsFor("two") != nil {
		t.Fatal("must enforce only selected servers and permissions")
	}
	for _, bad := range []ServerAccess{{"", []string{"console"}}, {"one", []string{"admin"}}} {
		if _, err := newUserAccess("user", []ServerAccess{bad}); err == nil {
			t.Fatal("must reject invalid access")
		}
	}
	for _, role := range []string{"admin", "operator"} {
		out, err := newUserAccess(role, input)
		if err != nil || len(out) != 0 {
			t.Fatal("global roles must not store stale server grants")
		}
	}
}

// Run against a disposable local PostgreSQL database, never a panel's live data.
func TestUsersCreateWithAccess(t *testing.T) {
	dsn := os.Getenv("MINEPANEL_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set MINEPANEL_TEST_DATABASE_URL to a disposable PostgreSQL database")
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(`CREATE SCHEMA user_access_test; SET search_path TO user_access_test`); err != nil {
		t.Fatal(err)
	}
	defer db.Exec(`DROP SCHEMA user_access_test CASCADE`)
	if _, err := db.Exec(schema); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO nodes (id, name) VALUES ('00000000-0000-0000-0000-000000000001', 'Test');
		INSERT INTO servers (id,name,node_id,software,version,java,port,ram_mb,cpu_limit,disk_mb) VALUES
		('one','One','00000000-0000-0000-0000-000000000001','paper','1.21.4','21',25565,1024,100,1024),
		('two','Two','00000000-0000-0000-0000-000000000001','paper','1.21.4','21',25566,1024,100,1024)`); err != nil {
		t.Fatal(err)
	}
	a := &App{db: db}
	create := func(t *testing.T, name, role, access string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(http.MethodPost, "/api/v1/users", strings.NewReader(`{"username":"`+name+`","email":"`+name+`@example.com","password":"test-password-only","role":"`+role+`","access":`+access+`}`))
		w := httptest.NewRecorder()
		a.handleUsersCreate(w, r, &User{Username: "admin"})
		return w
	}
	t.Run("stores only selected server permissions", func(t *testing.T) {
		w := create(t, "selected", "user", `[{"serverId":"one","permissions":["console","power"]}]`)
		if w.Code != http.StatusOK {
			t.Fatalf("create: %d %s", w.Code, w.Body)
		}
		var response User
		if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		u, err := a.loadUser(context.Background(), "id", response.ID)
		if err != nil {
			t.Fatal(err)
		}
		if !u.can("one", "power") || u.can("one", "files") || u.permissionsFor("two") != nil {
			t.Fatal("persisted user has incorrect server access")
		}
	})
	t.Run("missing server rolls back entire account", func(t *testing.T) {
		w := create(t, "missing", "user", `[{"serverId":"one","permissions":["console"]},{"serverId":"missing","permissions":["console"]}]`)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("must reject missing server: %d", w.Code)
		}
		var count int
		if err := db.QueryRow(`SELECT count(*) FROM users WHERE username = 'missing'`).Scan(&count); err != nil || count != 0 {
			t.Fatalf("account was not rolled back: %d %v", count, err)
		}
	})
	t.Run("no selection gives no server access", func(t *testing.T) {
		w := create(t, "unselected", "user", `[]`)
		var u User
		if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &u) != nil || len(u.Access) != 0 {
			t.Fatalf("unexpected access: %s", w.Body)
		}
	})
	t.Run("operator keeps global role without hidden grants", func(t *testing.T) {
		w := create(t, "global", "operator", `[{"serverId":"one","permissions":["console"]}]`)
		var u User
		if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &u) != nil || len(u.Access) != 0 || !u.can("two", "power") {
			t.Fatalf("unexpected global access: %s", w.Body)
		}
	})
}
