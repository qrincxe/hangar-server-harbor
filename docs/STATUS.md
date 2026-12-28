# Feature status

What works today, and what from the product specification is not built yet. Nothing in the
self-hosted build is simulated: unbuilt features are simply absent from the UI.

## Built

- First-time setup with a setup code, sign-in, sessions, password change, admin password
  reset (UI and `minepanel reset-password`), roles and per-server permissions, audit log.
- Dashboard with live server, node, memory, CPU, storage, network and player figures.
- Guided tour on first visit, getting-started checklist built from real panel state, in-app Guide page, quick search (Ctrl K) and a three-step first-time setup.
- Server creation wizard (8 server types, live version lists, Java selection, resource
  validation, automatic port allocation) with install progress.
- Per server: overview, live console with command history, file manager (browse, upload,
  download, edit, rename, delete, new file/folder, unzip, search), players (online, ops,
  whitelist, bans, kick, history), server.properties editor, plugins or mods (Modrinth,
  Hangar; search, versions, compatibility check, dependencies, checksum, updates, remove),
  backups (create, restore, download, delete), schedules (restart, backup with retention,
  command, start, stop), settings (version, Java, limits, environment, restart policy).
- Player Management (side menu): every player the active world knows, with search by name or
  UUID, online/offline filter and sorting; per player an overview, a Minecraft-style inventory
  and Ender Chest (add, remove, move, change quantity, clear), statistics, potion effects,
  history, and actions (teleport, heal, feed, kill, freeze, god mode, game mode, exact health,
  experience). Read from the world's player and statistics files; changed through fixed console
  commands while the player is online; needs no plugin. Works with the `players` permission and
  every change is written to the audit log with the player's name.
- Multi-node: add node with a short-lived token, remote agent, health, maintenance mode,
  reconnect, removal.
- install / update / repair / uninstall scripts and Docker Compose.

## Not built yet

- Player Management limits, because Minecraft has no command for them: ping, an exact hunger
  level, flight (available only when EssentialsX is installed), and changing a player who is
  offline. A companion plugin would be needed for these.
- SFTP access per server.
- MySQL/MariaDB database management.
- Importing existing servers and migrating servers between nodes.
- Notifications and alerts (crash, node offline, resource thresholds, plugin updates).
- API keys with scoped permissions, and generated REST documentation.
- User invitations by email (users are created by an administrator with a password).
- Agent self-update from the panel (re-run the node command to update an agent).
- Hard disk quotas: the disk allowance is shown and flagged when exceeded, not enforced.
- CurseForge as a mod source.
- Automatic backup before a plugin or mod update.
- Redis (not needed by anything built so far).

## Not verified in the build environment

World management is covered by unit tests only: creating and regenerating worlds on a real
server has not been tried. The BlueMap viewer was checked against a real Paper 1.21.4 server
with BlueMap 5.14, served through the panel's sandboxed map link, but not on a VPS install
behind Caddy and Docker.

The panel and agent were compiled, unit-tested and exercised end to end against a real
PostgreSQL database (setup, sign-in, permissions, files, plugin search and install from
Modrinth and Hangar, backups, schedules, console connection). The environment had no Docker,
so starting real Minecraft containers, the Docker image builds and the install scripts have
not been run yet. Expect to shake out issues on the first real installation.
