#!/usr/bin/env bash
# Removes the MinePanel services. Minecraft server files, backups and the panel database are
# kept unless you pass --purge and confirm.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
need_root

purge=0
[ "${1:-}" = "--purge" ] && purge=1

info "Stopping the MinePanel services..."
compose down --remove-orphans || true

servers="$(docker ps -aq --filter label=minepanel.server 2>/dev/null || true)"
if [ -n "$servers" ]; then
  printf 'Stop and remove the Minecraft server containers too? Their world files stay in %s. [y/N] ' "$DATA_DIR"
  read -r answer || answer=n
  case "$answer" in y | Y) docker rm -f $servers >/dev/null && info "Server containers removed." ;; *) info "Server containers left running." ;; esac
fi

if [ "$purge" -eq 1 ]; then
  warn "--purge permanently deletes ALL Minecraft worlds, backups and the panel database."
  printf 'Type DELETE EVERYTHING to continue: '
  read -r confirm || confirm=""
  if [ "$confirm" = "DELETE EVERYTHING" ]; then
    [ -z "$servers" ] || docker rm -f $servers >/dev/null 2>&1 || true
    compose down --volumes --remove-orphans || true
    rm -rf "$DATA_DIR"
    rm -f "$REPO_DIR/.env"
    info "All MinePanel data was deleted."
  else
    info "Nothing was deleted."
  fi
else
  info "MinePanel was removed. Kept: $DATA_DIR, the database volume and .env."
  printf 'Run "sudo bash install.sh" to bring it back, or "sudo bash installer/uninstall.sh --purge" to delete the data.\n'
fi
