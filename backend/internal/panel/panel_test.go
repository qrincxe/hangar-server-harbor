package panel

import (
	"testing"
	"time"
)

func TestCronMatches(t *testing.T) {
	at := time.Date(2026, 12, 28, 4, 30, 0, 0, time.UTC) // a Monday
	cases := []struct {
		expr string
		want bool
	}{
		{"30 4 * * *", true},
		{"0 4 * * *", false},
		{"*/15 * * * *", true},
		{"*/7 * * * *", false},
		{"30 4 * * 1", true},
		{"30 4 * * 0", false},
		{"30 0-6 28 12 *", true},
		{"0,30 4 * * 1-5", true},
	}
	for _, c := range cases {
		got, err := CronMatches(c.expr, at)
		if err != nil || got != c.want {
			t.Errorf("CronMatches(%q) = %v, %v; want %v", c.expr, got, err, c.want)
		}
	}
	sunday := time.Date(2026, 12, 27, 6, 0, 0, 0, time.UTC)
	if got, _ := CronMatches("0 6 * * 7", sunday); !got {
		t.Error("7 should mean Sunday")
	}
	for _, bad := range []string{"", "* * * *", "61 * * * *", "a b c d e", "*/0 * * * *"} {
		if _, err := CronMatches(bad, at); err == nil {
			t.Errorf("CronMatches(%q) should fail", bad)
		}
	}
}

func TestJavaFor(t *testing.T) {
	for version, want := range map[string]string{"1.12.2": "8", "1.16.5": "8", "1.17.1": "17", "1.20.4": "17", "1.20.5": "21", "1.21": "21", "1.21.4": "21", "26.1": "25"} {
		if got := javaFor(version); got != want {
			t.Errorf("javaFor(%s) = %s, want %s", version, got, want)
		}
	}
}

func TestPermissions(t *testing.T) {
	limited := &User{Role: "user", Access: []ServerAccess{{ServerID: "aaaaaaaa", Permissions: []string{"console"}}}}
	if !limited.can("aaaaaaaa", "console") || limited.can("aaaaaaaa", "files") {
		t.Error("a server user must only hold the permissions granted on that server")
	}
	if limited.permissionsFor("bbbbbbbb") != nil {
		t.Error("a server user must have no access to servers they were not given")
	}
	if !(&User{Role: "operator"}).can("bbbbbbbb", "files") {
		t.Error("operators can manage every server")
	}
}

func TestLimiter(t *testing.T) {
	l := newLimiter()
	for i := 0; i < 3; i++ {
		if !l.allow("k", 3, time.Minute) {
			t.Fatal("first three attempts must pass")
		}
	}
	if l.allow("k", 3, time.Minute) {
		t.Error("fourth attempt within the window must be refused")
	}
}
