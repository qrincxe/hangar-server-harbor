package agent

import (
	"archive/tar"
	"compress/gzip"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"time"
)

var backupName = regexp.MustCompile(`^backup-[0-9-]{10,24}\.tar\.gz$`)

type backupInfo struct {
	Name      string    `json:"name"`
	Size      int64     `json:"size"`
	CreatedAt time.Time `json:"createdAt"`
}

func (a *Agent) listBackups(id string) []backupInfo {
	out := []backupInfo{}
	items, _ := os.ReadDir(a.backupDir(id))
	for _, it := range items {
		if !backupName.MatchString(it.Name()) {
			continue
		}
		if info, err := it.Info(); err == nil {
			out = append(out, backupInfo{Name: it.Name(), Size: info.Size(), CreatedAt: info.ModTime()})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	return out
}

func (a *Agent) handleBackupList(w http.ResponseWriter, r *http.Request) {
	reply(w, http.StatusOK, a.listBackups(r.PathValue("id")))
}

func (a *Agent) handleBackupCreate(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	keep, _ := strconv.Atoi(r.URL.Query().Get("keep"))
	info, err := a.Backup(id, keep)
	if err != nil {
		failErr(w, err)
		return
	}
	reply(w, http.StatusOK, info)
}

// Backup archives the whole server folder. keep > 0 prunes older backups afterwards.
func (a *Agent) Backup(id string, keep int) (*backupInfo, error) {
	src := a.dataDir(id)
	if _, err := os.Stat(src); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(a.backupDir(id), 0o750); err != nil {
		return nil, err
	}
	a.mu.Lock()
	running := a.states[id] != nil && a.states[id].Status == "running"
	a.mu.Unlock()
	if running {
		// Flush the world to disk and pause autosave so the archive is consistent.
		_, _ = a.rcon(id, "save-off")
		_, _ = a.rcon(id, "save-all flush")
		defer func() { _, _ = a.rcon(id, "save-on") }()
	}
	name := "backup-" + time.Now().Format("2006-01-02-150405") + ".tar.gz"
	final := filepath.Join(a.backupDir(id), name)
	tmp := final + ".partial"
	f, err := os.Create(tmp)
	if err != nil {
		return nil, err
	}
	gz := gzip.NewWriter(f)
	tw := tar.NewWriter(gz)
	walkErr := filepath.WalkDir(src, func(p string, d fs.DirEntry, err error) error {
		if err != nil || p == src {
			return nil
		}
		info, err := d.Info()
		if err != nil || !(info.Mode().IsRegular() || info.IsDir()) {
			return nil
		}
		rel, _ := filepath.Rel(src, p)
		hdr, err := tar.FileInfoHeader(info, "")
		if err != nil {
			return err
		}
		hdr.Name = filepath.ToSlash(rel)
		if info.IsDir() {
			hdr.Name += "/"
		}
		if err := tw.WriteHeader(hdr); err != nil {
			return err
		}
		if info.IsDir() {
			return nil
		}
		in, err := os.Open(p)
		if err != nil {
			return nil
		}
		defer in.Close()
		// Files can grow while the server runs; never write more than the header promised.
		n, err := io.CopyN(tw, in, hdr.Size)
		if err == io.EOF && n < hdr.Size {
			_, err = io.CopyN(tw, zeros{}, hdr.Size-n)
		}
		return err
	})
	for _, c := range []io.Closer{tw, gz, f} {
		if err := c.Close(); err != nil && walkErr == nil {
			walkErr = err
		}
	}
	if walkErr != nil {
		_ = os.Remove(tmp)
		return nil, walkErr
	}
	if err := os.Rename(tmp, final); err != nil {
		return nil, err
	}
	if keep > 0 {
		for i, b := range a.listBackups(id) {
			if i >= keep {
				_ = os.Remove(filepath.Join(a.backupDir(id), b.Name))
			}
		}
	}
	st, err := os.Stat(final)
	if err != nil {
		return nil, err
	}
	return &backupInfo{Name: name, Size: st.Size(), CreatedAt: st.ModTime()}, nil
}

type zeros struct{}

func (zeros) Read(p []byte) (int, error) {
	clear(p)
	return len(p), nil
}

func (a *Agent) backupPath(id, name string) (string, error) {
	if !backupName.MatchString(name) {
		return "", bad("invalid backup name")
	}
	return filepath.Join(a.backupDir(id), name), nil
}

func (a *Agent) handleBackupDelete(w http.ResponseWriter, r *http.Request) {
	p, err := a.backupPath(r.PathValue("id"), r.URL.Query().Get("name"))
	if err == nil {
		err = os.Remove(p)
	}
	if err != nil {
		failErr(w, err)
		return
	}
	ok(w)
}

func (a *Agent) handleBackupDownload(w http.ResponseWriter, r *http.Request) {
	p, err := a.backupPath(r.PathValue("id"), r.URL.Query().Get("name"))
	if err != nil {
		failErr(w, err)
		return
	}
	serveAttachment(w, r, p)
}

func (a *Agent) handleBackupRestore(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Name string `json:"name"`
	}
	if err := decode(r, &body); err != nil {
		failErr(w, err)
		return
	}
	archive, err := a.backupPath(id, body.Name)
	if err != nil {
		failErr(w, err)
		return
	}
	f, err := os.Open(archive)
	if err != nil {
		failErr(w, err)
		return
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		failErr(w, bad("the backup file is damaged"))
		return
	}
	if err := a.Power(id, "stop"); err != nil {
		failErr(w, err)
		return
	}
	dir := a.dataDir(id)
	items, _ := os.ReadDir(dir)
	for _, it := range items {
		_ = os.RemoveAll(filepath.Join(dir, it.Name()))
	}
	tr := tar.NewReader(gz)
	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			failErr(w, bad("the backup file is damaged"))
			return
		}
		dst, err := a.resolve(id, hdr.Name)
		if err != nil {
			failErr(w, err)
			return
		}
		switch hdr.Typeflag {
		case tar.TypeDir:
			_ = os.MkdirAll(dst, 0o755)
		case tar.TypeReg:
			_ = os.MkdirAll(filepath.Dir(dst), 0o755)
			out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
			if err != nil {
				failErr(w, err)
				return
			}
			_, err = io.Copy(out, tr)
			out.Close()
			if err != nil {
				failErr(w, bad("the backup file is damaged"))
				return
			}
		}
	}
	ownTree(dir)
	a.mu.Lock()
	delete(a.disk, id)
	a.mu.Unlock()
	ok(w)
}
