#!/usr/bin/env bash
# Moves the MinePanel dashboard to another machine without losing accounts, servers or node
# connections. Extra nodes keep running and do not need to be connected again.
#   Old machine:  sudo bash move.sh pack [--with-servers]
#   New machine:  sudo bash move.sh restore FILE [--ip] [--force]
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
need_root
umask 077

usage() {
  cat <<'USAGE'
Usage:
  sudo bash move.sh pack [--with-servers]
      Run on the OLD dashboard machine. Writes one file holding the settings and the database.
      --with-servers also packs the Minecraft servers stored on this machine itself.

  sudo bash move.sh restore FILE [--ip] [--force]
      Run on the NEW dashboard machine, inside a fresh copy of MinePanel.
      --ip     serve the dashboard on this machine's IP address instead of the old domain.
      --force  replace a MinePanel that is already set up here (its settings and database
               are saved first).
USAGE
  exit 1
}

db_ready() {
  local i
  for i in $(seq 1 60); do
    compose exec -T db pg_isready -U minepanel -d minepanel >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}
psql_db() { compose exec -T db psql -v ON_ERROR_STOP=1 -q -U minepanel -d minepanel "$@"; }
table_count() { psql_db -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'" | tr -dc '0-9'; }

cmd="${1:-}"
[ $# -gt 0 ] && shift
stamp="$(date +%Y%m%d-%H%M%S)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

case "$cmd" in
  pack)
    with_servers=0
    for arg in "$@"; do
      case "$arg" in --with-servers) with_servers=1 ;; *) usage ;; esac
    done
    [ -f "$REPO_DIR/.env" ] || die "MinePanel is not installed here."
    out="/root/minepanel-move-$stamp.tar.gz"

    info "Packing settings and database..."
    cp "$REPO_DIR/.env" "$work/env"
    compose exec -T db pg_dump -U minepanel --no-owner minepanel | gzip > "$work/db.sql.gz" ||
      die "Could not read the database. Start MinePanel first: sudo bash update.sh"

    local_servers="$(psql_db -tAc "SELECT count(*) FROM servers s JOIN nodes n ON n.id = s.node_id WHERE n.is_local" 2>/dev/null | tr -dc '0-9' || true)"
    if [ "$with_servers" -eq 1 ]; then
      info "Packing the Minecraft servers stored on this machine (this can take a while)..."
      [ "${local_servers:-0}" -eq 0 ] || warn "Stop those servers first if you want their latest world changes included."
      tar -C "$DATA_DIR" --exclude=./panel-backups -czf "$work/data.tar.gz" .
    elif [ "${local_servers:-0}" -gt 0 ]; then
      warn "$local_servers Minecraft server(s) run on this machine itself. Their files are NOT in this pack."
      warn "To take them along, run: sudo bash move.sh pack --with-servers"
    fi

    tar -C "$work" -czf "$out" .
    chmod 600 "$out"
    printf '\n'
    info "Done: $out ($(du -h "$out" | cut -f1))"
    printf 'This file contains your passwords and keys. Copy it straight to the new machine, e.g.:\n'
    printf '    scp %s root@NEW_SERVER_IP:/root/\n' "$out"
    printf 'Then on the new machine, inside a fresh copy of MinePanel:\n'
    printf '    sudo bash move.sh restore /root/%s --ip\n' "$(basename "$out")"
    printf 'Leave out --ip to keep the same domain. Delete the file on both machines afterwards.\n'
    ;;

  restore)
    file=""
    ip_mode=0
    force=0
    for arg in "$@"; do
      case "$arg" in
        --ip) ip_mode=1 ;;
        --force) force=1 ;;
        -*) usage ;;
        *) [ -z "$file" ] || usage; file="$arg" ;;
      esac
    done
    [ -n "$file" ] || usage
    [ -f "$file" ] || die "File not found: $file"
    tar -xzf "$file" -C "$work" || die "This file could not be opened."
    [ -f "$work/env" ] && [ -f "$work/db.sql.gz" ] || die "This is not a MinePanel move file."

    if [ -f "$REPO_DIR/.env" ]; then
      [ "$force" -eq 1 ] || die "MinePanel is already set up here. Add --force to replace it with the moved one."
      mkdir -p "$DATA_DIR/panel-backups"
      chmod 700 "$DATA_DIR/panel-backups"
      cp "$REPO_DIR/.env" "$DATA_DIR/panel-backups/env-before-move-$stamp"
      info "Current settings saved to $DATA_DIR/panel-backups/env-before-move-$stamp"
    fi

    info "Installing required packages..."
    export DEBIAN_FRONTEND=noninteractive
    apt_get update -qq
    apt_get install -y -qq ca-certificates curl openssl git >/dev/null
    install_docker

    info "Restoring settings..."
    cp "$work/env" "$REPO_DIR/.env"
    chmod 600 "$REPO_DIR/.env"
    env_warn_dollars
    # The old machine's address no longer applies; the installer fills in this machine's own.
    env_set PUBLIC_HOST ""
    if [ "$ip_mode" -eq 1 ]; then
      env_set SITE_ADDRESS ":80"
      env_set PANEL_URL ""
    fi

    info "Restoring the database..."
    compose stop panel >/dev/null 2>&1 || true
    compose up -d db
    db_ready || die "The database did not start. Check: docker compose logs db"
    if [ "$(table_count)" -gt 0 ]; then
      [ "$force" -eq 1 ] || die "A MinePanel database already exists here. Add --force to replace it."
      mkdir -p "$DATA_DIR/panel-backups"
      chmod 700 "$DATA_DIR/panel-backups"
      compose exec -T db pg_dump -U minepanel minepanel | gzip > "$DATA_DIR/panel-backups/db-before-move-$stamp.sql.gz"
      info "Existing database saved to $DATA_DIR/panel-backups/db-before-move-$stamp.sql.gz"
      psql_db -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;' >/dev/null
    fi
    gunzip -c "$work/db.sql.gz" | psql_db >/dev/null || die "The database could not be restored."
    # A database volume left from an earlier install keeps its old password; match it to .env.
    pw="$(env_get POSTGRES_PASSWORD)"
    if printf '%s' "$pw" | grep -qE '^[A-Za-z0-9]+$'; then
      printf "ALTER USER minepanel PASSWORD '%s';\n" "$pw" | psql_db >/dev/null
    fi

    if [ -f "$work/data.tar.gz" ]; then
      info "Restoring Minecraft server files..."
      mkdir -p "$DATA_DIR"
      tar -xzf "$work/data.tar.gz" -C "$DATA_DIR"
    fi

    bash "$REPO_DIR/installer/install.sh"

    printf '\n'
    info "The dashboard has been moved."
    printf 'Sign in with your existing account (ignore the setup code above).\n'
    printf 'If a node shows as offline, allow this machine to reach it on port 8443 in the node'"'"'s firewall.\n'
    if [ "$ip_mode" -eq 0 ]; then
      site="$(env_get SITE_ADDRESS)"
      case "$site" in :* | "") ;; *) printf 'Point %s at this machine so the dashboard address keeps working.\n' "$site" ;; esac
    fi
    printf 'Once everything works, delete %s and switch off the old dashboard.\n' "$file"
    ;;

  *) usage ;;
esac
