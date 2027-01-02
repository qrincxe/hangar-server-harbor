#!/usr/bin/env bash
# Diagnoses a MinePanel installation and rebuilds its services. Never deletes data.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
need_root

info "Diagnostics"
command -v docker >/dev/null 2>&1 && printf '    Docker:        %s\n' "$(docker --version)" || warn "Docker is not installed."
systemctl is-active --quiet docker && printf '    Docker daemon: running\n' || warn "The Docker daemon is not running."
[ -f "$REPO_DIR/.env" ] && printf '    .env:          present\n' || warn ".env is missing."
for key in POSTGRES_PASSWORD SETUP_TOKEN; do
  [ -n "$(env_get "$key")" ] || warn "$key is empty in .env."
done
env_warn_dollars
printf '    Data folder:   %s (%s used)\n' "$DATA_DIR" "$(du -sh "$DATA_DIR" 2>/dev/null | cut -f1)"
printf '    Free disk:     %s\n' "$(df -h --output=avail / | tail -n1 | tr -d ' ')"
for port in 80 443; do
  if ss -ltn "sport = :$port" 2>/dev/null | grep -q LISTEN; then
    printf '    Port %-4s      in use\n' "$port"
  else
    printf '    Port %-4s      free\n' "$port"
  fi
done

info "Repairing"
install_docker
systemctl enable --now docker
mkdir -p "$DATA_DIR"
[ -f "$REPO_DIR/.env" ] || die ".env is missing. Run: sudo bash install.sh"
chmod 600 "$REPO_DIR/.env"
compose up -d --build --remove-orphans --force-recreate

if wait_healthy; then
  info "MinePanel is healthy."
  compose ps
else
  warn "Still unhealthy. Logs:"
  compose logs --tail 60 || true
  exit 1
fi
