package agent

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Docker is a minimal Docker Engine API client over the local unix socket. The socket is
// never exposed over the network: the agent only offers the fixed operations in this package.
type Docker struct {
	http *http.Client
}

func NewDocker(socket string) *Docker {
	return &Docker{http: &http.Client{Transport: &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "unix", socket)
		},
	}}}
}

type dockerError struct {
	Status  int
	Message string
}

func (e *dockerError) Error() string { return fmt.Sprintf("docker: %s (%d)", e.Message, e.Status) }

func isNotFound(err error) bool {
	var de *dockerError
	return errors.As(err, &de) && de.Status == http.StatusNotFound
}

func (d *Docker) do(ctx context.Context, method, path string, body any) (*http.Response, error) {
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, "http://docker"+path, rd)
	if err != nil {
		return nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := d.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("docker is not reachable: %w", err)
	}
	if res.StatusCode >= 400 {
		defer res.Body.Close()
		raw, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
		var m struct {
			Message string `json:"message"`
		}
		_ = json.Unmarshal(raw, &m)
		if m.Message == "" {
			m.Message = strings.TrimSpace(string(raw))
		}
		return nil, &dockerError{Status: res.StatusCode, Message: m.Message}
	}
	return res, nil
}

func (d *Docker) call(ctx context.Context, method, path string, body, out any) error {
	res, err := d.do(ctx, method, path, body)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if out != nil {
		return json.NewDecoder(res.Body).Decode(out)
	}
	_, _ = io.Copy(io.Discard, res.Body)
	return nil
}

// Pull downloads an image, reporting human-readable progress.
func (d *Docker) Pull(ctx context.Context, image, tag string, progress func(string)) error {
	res, err := d.do(ctx, "POST", "/images/create?fromImage="+url.QueryEscape(image)+"&tag="+url.QueryEscape(tag), nil)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	sc := bufio.NewScanner(res.Body)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		var m struct {
			Status string `json:"status"`
			Error  string `json:"error"`
		}
		if json.Unmarshal(sc.Bytes(), &m) != nil {
			continue
		}
		if m.Error != "" {
			return errors.New(m.Error)
		}
		if m.Status != "" {
			progress(m.Status)
		}
	}
	return sc.Err()
}

type containerState struct {
	Status    string `json:"Status"`
	Running   bool   `json:"Running"`
	ExitCode  int    `json:"ExitCode"`
	StartedAt string `json:"StartedAt"`
	Health    *struct {
		Status string `json:"Status"`
	} `json:"Health"`
}

func (d *Docker) Inspect(ctx context.Context, name string) (*containerState, error) {
	var out struct {
		State containerState `json:"State"`
	}
	if err := d.call(ctx, "GET", "/containers/"+name+"/json", nil, &out); err != nil {
		return nil, err
	}
	return &out.State, nil
}

type rawStats struct {
	CPU struct {
		Usage struct {
			Total uint64 `json:"total_usage"`
		} `json:"cpu_usage"`
		System uint64 `json:"system_cpu_usage"`
		Online int    `json:"online_cpus"`
	} `json:"cpu_stats"`
	Memory struct {
		Usage uint64            `json:"usage"`
		Limit uint64            `json:"limit"`
		Stats map[string]uint64 `json:"stats"`
	} `json:"memory_stats"`
	Networks map[string]struct {
		Rx uint64 `json:"rx_bytes"`
		Tx uint64 `json:"tx_bytes"`
	} `json:"networks"`
}

func (d *Docker) Stats(ctx context.Context, name string) (*rawStats, error) {
	var out rawStats
	if err := d.call(ctx, "GET", "/containers/"+name+"/stats?stream=false&one-shot=true", nil, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (d *Docker) Create(ctx context.Context, name string, config map[string]any) error {
	return d.call(ctx, "POST", "/containers/create?name="+url.QueryEscape(name), config, nil)
}

func (d *Docker) Action(ctx context.Context, name, action string) error {
	path := "/containers/" + name + "/" + action
	if action == "stop" || action == "restart" {
		path += "?t=60"
	}
	return d.call(ctx, "POST", path, nil, nil)
}

func (d *Docker) Remove(ctx context.Context, name string) error {
	err := d.call(ctx, "DELETE", "/containers/"+name+"?force=true", nil, nil)
	if isNotFound(err) {
		return nil
	}
	return err
}

// Exec runs a fixed command inside a container and returns its combined output.
func (d *Docker) Exec(ctx context.Context, name string, cmd []string) (string, error) {
	var created struct {
		ID string `json:"Id"`
	}
	if err := d.call(ctx, "POST", "/containers/"+name+"/exec", map[string]any{
		"AttachStdout": true, "AttachStderr": true, "Cmd": cmd,
	}, &created); err != nil {
		return "", err
	}
	res, err := d.do(ctx, "POST", "/exec/"+created.ID+"/start", map[string]any{"Detach": false, "Tty": false})
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	out, err := io.ReadAll(io.LimitReader(&demux{r: res.Body}, 256*1024))
	return string(out), err
}

// Logs follows a container's output. The returned reader yields plain text.
func (d *Docker) Logs(ctx context.Context, name string, tail int, since time.Time) (io.ReadCloser, error) {
	q := fmt.Sprintf("/containers/%s/logs?follow=1&stdout=1&stderr=1&tail=%d", name, tail)
	if !since.IsZero() {
		q += fmt.Sprintf("&since=%d", since.Unix())
	}
	res, err := d.do(ctx, "GET", q, nil)
	if err != nil {
		return nil, err
	}
	return struct {
		io.Reader
		io.Closer
	}{&demux{r: res.Body}, res.Body}, nil
}

// demux strips Docker's 8-byte stream frame headers (non-TTY containers).
type demux struct {
	r    io.Reader
	left uint32
}

func (m *demux) Read(p []byte) (int, error) {
	for m.left == 0 {
		var hdr [8]byte
		if _, err := io.ReadFull(m.r, hdr[:]); err != nil {
			return 0, err
		}
		m.left = binary.BigEndian.Uint32(hdr[4:])
	}
	if uint32(len(p)) > m.left {
		p = p[:m.left]
	}
	n, err := m.r.Read(p)
	m.left -= uint32(n)
	return n, err
}
