package panel

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// The live map is BlueMap's own web page, made of files inside the Minecraft server's folder.
// Anyone who can edit that folder could plant a script there, so the page must never run with
// the panel's login. It is therefore opened through a short-lived link instead of the session
// cookie, and every response is sandboxed: the browser treats it as a foreign site that cannot
// read cookies or call the panel API.

const (
	mapIdle = 30 * time.Minute // a link dies after this long without use
	mapLife = 12 * time.Hour   // and never outlives this, however busy
)

type mapSession struct {
	serverID string
	node     nodeRow
	used     time.Time
	created  time.Time
}

func (s *mapSession) alive(now time.Time) bool {
	return now.Sub(s.used) < mapIdle && now.Sub(s.created) < mapLife
}

func (a *App) handleMapSession(w http.ResponseWriter, r *http.Request, u *User) {
	s, n, found := a.access(w, r, u, "worlds")
	if !found {
		return
	}
	if n.URL == "" {
		fail(w, http.StatusBadGateway, "This node's agent has not connected yet")
		return
	}
	token, now := randomHex(24), time.Now()
	a.mapMu.Lock()
	if a.mapSessions == nil {
		a.mapSessions = map[string]*mapSession{}
	}
	for key, old := range a.mapSessions {
		if !old.alive(now) {
			delete(a.mapSessions, key)
		}
	}
	a.mapSessions[token] = &mapSession{serverID: s.ID, node: *n, used: now, created: now}
	a.mapMu.Unlock()
	reply(w, http.StatusOK, map[string]string{"url": "/api/v1/map/" + token + "/"})
}

// A sandboxed page has no storage of its own, and BlueMap stops loading without one. This
// gives it a throwaway in-memory replacement.
const mapStorageShim = `<script>(function(){try{window.localStorage.getItem("x")}catch(e){var m={};Object.defineProperty(window,"localStorage",{configurable:true,value:{getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null},setItem:function(k,v){m[k]=String(v)},removeItem:function(k){delete m[k]},clear:function(){m={}},key:function(i){return Object.keys(m)[i]||null},get length(){return Object.keys(m).length}}})}})()</script>`

func (a *App) handleMapFile(w http.ResponseWriter, r *http.Request) {
	now := time.Now()
	a.mapMu.Lock()
	session := a.mapSessions[r.PathValue("token")]
	if session != nil && session.alive(now) {
		session.used = now
	} else {
		session = nil
	}
	a.mapMu.Unlock()

	h := w.Header()
	h.Set("Content-Security-Policy", "sandbox allow-scripts allow-pointer-lock; frame-ancestors 'self'")
	h.Set("Access-Control-Allow-Origin", "*")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Cache-Control", "private, no-cache")
	if session == nil {
		http.Error(w, "This map link has expired. Open the Map tab again.", http.StatusUnauthorized)
		return
	}
	target, err := url.Parse(session.node.URL)
	if err != nil {
		http.Error(w, "The map is not reachable right now.", http.StatusBadGateway)
		return
	}
	rest := r.PathValue("path")
	isPage := rest == "" || strings.HasSuffix(rest, "/") || strings.HasSuffix(rest, "index.html")
	proxy := &httputil.ReverseProxy{
		Transport: transportFor(&session.node),
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(target)
			pr.Out.URL.Path = "/v1/servers/" + session.serverID + "/map/files/" + rest
			pr.Out.URL.RawPath = ""
			pr.Out.URL.RawQuery = ""
			pr.Out.Header.Del("Cookie")
			pr.Out.Header.Set("Authorization", "Bearer "+session.node.Secret)
			if isPage {
				// The page is edited below, so ask for it whole and uncompressed.
				for _, name := range []string{"Accept-Encoding", "Range", "If-Modified-Since", "If-None-Match"} {
					pr.Out.Header.Del(name)
				}
			}
		},
		ModifyResponse: func(res *http.Response) error {
			for _, name := range []string{"Set-Cookie", "Content-Security-Policy", "Access-Control-Allow-Origin", "Referrer-Policy", "Cache-Control"} {
				res.Header.Del(name)
			}
			if !isPage || res.StatusCode != http.StatusOK || res.Header.Get("Content-Encoding") != "" {
				return nil
			}
			body, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
			_ = res.Body.Close()
			if err != nil {
				return err
			}
			if i := bytes.Index(body, []byte("<head>")); i >= 0 {
				at := i + len("<head>")
				body = append(body[:at:at], append([]byte(mapStorageShim), body[at:]...)...)
			}
			res.Body = io.NopCloser(bytes.NewReader(body))
			res.ContentLength = int64(len(body))
			res.Header.Set("Content-Length", strconv.Itoa(len(body)))
			res.Header.Del("Last-Modified")
			res.Header.Del("Etag")
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) {
			http.Error(w, "The map is not reachable right now.", http.StatusBadGateway)
		},
	}
	proxy.ServeHTTP(w, r)
}
