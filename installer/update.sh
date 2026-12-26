#!/usr/bin/env bash
# Updates MinePanel to the latest code and applies changes made to .env.
# Minecraft servers keep running; their data and the database are never touched.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
need_root
[ -f "$REPO_DIR/.env" ] || die "MinePanel is not installed here. Run: sudo bash install.sh"

stamp="$(date +%Y%m%d-%H%M%S)"
backup_dir="$DATA_DIR/panel-backups"
mkdir -p "$backup_dir"
chmod 700 "$backup_dir"
info "Backing up configuration and database to $backup_dir..."
cp "$REPO_DIR/.env" "$backup_dir/env-$stamp"
chmod 600 "$backup_dir/env-$stamp"
if compose exec -T db pg_dump -U minepanel minepanel 2>/dev/null | gzip > "$backup_dir/db-$stamp.sql.gz"; then
  chmod 600 "$backup_dir/db-$stamp.sql.gz"
else
  rm -f "$backup_dir/db-$stamp.sql.gz"
  warn "The database is not running, so no database backup was made."
fi
previous="$(git -C "$REPO_DIR" rev-parse HEAD 2>/dev/null || true)"

if [ -d "$REPO_DIR/.git" ]; then
  info "Fetching the latest version..."
  git -C "$REPO_DIR" pull --ff-only || warn "Could not pull automatically. Continuing with the code already here."
fi

info "Rebuilding and restarting..."
compose up -d --build --remove-orphans
# The web address rules are a mounted file, so the running proxy has to be told to re-read them.
compose exec -T proxy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || compose restart proxy >/dev/null 2>&1 || true
if wait_healthy; then
  info "MinePanel is up to date."
else
  warn "The new version did not start correctly."
  [ -z "$previous" ] || printf 'To roll back the code: git -C %s reset --hard %s && sudo bash installer/update.sh\n' "$REPO_DIR" "$previous"
  printf 'Database backup from before this update: %s/db-%s.sql.gz\n' "$backup_dir" "$stamp"
  exit 1
fi
