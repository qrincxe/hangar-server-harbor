#!/usr/bin/env bash
# Shared helpers for the MinePanel scripts.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR=/var/lib/minepanel

info() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!!\033[0m  %s\n' "$*" >&2; }
die() { printf '\033[1;31mxx\033[0m  %s\n' "$*" >&2; exit 1; }

need_root() { [ "$(id -u)" -eq 0 ] || die "Run this script as root (use sudo)."; }

compose() { (cd "$REPO_DIR" && docker compose "$@"); }

env_get() { grep -E "^$1=" "$REPO_DIR/.env" 2>/dev/null | head -n1 | cut -d= -f2- || true; }

# env_set KEY VALUE: replaces the line when it exists, appends otherwise.
env_set() {
  local key="$1" value="$2" file="$REPO_DIR/.env" tmp
  tmp="$(mktemp)"
  grep -vE "^$key=" "$file" > "$tmp" || true
  printf '%s=%s\n' "$key" "$value" >> "$tmp"
  cat "$tmp" > "$file"
  rm -f "$tmp"
}

# env_dollar_keys: .env keys whose value contains a $ character. Docker Compose expands those
# as variable references and silently replaces them with nothing, so a secret can arrive at the
# panel cut short. Only the key names are printed, never the values.
env_dollar_keys() {
  [ -f "$REPO_DIR/.env" ] || return 0
  sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*[$].*/\1/p' "$REPO_DIR/.env"
}

env_warn_dollars() {
  local keys
  keys="$(env_dollar_keys)"
  [ -n "$keys" ] || return 0
  warn "These settings contain a \$ character, which Docker Compose would cut short:"
  printf '    %s\n' $keys >&2
  warn "Open $REPO_DIR/.env and wrap each of those values in single quotes, then run: sudo bash update.sh"
}

# apt_busy: is something else already using the package system? Ubuntu's automatic updater holds
# the dpkg lock for minutes after a fresh boot, which makes apt-get fail outright.
apt_busy() {
  if command -v fuser >/dev/null 2>&1 &&
     fuser /var/lib/dpkg/lock-frontend /var/lib/apt/lists/lock /var/cache/apt/archives/lock >/dev/null 2>&1; then
    return 0
  fi
  if pgrep -x unattended-upgr >/dev/null 2>&1 ||
     pgrep -x apt-get >/dev/null 2>&1 ||
     pgrep -x apt >/dev/null 2>&1; then
    return 0
  fi
  return 1
}

# wait_apt: block until the automatic updater has finished, up to 10 minutes.
wait_apt() {
  local i
  for i in $(seq 1 120); do
    apt_busy || return 0
    if [ "$i" -eq 1 ]; then
      info "Waiting for the automatic updater to finish its own work..."
    fi
    sleep 5
  done
  warn "The package lock is still held after 10 minutes."
  return 1
}

# apt_get: run apt-get, waiting for the automatic updater first instead of failing on its lock.
apt_get() {
  wait_apt || true
  apt-get "$@" ||
    die "Could not install packages: the automatic updater may still be running. Wait a minute and run this script again."
}

install_docker() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    info "Docker is already installed."
    return
  fi
  info "Installing Docker Engine..."
  wait_apt || true
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
  docker compose version >/dev/null 2>&1 || die "Docker was installed but the compose plugin is missing."
}

wait_healthy() {
  info "Waiting for MinePanel to become healthy..."
  local i
  for i in $(seq 1 90); do
    if compose exec -T panel minepanel healthcheck >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}
