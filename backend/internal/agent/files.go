package agent

import (
	"archive/zip"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

type fileEntry struct {
	Name       string    `json:"name"`
	Path       string    `json:"path"`
	Dir        bool      `json:"dir"`
	Size       int64     `json:"size"`
	ModifiedAt time.Time `json:"modifiedAt"`
}

// resolve maps a user-supplied relative path to a real path inside the server's own
// directory. It rejects traversal and symlinks that point outside that directory.
func (a *Agent) resolve(id, rel string) (string, error) {
	root, err := filepath.EvalSymlinks(a.dataDir(id))
	if err != nil {
		return "", err
	}
	full := filepath.Join(root, filepath.Clean("/"+strings.ReplaceAll(rel, "\\", "/")))
	// Check the deepest existing ancestor after resolving symlinks.
	probe := full
	for {
		real, err := filepath.EvalSymlinks(probe)
		if err == nil {
			if real != root && !strings.HasPrefix(real, root+string(filepath.Separator)) {
				return "", bad("path is outside the server folder")
			}
			break
		}
		if probe == root {
			break
		}
		probe = filepath.Dir(probe)
	}
	return full, nil
}

func (a *Agent) relPath(id, full string) string {
	root, _ := filepath.EvalSymlinks(a.dataDir(id))
	rel, _ := filepath.Rel(root, full)
	return filepath.ToSlash(rel)
}

func entryOf(rel string, info fs.FileInfo) fileEntry {
	return fileEntry{Name: info.Name(), Path: rel, Dir: info.IsDir(), Size: info.Size(), ModifiedAt: info.ModTime()}
}

func (a *Agent) handleFileList(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	dir, err := a.resolve(id, r.URL.Query().Get("path"))
	if err != nil {
		failErr(w, err)
		return
	}
	items, err := os.ReadDir(dir)
	if err != nil {
		failErr(w, err)
		return
	}
	out := []fileEntry{}
	for _, it := range items {
		info, err := it.Info()
		if err != nil {
			continue
		}
		out = append(out, entryOf(a.relPath(id, filepath.Join(dir, it.Name())), info))
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Dir != out[j].Dir {
			return out[i].Dir
		}
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	reply(w, http.StatusOK, out)
}

func (a *Agent) handleFileSearch(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	root, err := a.resolve(id, "")
	if err != nil || q == "" {
		reply(w, http.StatusOK, []fileEntry{})
		return
	}
	out := []fileEntry{}
	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil || p == root {
			return nil
		}
		if strings.Contains(strings.ToLower(d.Name()), q) {
			if info, ierr := d.Info(); ierr == nil {
				out = append(out, entryOf(a.relPath(id, p), info))
			}
		}
		if len(out) >= 200 {
			return filepath.SkipAll
		}
		return nil
	})
	reply(w, http.StatusOK, out)
}

func (a *Agent) handleFileRead(w http.ResponseWriter, r *http.Request) {
	p, err := a.resolve(r.PathValue("id"), r.URL.Query().Get("path"))
	if err != nil {
		failErr(w, err)
		return
	}
	info, err := os.Stat(p)
	if err != nil {
		failErr(w, err)
		return
	}
	if info.IsDir() || info.Size() > 2<<20 {
		failErr(w, bad("this file is too large to edit here"))
		return
	}
	raw, err := os.ReadFile(p)
	if err != nil {
		failErr(w, err)
		return
	}
	reply(w, http.StatusOK, map[string]string{"content": string(raw)})
}

func (a *Agent) handleFileWrite(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Path    string `json:"path"`
		Content string `json:"content"`
	}
	if err := decode(r, &body); err != nil {
		failErr(w, err)
		return
	}
	p, err := a.resolve(r.PathValue("id"), body.Path)
	if err != nil {
		failErr(w, err)
		return
	}
	if info, err := os.Stat(p); err == nil && info.IsDir() {
		failErr(w, bad("a folder with this name already exists"))
		return
	}
	if err := os.WriteFile(p, []byte(body.Content), 0o644); err != nil {
		failErr(w, err)
		return
	}
	own(p)
	if a.relPath(r.PathValue("id"), p) == "server.properties" {
		a.ensureWorldMaps(r.PathValue("id"))
	}
	ok(w)
}

func (a *Agent) handleFileDownload(w http.ResponseWriter, r *http.Request) {
	p, err := a.resolve(r.PathValue("id"), r.URL.Query().Get("path"))
	if err != nil {
		failErr(w, err)
		return
	}
	serveAttachment(w, r, p)
}

