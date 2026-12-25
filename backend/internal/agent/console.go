package agent

import (
	"bufio"
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/gorilla/websocket"
)

var upgrader = websocket.Upgrader{
	ReadBufferSize: 4096, WriteBufferSize: 16384,
	// Callers are already authenticated by bearer token; browsers never reach the agent directly.
	CheckOrigin: func(*http.Request) bool { return true },
}

func cleanCommand(c string) (string, error) {
	c = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(c), "/"))
	if c == "" || len(c) > 1000 || strings.ContainsAny(c, "\n\r\x00") {
		return "", bad("invalid command")
	}
	return c, nil
}

func (a *Agent) handleCommand(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Command string `json:"command"`
	}
	if err := decode(r, &body); err != nil {
		failErr(w, err)
		return
	}
	cmd, err := cleanCommand(body.Command)
	if err != nil {
		failErr(w, err)
		return
	}
	out, err := a.rcon(r.PathValue("id"), cmd)
	if err != nil {
		failErr(w, conflict("the server did not accept the command. Is it running?"))
		return
	}
	reply(w, http.StatusOK, map[string]string{"output": strings.TrimSpace(colorCodes.ReplaceAllString(out, ""))})
}

func (a *Agent) handleConsole(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	out := make(chan string, 512)
	send := func(line string) {
		select {
		case out <- line:
		case <-ctx.Done():
		}
	}

	// Writer: the only goroutine that writes to the socket.
	go func() {
		ping := time.NewTicker(25 * time.Second)
		defer ping.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case line := <-out:
				_ = conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
				if conn.WriteMessage(websocket.TextMessage, []byte(line)) != nil {
					cancel()
					return
				}
			case <-ping.C:
				_ = conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
				if conn.WriteMessage(websocket.PingMessage, nil) != nil {
					cancel()
					return
				}
			}
		}
	}()

	// Log follower: reconnects whenever the container stops and starts again.
	go func() {
		tail, since, waiting := 300, time.Time{}, false
		for ctx.Err() == nil {
			stream, err := a.docker.Logs(ctx, containerName(id), tail, since)
			if err != nil {
				if !waiting {
					send("[MinePanel] The server is not running yet.")
					waiting = true
				}
				sleep(ctx, 3*time.Second)
				continue
			}
			sc := bufio.NewScanner(stream)
			sc.Buffer(make([]byte, 64*1024), 1024*1024)
			for sc.Scan() {
				waiting = false
				send(colorCodes.ReplaceAllString(strings.TrimRight(sc.Text(), "\r"), ""))
			}
			stream.Close()
			tail, since = 0, time.Now()
			if !waiting && ctx.Err() == nil {
				send("[MinePanel] The server stopped.")
				waiting = true
			}
			sleep(ctx, 3*time.Second)
		}
	}()

	conn.SetReadLimit(4096)
	for {
		_, msg, err := conn.ReadMessage()
		if err != nil {
			return
		}
		cmd, err := cleanCommand(string(msg))
		if err != nil {
			continue
		}
		send("> " + cmd)
		res, err := a.rcon(id, cmd)
		if err != nil {
			send("[MinePanel] The command could not be sent. Is the server running?")
			continue
		}
		for _, line := range strings.Split(strings.TrimSpace(colorCodes.ReplaceAllString(res, "")), "\n") {
			if line != "" {
				send(line)
			}
		}
	}
}

func sleep(ctx context.Context, d time.Duration) {
	select {
	case <-ctx.Done():
	case <-time.After(d):
	}
}
