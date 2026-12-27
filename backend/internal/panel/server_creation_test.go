package panel

import "testing"

func TestServerCreationPreservesWorldSeed(t *testing.T) {
	for _, seed := range []string{"-4172144997902289642", "gargamel", "0", ""} {
		props := initialServerProperties(map[string]string{"level-seed": seed, "server-port": "9999", "max-players": "999"}, 20)
		if got, found := props["level-seed"]; !found || got != seed {
			t.Errorf("seed %q became %q (present: %v)", seed, got, found)
		}
		if _, found := props["server-port"]; found || props["max-players"] != "20" {
			t.Fatal("creation must keep locked settings and player limit panel-owned")
		}
	}
	if _, found := initialServerProperties(nil, 20)["level-seed"]; found {
		t.Fatal("older clients may omit the seed")
	}
}