func serveAttachment(w http.ResponseWriter, r *http.Request, p string) {
	f, err := os.Open(p)
	if err != nil {
		failErr(w, err)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || info.IsDir() {
		failErr(w, bad("only files can be downloaded"))
		return
	}
	name := strings.Map(func(c rune) rune {
		if c == '"' || c < 32 {
			return '_'
		}
		return c
	}, info.Name())
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
	http.ServeContent(w, r, "", info.ModTime(), f)
}

func (a *Agent) handleFileUpload(w http.ResponseWriter, r *http.Request) {
	dir, err := a.resolve(r.PathValue("id"), r.URL.Query().Get("path"))
	if err != nil {
		failErr(w, err)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4<<30)
	mr, err := r.MultipartReader()
	if err != nil {
		failErr(w, bad("expected a file upload"))
		return
	}
	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			failErr(w, bad("upload was interrupted or too large"))
			return
		}
		name := filepath.Base(filepath.FromSlash(part.FileName()))
		if part.FileName() == "" || name == "." || name == ".." || name == string(filepath.Separator) {
			continue
		}
		dst := filepath.Join(dir, name)
		f, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
		if err != nil {
			failErr(w, err)
			return
		}
		_, err = io.Copy(f, part)
		f.Close()
		if err != nil {
			_ = os.Remove(dst)
			failErr(w, bad("upload was interrupted or too large"))
			return
		}
		own(dst)
	}
	ok(w)
}

func (a *Agent) handleFileMkdir(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Path string `json:"path"`
	}
	if err := decode(r, &body); err != nil {
		failErr(w, err)
		return
	}
	p, err := a.resolve(r.PathValue("id"), body.Path)
	if err != nil {
		failErr(w, err)
		return
	}
	if err := os.MkdirAll(p, 0o755); err != nil {
		failErr(w, err)
		return
	}
	own(p)
	ok(w)
}

func (a *Agent) handleFileRename(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		From string `json:"from"`
		To   string `json:"to"`
	}
	if err := decode(r, &body); err != nil {
		failErr(w, err)
		return
	}
	from, err1 := a.resolve(id, body.From)
	to, err2 := a.resolve(id, body.To)
	root, _ := a.resolve(id, "")
	if err1 != nil || err2 != nil || from == root || to == root {
		failErr(w, bad("invalid path"))
		return
	}
	if _, err := os.Lstat(to); err == nil {
		failErr(w, conflict("something with that name already exists"))
		return
	}
	if err := os.Rename(from, to); err != nil {
		failErr(w, err)
		return
	}
	ok(w)
}

func (a *Agent) handleFileDelete(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Paths []string `json:"paths"`
	}
	if err := decode(r, &body); err != nil {
		failErr(w, err)
		return
	}
	root, _ := a.resolve(id, "")
	for _, rel := range body.Paths {
		p, err := a.resolve(id, rel)
		if err != nil || p == root {
			failErr(w, bad("invalid path"))
			return
		}
		if err := os.RemoveAll(p); err != nil {
			failErr(w, err)
			return
		}
	}
	ok(w)
}

func (a *Agent) handleFileUnzip(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Path string `json:"path"`
	}
	if err := decode(r, &body); err != nil {
		failErr(w, err)
		return
	}
	src, err := a.resolve(id, body.Path)
	if err != nil {
		failErr(w, err)
		return
	}
	zr, err := zip.OpenReader(src)
	if err != nil {
		failErr(w, bad("this is not a valid zip archive"))
		return
	}
	defer zr.Close()
	if len(zr.File) > 100000 {
		failErr(w, bad("the archive contains too many files"))
		return
	}
	relDir := filepath.Dir(a.relPath(id, src))
	var total int64
	for _, zf := range zr.File {
		if zf.Mode()&os.ModeSymlink != 0 {
			continue
		}
		// resolve() neutralises "../" entries (zip slip).
		dst, err := a.resolve(id, filepath.Join(relDir, zf.Name))
		if err != nil {
			failErr(w, err)
			return
		}
		if zf.FileInfo().IsDir() {
			_ = os.MkdirAll(dst, 0o755)
			own(dst)
			continue
		}
		_ = os.MkdirAll(filepath.Dir(dst), 0o755)
		own(filepath.Dir(dst))
		rc, err := zf.Open()
		if err != nil {
			failErr(w, err)
			return
		}
		f, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
		if err != nil {
			rc.Close()
			failErr(w, err)
			return
		}
		n, err := io.Copy(f, io.LimitReader(rc, 8<<30-total+1))
		f.Close()
		rc.Close()
		total += n
		if err != nil || total > 8<<30 {
			failErr(w, bad("the archive is too large to extract"))
			return
		}
		own(dst)
	}
	ownTree(filepath.Dir(src))
	ok(w)
}
