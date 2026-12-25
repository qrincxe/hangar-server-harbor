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

install_docker() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    info "Docker is already installed."
    return
  fi
  info "Installing Docker Engine..."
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
