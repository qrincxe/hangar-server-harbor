package agent

import (
	"archive/zip"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

func (a *Agent) handleAddonUpload(w http.ResponseWriter, r *http.Request) {
	id, kind := r.PathValue("id"), r.URL.Query().Get("kind")
	sub, err := addonDir(kind)
	if err != nil {
		failErr(w, err)
		return
	}
	const limit = 256 << 20
	r.Body = http.MaxBytesReader(w, r.Body, limit+(1<<20))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		failErr(w, bad("upload was interrupted or larger than 256 MB"))
		return
	}
	defer r.MultipartForm.RemoveAll()
	files := r.MultipartForm.File["files"]
	if len(files) != 1 {
		failErr(w, bad("choose one JAR file"))
		return
	}
	header := files[0]
	name := header.Filename
	if !jarName.MatchString(strings.ToLower(name)) || strings.ContainsAny(name, "/\\") {
		failErr(w, bad("choose a JAR file with a simple filename"))
		return
	}
	if header.Size <= 0 || header.Size > limit {
		failErr(w, bad("choose a non-empty JAR file no larger than 256 MB"))
		return
	}
	dir, err := a.resolve(id, sub)
	if err != nil {
		failErr(w, err)
		return
	}
	if info, err := os.Lstat(dir); err == nil && info.Mode()&os.ModeSymlink != 0 {
		failErr(w, bad("the add-on folder cannot be a symlink"))
		return
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		failErr(w, err)
		return
	}
	own(dir)
	final := filepath.Join(dir, name)
	overwrite := r.URL.Query().Get("overwrite") == "true"
	if info, err := os.Lstat(final); err == nil {
		if !info.Mode().IsRegular() {
			failErr(w, bad("the destination is not a regular file"))
			return
		}
		if !overwrite {
			failErr(w, conflict("a file with that name already exists; confirm replacement"))
			return
		}
	} else if !os.IsNotExist(err) {
		failErr(w, err)
		return
	}
	src, err := header.Open()
	if err != nil {
		failErr(w, err)
		return
	}
	defer src.Close()
	tmp, err := os.CreateTemp(dir, ".upload-*")
	if err != nil {
		failErr(w, err)
		return
	}
	defer os.Remove(tmp.Name())
	n, copyErr := io.Copy(tmp, io.LimitReader(src, limit+1))
	closeErr := tmp.Close()
	if copyErr != nil || closeErr != nil || n != header.Size || n > limit {
		failErr(w, bad("upload was interrupted or too large"))
		return
	}
	jar, err := zip.OpenReader(tmp.Name())
	if err != nil {
		failErr(w, bad("the uploaded file is not a valid JAR archive"))
		return
	}
	jar.Close()
	if overwrite {
		err = os.Rename(tmp.Name(), final)
	} else {
		err = os.Link(tmp.Name(), final)
	}
	if os.IsExist(err) {
		failErr(w, conflict("a file with that name already exists; confirm replacement"))
		return
	}
	if err != nil {
		failErr(w, err)
		return
	}
	_ = os.Chmod(final, 0o644)
	own(final)
	// A manual replacement must not inherit a marketplace version or update identity.
	meta := a.loadAddonMeta(id)
	delete(meta, kind+"/"+name)
	a.saveAddonMeta(id, meta)
	reply(w, http.StatusOK, map[string]any{"uploaded": []string{name}})
}
