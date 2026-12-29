// Shared API contract between the MinePanel web UI and the panel backend (backend/).

export type Role = "admin" | "operator" | "user";

export const PERMISSIONS = [
  "console",
  "power",
  "files",
  "plugins",
  "mods",
  "players",
  "worlds",
  "backups",
  "schedules",
  "settings",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export interface ServerAccess {
  serverId: string;
  permissions: Permission[];
}

export interface User {
  id: string;
  username: string;
  email: string;
  role: Role;
  createdAt: string;
  access: ServerAccess[];
}

export interface CreateUserInput {
  username: string;
  email: string;
  password: string;
  role: Role;
  access: ServerAccess[];
}

export interface Status {
  app: "minepanel";
  version: string;
  setupRequired: boolean;
  user: User | null;
  hangarConfigured: boolean;
  curseforgeConfigured?: boolean;
}

export interface NodeInfo {
  id: string;
  name: string;
  location: string;
  host: string;
  isLocal: boolean;
  maintenance: boolean;
  online: boolean;
  lastSeen: string | null;
  os: string;
  agentVersion: string;
  cpuCores: number;
  cpuPercent: number;
  memTotal: number;
  memUsed: number;
  diskTotal: number;
  diskUsed: number;
  netRx: number;
  netTx: number;
  serversTotal: number;
  serversRunning: number;
}

export interface NodeEnrollment {
  node: NodeInfo;
  command: string;
  expiresAt: string;
}

export type ServerStatus =
  | "installing"
  | "starting"
  | "running"
  | "stopping"
  | "stopped"
  | "crashed"
  | "unknown";

export const SOFTWARE = [
  "paper",
  "purpur",
  "vanilla",
  "spigot",
  "fabric",
  "forge",
  "neoforge",
  "quilt",
] as const;
export type Software = (typeof SOFTWARE)[number];

export interface ServerStats {
  cpuPercent: number;
  memUsed: number;
  memLimit: number;
  netRx: number;
  netTx: number;
  diskUsed: number;
  uptime: number;
  playersOnline: number;
  playersMax: number;
  players: string[];
  installMessage: string | null;
}

export interface Server {
  id: string;
  name: string;
  description: string;
  nodeId: string;
  nodeName: string;
  software: Software;
  version: string;
  port: number;
  address: string;
  ramMb: number;
  cpuLimit: number;
  diskMb: number;
  maxPlayers: number;
  java: string;
  autoRestart: boolean;
  startOnBoot: boolean;
  env: Record<string, string>;
  createdAt: string;
  status: ServerStatus;
  stats: ServerStats | null;
  permissions: Permission[];
}

export interface CreateServerInput {
  name: string;
  description: string;
  nodeId: string;
  software: Software;
  version: string;
  ramMb: number;
  cpuLimit: number;
  diskMb: number;
  port: number | null;
  maxPlayers: number;
  acceptEula: boolean;
  properties: Record<string, string>;
}

export interface VersionList {
  software: Software;
  recommended: string;
  versions: { id: string; java: string }[];
}

export interface AuditEntry {
  id: number;
  at: string;
  username: string;
  action: string;
  target: string;
  detail: string;
}

export interface MetricPoint {
  t: number;
  cpu: number;
  mem: number;
  rx: number;
  tx: number;
}

export interface Dashboard {
  servers: { total: number; running: number; stopped: number };
  nodes: { total: number; online: number; offline: number };
  ram: { allocated: number; total: number; used: number };
  cpuPercent: number;
  disk: { used: number; total: number };
  net: { rx: number; tx: number };
  players: number;
  history: MetricPoint[];
  activity: AuditEntry[];
}

export interface FileEntry {
  name: string;
  path: string;
  dir: boolean;
  size: number;
  modifiedAt: string;
}

export interface PlayerLists {
  online: string[];
  max: number;
  ops: { name: string; uuid: string }[];
  whitelist: { name: string; uuid: string }[];
  banned: { name: string; uuid: string; reason: string }[];
  known: { name: string; uuid: string }[];
}

export type MarketSource = "modrinth" | "hangar" | "curseforge";
export type AddonKind = "plugin" | "mod";

export interface MarketProject {
  source: MarketSource;
  id: string;
  title: string;
  description: string;
  author: string;
  iconUrl: string | null;
  downloads: number;
  updatedAt: string;
  url: string;
}

export interface MarketVersion {
  id: string;
  name: string;
  gameVersions: string[];
  loaders: string[];
  publishedAt: string;
  fileName: string;
  size: number;
  compatible: boolean;
  externalUrl: string | null;
}

export interface InstalledAddon {
  file: string;
  size: number;
  modifiedAt: string;
  source: MarketSource | "manual";
  projectId: string | null;
  title: string | null;
  versionId: string | null;
  versionName: string | null;
  installedAt: string | null;
}

export interface AddonIcon {
  iconUrl: string | null;
}

export interface AddonUpdate {
  file: string;
  title: string;
  source: MarketSource;
  projectId: string;
  current: string;
  latest: string;
  latestVersionId: string;
}

export interface Backup {
  name: string;
  size: number;
  createdAt: string;
}

export type ScheduleAction = "restart" | "backup" | "command" | "start" | "stop";

export interface Schedule {
  id: string;
  name: string;
  action: ScheduleAction;
  payload: string;
  cron: string;
  keep: number;
  enabled: boolean;
  lastRun: string | null;
}

export interface AddonUploadResult { uploaded: string[]; }

export const WORLD_TYPES = ["normal", "flat", "large_biomes", "amplified"] as const;
export type WorldType = (typeof WORLD_TYPES)[number];

export interface World {
  name: string;
  active: boolean;
  /** False until the server has started once with this world selected. */
  generated: boolean;
  size: number;
  seed: string | null;
  /** Only known for worlds created or regenerated from the panel. */
  levelType: string | null;
  dimensions: string[];
  modifiedAt: string | null;
}

export interface WorldList {
  active: string;
  worlds: World[];
}

export interface WorldInput {
  name: string;
  seed: string;
  levelType: WorldType;
  structures: boolean;
}

/** Answer to asking the server to save the world and BlueMap to draw it; started is false when that just happened. */
export interface MapRefresh {
  started: boolean;
}

export interface MapStatus {
  supported: boolean;
  installed: boolean;
  accepted: boolean;
  ready: boolean;
  /** The world selected in server.properties, not a previously rendered map. */
  activeWorld?: string;
  /** How many detailed map pieces BlueMap has drawn for the world in use (0 = nothing yet). */
  drawn: number;
  /** The active world's map and camera; absent until BlueMap registers that world. */
  view?: { map: string; x: number; z: number; distance: number };
  /** Players are online, but BlueMap places them in none of its maps, so the viewer can't draw them. */
  playersLost?: boolean;
  /** A Paper server running BlueMap's Spigot file. */
  wrongBuild?: boolean;
}

/**
 * Puts the file made for this server software ahead of the others of one release. A project can
 * publish a release as several files (BlueMap has one for Paper and one for Spigot); Paper runs
 * both, but the Spigot one misbehaves there.
 */
export function preferOwnBuild<T extends { loaders: string[]; publishedAt: string; compatible: boolean }>(versions: T[], software: string): T[] {
  const list = [...versions];
  const day = 24 * 60 * 60 * 1000;
  for (let i = 0; i < list.length; i++) {
    const current = list[i];
    if (!current || current.loaders.includes(software)) continue;
    for (let j = i + 1; j < list.length; j++) {
      const other = list[j];
      if (!other || Math.abs(Date.parse(current.publishedAt) - Date.parse(other.publishedAt)) > day) break;
      if (other.loaders.includes(software) && other.compatible === current.compatible) {
        list.splice(j, 1);
        list.splice(i, 0, other);
        break;
      }
    }
  }
  return list;
}

export type Gamemode = "survival" | "creative" | "adventure" | "spectator";

/** One player the server knows, as shown in the Player Management list. Null means not recorded. */
export interface RosterPlayer {
  uuid: string;
  name: string;
  online: boolean;
  health: number | null;
  maxHealth: number | null;
  gamemode: Gamemode | null;
  dimension: string | null;
  /** Seconds played, from the server's statistics. */
  playtime: number | null;
  firstJoined: string | null;
  lastSeen: string | null;
  /** Minecraft doesn't report ping to the panel, so this stays null. */
  ping: number | null;
}

export interface Roster {
  running: boolean;
  max: number;
  players: RosterPlayer[];
}

export interface ItemStack {
  /** Minecraft's own slot name: container.0-35, armor.head, weapon.offhand, enderchest.0-26. */
  slot: string;
  id: string;
  count: number;
  /** Durability used up; null for undamaged or unbreakable items. */
  damage: number | null;
  name: string | null;
  enchanted: boolean;
}

export interface PlayerEffect {
  id: string;
  /** 0 is level I. */
  amplifier: number;
  /** Game ticks left when the player was last saved; -1 never runs out. */
  duration: number;
}

export interface CountOf {
  id: string;
  count: number;
}

export interface PlayerStats {
  playtime: number;
  playerKills: number;
  deaths: number;
  mobKills: number;
  mined: number;
  used: number;
  distance: number;
  jumps: number;
  distanceBy: CountOf[];
  topMined: CountOf[];
}

export interface PlayerDetail extends RosterPlayer {
  hunger: number | null;
  xpLevel: number | null;
  xpTotal: number | null;
  xpProgress: number | null;
  pos: number[] | null;
  /** When Minecraft last wrote this player to disk. */
  savedAt: string | null;
  inventory: ItemStack[];
  enderChest: ItemStack[];
  effects: PlayerEffect[];
  stats: PlayerStats | null;
  frozen: boolean;
  god: boolean;
  fly: boolean;
  /** The server's Minecraft version, such as 1.21.4. Missing from a node that hasn't been updated. */
  version?: string;
  /** The hotbar slot (0-8) the player is holding. Missing from a node that hasn't been updated. */
  selectedSlot?: number;
  /** What this server's Minecraft version and plugins allow. */
  capabilities: { flight: boolean; health: boolean; itemCount: boolean; itemMove: boolean };
}

export type PlayerEventKind = "join" | "leave" | "death" | "gamemode" | "teleport" | "moderation" | "inventory" | "admin";

export interface PlayerEvent {
  at: string;
  kind: PlayerEventKind;
  /** Words from the server log, or the panel action's name when a panel user did it. */
  text: string;
  /** The panel user responsible; empty for things the game logged. */
  by: string;
}

export type PlayerActionName =
  | "tp-to" | "tp-here" | "heal" | "feed" | "kill" | "freeze" | "unfreeze" | "god-on" | "god-off" | "fly-on" | "fly-off"
  | "gamemode" | "health" | "xp" | "clear" | "item-set" | "item-remove" | "item-move" | "item-count"
  | "effect-add" | "effect-remove" | "effect-clear";

export interface PlayerActionParams {
  admin?: string;
  mode?: Gamemode;
  value?: number;
  unit?: "points" | "levels";
  slot?: string;
  to?: string;
  item?: string;
  count?: number;
  effect?: string;
  seconds?: number;
  infinite?: boolean;
  amplifier?: number;
}
