# Connecting more machines (nodes)

1. In the panel open **Nodes > Add node**, name it, and copy the command shown.
2. On the new VPS (Ubuntu or Debian, as root) paste the command. It installs Docker, the
   `minepanel-agent` service, and registers with the panel using a one-time code that expires
   after 15 minutes.
3. The node appears as online within a few seconds and can be chosen when creating servers.

Requirements:

- The panel must reach the node on TCP **8443**. Players reach servers on **25565 and up**.
- If the node's public address differs from the one the panel sees, add `--host <address>` to
  the command.
- Set `PANEL_URL` in the panel's `.env` when the panel is not opened on its public address.

Agent files: `/usr/local/bin/minepanel-agent`, `/etc/minepanel-agent/` (secret, certificate),
`/var/lib/minepanel/` (server data). Logs: `journalctl -u minepanel-agent -f`.
"Reconnect agent" in the node's menu issues a new command if the agent was reinstalled.
