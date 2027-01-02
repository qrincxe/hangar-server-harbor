#!/usr/bin/env bash
# MinePanel installer for Ubuntu and Debian. Safe to run again: it never overwrites existing
# secrets, databases or Minecraft server data.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
need_root

info "Checking this machine..."
[ -r /etc/os-release ] || die "Unsupported system: /etc/os-release is missing."
. /etc/os-release
case "${ID:-}" in
  ubuntu) dpkg --compare-versions "${VERSION_ID:-0}" ge 22.04 || die "Ubuntu 22.04 or newer is required." ;;
  debian) dpkg --compare-versions "${VERSION_ID:-0}" ge 11 || die "Debian 11 or newer is required." ;;
  *) die "MinePanel supports Ubuntu and Debian. Found: ${PRETTY_NAME:-unknown}." ;;
esac
case "$(uname -m)" in x86_64 | aarch64) ;; *) die "Unsupported CPU architecture: $(uname -m)." ;; esac

mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
disk_gb=$(df -BG --output=avail / | tail -n1 | tr -dc '0-9')
cores=$(nproc)
[ "$mem_mb" -ge 1800 ] || die "At least 2 GB of memory is required (found ${mem_mb} MB)."
[ "$disk_gb" -ge 10 ] || die "At least 10 GB of free disk space is required (found ${disk_gb} GB)."
[ "$mem_mb" -ge 3800 ] || warn "Only ${mem_mb} MB of memory: enough for the panel and one small server."
info "${PRETTY_NAME}, ${cores} CPU cores, ${mem_mb} MB memory, ${disk_gb} GB free."

info "Installing required packages..."
export DEBIAN_FRONTEND=noninteractive
apt_get update -qq
apt_get install -y -qq ca-certificates curl openssl git >/dev/null
install_docker

mkdir -p "$DATA_DIR"
chmod 750 "$DATA_DIR"

if [ ! -f "$REPO_DIR/.env" ]; then
  info "Creating .env with fresh secrets..."
  cp "$REPO_DIR/.env.example" "$REPO_DIR/.env"
  chmod 600 "$REPO_DIR/.env"
fi
[ -n "$(env_get POSTGRES_PASSWORD)" ] || env_set POSTGRES_PASSWORD "$(openssl rand -hex 24)"
[ -n "$(env_get SETUP_TOKEN)" ] || env_set SETUP_TOKEN "$(openssl rand -hex 16)"
if [ -z "$(env_get PUBLIC_HOST)" ]; then
  ip="$(curl -4 -fsS --max-time 8 https://api.ipify.org 2>/dev/null || true)"
  [ -n "$ip" ] || ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
  [ -z "$ip" ] || env_set PUBLIC_HOST "$ip"
fi
if [ -z "$(env_get HANGAR_API_TOKEN)" ] && [ -t 0 ]; then
  printf 'Paper Hangar API key (optional, press Enter to skip; input is hidden): '
  read -rs hangar || true
  printf '\n'
  [ -z "${hangar:-}" ] || env_set HANGAR_API_TOKEN "$hangar"
fi
chmod 600 "$REPO_DIR/.env"
env_warn_dollars

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  info "Opening firewall ports (web 80/443, Minecraft 25565-25665)..."
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw allow 25565:25665/tcp >/dev/null
  ufw allow 25565:25665/udp >/dev/null
fi

info "Building and starting MinePanel (the first build takes a few minutes)..."
compose up -d --build --remove-orphans

if wait_healthy; then
  host="$(env_get PUBLIC_HOST)"
  site="$(env_get SITE_ADDRESS)"
  url="http://${host:-YOUR_SERVER_IP}"
  case "$site" in :80 | "") ;; :*) url="$url$site" ;; *) url="https://$site" ;; esac
  printf '\n'
  info "MinePanel is running."
  printf '    Dashboard:   %s\n' "$url"
  printf '    Setup code:  %s\n\n' "$(env_get SETUP_TOKEN)"
  printf 'Open the dashboard and create your administrator account with the setup code.\n'
  printf 'Settings are in %s/.env. After editing it, run: sudo bash installer/update.sh\n' "$REPO_DIR"
else
  warn "MinePanel did not become healthy in time. Recent logs:"
  compose logs --tail 40 panel web proxy || true
  die "Fix the problem above, then run: sudo bash installer/repair.sh"
fi
