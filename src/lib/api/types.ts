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
