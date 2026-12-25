#!/usr/bin/env bash
# Connects an extra VPS to a MinePanel installation as a node.
# Usage (the panel's Nodes page generates the exact command):
#   curl -fsSL https://PANEL/install-agent.sh | sudo bash -s -- --panel https://PANEL --token TOKEN [--host PUBLIC_IP]
set -euo pipefail

panel="" token="" host=""
while [ $# -gt 0 ]; do
  case "$1" in
    --panel) panel="${2:-}"; shift 2 ;;
    --token) token="${2:-}"; shift 2 ;;
    --host) host="${2:-}"; shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done
[ "$(id -u)" -eq 0 ] || { echo "Run as root (use sudo)." >&2; exit 1; }
[ -n "$panel" ] && [ -n "$token" ] || { echo "--panel and --token are required." >&2; exit 2; }
panel="${panel%/}"

case "$(uname -m)" in
  x86_64) arch=amd64 ;;
  aarch64) arch=arm64 ;;
  *) echo "Unsupported CPU architecture: $(uname -m)" >&2; exit 1 ;;
esac

if ! command -v docker >/dev/null 2>&1; then
  echo "==> Installing Docker Engine..."
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

echo "==> Downloading the MinePanel agent..."
tmp="$(mktemp)"
curl -fsSL "$panel/downloads/minepanel-agent-linux-$arch" -o "$tmp"
systemctl stop minepanel-agent 2>/dev/null || true
install -m 0755 "$tmp" /usr/local/bin/minepanel-agent
rm -f "$tmp"
mkdir -p /var/lib/minepanel
chmod 750 /var/lib/minepanel

echo "==> Registering with the panel..."
if [ -n "$host" ]; then
  /usr/local/bin/minepanel-agent register --panel "$panel" --token "$token" --host "$host"
else
  /usr/local/bin/minepanel-agent register --panel "$panel" --token "$token"
fi

cat > /etc/systemd/system/minepanel-agent.service <<'UNIT'
[Unit]
Description=MinePanel node agent
After=network-online.target docker.service
Wants=network-online.target
Requires=docker.service

[Service]
ExecStart=/usr/local/bin/minepanel-agent run
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now minepanel-agent

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 8443/tcp >/dev/null
  ufw allow 25565:25665/tcp >/dev/null
  ufw allow 25565:25665/udp >/dev/null
fi

echo "==> Done. This machine will show as online in the panel within a few seconds."
echo "    The panel must be able to reach this machine on TCP port 8443."
