# MinePanel

**Your Minecraft Servers. Your Infrastructure. Your Control.**

A self-hosted panel for creating and managing Minecraft servers on your own VPS or
dedicated machines. Each server runs in its own isolated Docker container.

## Install on a VPS (Ubuntu 22.04+ or Debian 11+)

```sh
git clone https://github.com/YOUR_USERNAME/minepanel.git
cd minepanel
sudo bash install.sh
```

The installer checks the machine, installs Docker if needed, generates secrets into `.env`,
opens the firewall ports, builds everything and prints the dashboard address and a one-time
**setup code**. Open the dashboard and create the administrator account with that code.

### Or with Docker Compose directly

```sh
git clone https://github.com/YOUR_USERNAME/minepanel.git
cd minepanel
cp .env.example .env      # then fill in POSTGRES_PASSWORD and SETUP_TOKEN
sudo mkdir -p /var/lib/minepanel
docker compose up -d --build
```

## Day-to-day commands

| Task | Command |
| --- | --- |
| Update, or apply changes to `.env` | `sudo bash update.sh` |
| Diagnose and rebuild | `sudo bash repair.sh` |
| Move the dashboard to another machine | `sudo bash move.sh pack`, then `sudo bash move.sh restore FILE` on the new one |
| Remove the panel, keep all data | `sudo bash uninstall.sh` |
| Reset a forgotten password | `docker compose exec panel minepanel reset-password <username>` |
| View logs | `docker compose logs -f panel` |

Settings live in `.env` (see `.env.example`). Set `SITE_ADDRESS` to a domain pointing at the
VPS to get automatic HTTPS. Put a Paper Hangar key in `HANGAR_API_TOKEN`; Modrinth needs none.
For CurseForge Bukkit plugins, add `CURSEFORGE_API_KEY` in the VPS’s private `.env`
and apply the panel update. Single-quote the value if it contains dollar signs, so Compose
does not expand it. The key never goes to the browser or plugin metadata; the panel sends it
only to CurseForge and transiently to authenticated node agents for CDN downloads.
Update separate nodes too: they need the CurseForge CDN download support.
Authors can disable third-party downloads; those releases show an external download link
instead of an automatic Install button. The Lovable demo intentionally does not use this key.

## Layout

| Path | What it is |
| --- | --- |
| `src/` | Web UI (React, TypeScript, Tailwind, shadcn/ui) |
| `backend/cmd/minepanel` | Panel service: REST API, auth, schedules (Go, PostgreSQL) |
| `backend/cmd/minepanel-agent` | Node agent for extra machines (Go) |
| `backend/internal/agent` | Docker isolation, files, console, worlds, live map files, backups, add-on installs |
| `installer/` | install / update / repair / uninstall scripts and Docker build files |
| `docs/` | Architecture, API, connecting nodes, feature status |

Start with [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/STATUS.md](docs/STATUS.md).
