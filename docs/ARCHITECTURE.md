# Architecture

```text
Browser ──HTTPS──> Caddy ──┬─> web    (UI, Node)            /
                           └─> panel  (Go API)              /api/*  /install-agent.sh  /downloads/*
                                 │  PostgreSQL (users, sessions, nodes, servers, schedules, audit)
                                 │
                                 ├─ loopback HTTP ──> embedded agent ──> Docker on this machine
                                 └─ pinned TLS :8443 ─> minepanel-agent ─> Docker on a remote node
```

## Panel (`backend/internal/panel`)

- Owns identity and policy: sessions, roles (admin, operator, user), per-server permissions,
  audit log, schedules, node registry. It never touches Docker or server files itself.
- Every server operation is: authenticate, check the permission, then call the server's node
  agent. File, console, player, properties and backup routes are reverse-proxied after the
  check (`proxyRules` in `servers.go` is the allowlist).
- Polls each agent every 5 seconds for host metrics and server states; the dashboard and
  server lists read that cache. Charts come from this in-memory history (15 minutes).

## Agent (`backend/internal/agent`)

- One code path for both modes. Standalone: started inside the panel process on
  `127.0.0.1` with a secret regenerated on every start. Multi-node: the `minepanel-agent`
  binary, TLS with a self-signed certificate whose SHA-256 fingerprint the panel pins at
  registration, authenticated by a bearer secret generated on the node.
- Exposes only predefined operations. There is no "run this shell command" endpoint and the
  Docker socket is never reachable over the network.
- Each Minecraft server is a container from `itzg/minecraft-server` (the tag selects the Java
  version) running as uid 1000 with all capabilities dropped, `no-new-privileges`, memory,
  CPU and PID limits, and only its own folder mounted. That image downloads the right server
  jar for Vanilla, Paper, Purpur, Spigot, Fabric, Forge, NeoForge and Quilt.
- Console commands go through the server's own RCON client inside the container; console
  output is the container log stream over a WebSocket.

## Data on a node

```text
/var/lib/minepanel/
  servers/<id>/     world, plugins, mods, server.properties (mounted as /data)
  backups/<id>/     backup-YYYY-MM-DD-HHMMSS.tar.gz
  meta/             container spec and add-on install records per server
  panel-backups/    .env and database dumps made by update.sh
```

## Security notes

- Passwords: bcrypt (cost 12). Sessions: random 256-bit token, only its SHA-256 is stored,
  HttpOnly + SameSite cookie, `Secure` behind HTTPS.
- CSRF: every non-GET API call must carry `X-Requested-With: MinePanel`; the console
  WebSocket must come from the panel's own origin.
- First administrator: requires `SETUP_TOKEN` and is created atomically only while no user
  exists. Public registration does not exist.
- Sign-in, setup and node registration attempts are limited per IP address.
- File paths are resolved inside the server's folder and symlinks that leave it are refused;
  zip and tar extraction go through the same check.
- Add-on downloads are restricted to Modrinth and Hangar hosts over HTTPS, capped at 256 MB,
  must be jars and must match the published SHA-512 / SHA-256.
- `HANGAR_API_TOKEN` is read only by the panel service and never sent to browsers.

## Web UI and the demo preview

The UI calls `/api/v1` on its own origin. `VITE_MINEPANEL_LIVE=1` (set by
`installer/docker/web.Dockerfile`) makes it talk to the real panel. Without it, as in the
Lovable preview where there is no VPS, `src/lib/api/demo.ts` answers with clearly labelled
sample data and the UI shows a demo banner. The self-hosted build never uses sample data.

## REST API

All routes are under `/api/v1`, JSON, cookie-authenticated; send `X-Requested-With: MinePanel`
on writes. The route table is `Handler()` in `backend/internal/panel/app.go`; request and
response shapes are the TypeScript types in `src/lib/api/types.ts`.
