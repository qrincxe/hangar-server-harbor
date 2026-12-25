package agent

import (
	"archive/zip"
	"bytes"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func jarBytes(t *testing.T, text string) []byte {
	t.Helper()
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	f, err := z.Create("plugin.yml")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.WriteString(f, text)
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}
func uploadRequest(t *testing.T, name string, contents []byte, overwrite bool) *http.Request {
	t.Helper()
	var b bytes.Buffer
	form := multipart.NewWriter(&b)
	part, err := form.CreateFormFile("files", name)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = part.Write(contents)
	_ = form.Close()
	path := "/v1/servers/a1b2c3d4/addons/upload?kind=plugin"
	if overwrite {
		path += "&overwrite=true"
	}
	req := httptest.NewRequest("POST", path, &b)
	req.Header.Set("Content-Type", form.FormDataContentType())
	req.Header.Set("Authorization", "Bearer test-agent-token")
	return req
}
func TestAddonUpload(t *testing.T) {
	a, err := New(t.TempDir(), "test-agent-token", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(a.dataDir("a1b2c3d4"), 0o755); err != nil {
		t.Fatal(err)
	}
	good := jarBytes(t, "name: Test\nmain: test.Plugin\nversion: 1\n")
	handler := a.Handler()
	send := func(name string, data []byte, overwrite bool) int {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, uploadRequest(t, name, data, overwrite))
		return w.Code
	}
	if code := send("Test.jar", good, false); code != 200 {
		t.Fatalf("upload got %d", code)
	}
	target := filepath.Join(a.dataDir("a1b2c3d4"), "plugins", "Test.jar")
	if data, _ := os.ReadFile(target); !bytes.Equal(data, good) {
		t.Fatal("JAR was not saved in plugins")
	}
	replacement := jarBytes(t, "name: Replacement")
	if code := send("Test.jar", replacement, false); code != 409 {
		t.Fatalf("unconfirmed replacement got %d", code)
	}
	if code := send("Test.jar", []byte("not a zip"), true); code != 400 {
		t.Fatalf("invalid archive got %d", code)
	}
	if data, _ := os.ReadFile(target); !bytes.Equal(data, good) {
		t.Fatal("failed replacement damaged the original JAR")
	}
	a.saveAddonMeta("a1b2c3d4", map[string]addonMeta{"plugin/Test.jar": {Source: "modrinth", ProjectID: "old"}})
	if code := send("Test.jar", replacement, true); code != 200 {
		t.Fatalf("confirmed replacement got %d", code)
	}
	if _, found := a.loadAddonMeta("a1b2c3d4")["plugin/Test.jar"]; found {
		t.Fatal("manual upload inherited marketplace metadata")
	}
	for _, name := range []string{"wrong.txt", "unsafe!.jar"} {
		if code := send(name, good, false); code != 400 {
			t.Fatalf("invalid filename got %d", code)
		}
	}
	if code := send("Empty.jar", nil, false); code != 400 {
		t.Fatalf("empty jar got %d", code)
	}
	req := uploadRequest(t, "Unauthorized.jar", good, false)
	req.Header.Del("Authorization")
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	if w.Code != 401 {
		t.Fatal("upload must require agent authentication")
	}
}
