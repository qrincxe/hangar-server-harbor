// DEMO DATA — used only when the UI is not connected to a real MinePanel backend
// (VITE_MINEPANEL_LIVE is unset, e.g. in the Lovable preview). Nothing here touches real
// servers. The self-hosted build never loads this file's behaviour: see ./client.ts.

import { ApiError, type ConsoleHandle, type ConsoleState } from "./client";
import { validateAddonFile } from "../addon-upload";
import { demoPlayers } from "./demo-players";
import { randomSeed, seedError, worldNameError } from "../worlds";
import { javaFor } from "../format";
import { imageType } from "../file-preview";
import type {
  AuditEntry,
  Backup,
  CreateServerInput,
  Dashboard,
  FileEntry,
  InstalledAddon,
  MarketProject,
  MapStatus,
  MarketVersion,
  MetricPoint,
  NodeInfo,
  PlayerLists,
  Schedule,
  Server,
  ServerStats,
  Status,
  User,
  VersionList,
  WorldList,
} from "./types";
import { WORLD_TYPES, preferOwnBuild } from "./types";

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const now = () => new Date().toISOString();
const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const uid = () => Math.random().toString(16).slice(2, 10);
const wobble = (base: number, spread: number) =>
  Math.max(0, base + (Math.random() - 0.5) * spread);

const ALL = [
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

const admin: User = {
  id: "u1",
  username: "admin",
  email: "admin@example.com",
  role: "admin",
  createdAt: ago(60 * 24 * 30),
  access: [],
};

const users: User[] = [
  admin,
  {
    id: "u2",
    username: "builder_kim",
    email: "kim@example.com",
    role: "user",
    createdAt: ago(60 * 24 * 4),
    access: [{ serverId: "a1b2c3d4", permissions: ["console", "power", "players"] }],
  },
];

const nodes: NodeInfo[] = [
  {
    id: "n1",
    name: "Main VPS",
    location: "Frankfurt",
    host: "203.0.113.10",
    isLocal: true,
    maintenance: false,
    online: true,
    lastSeen: now(),
    os: "Ubuntu 24.04",
    agentVersion: "0.1.0",
    cpuCores: 8,
    cpuPercent: 34,
    memTotal: 32 * GB,
    memUsed: 14.2 * GB,
    diskTotal: 320 * GB,
    diskUsed: 96 * GB,
    netRx: 420000,
    netTx: 910000,
    serversTotal: 3,
    serversRunning: 2,
  },
  {
    id: "n2",
    name: "Games Node 2",
    location: "Mumbai",
    host: "198.51.100.24",
    isLocal: false,
    maintenance: false,
    online: true,
    lastSeen: now(),
    os: "Debian 12",
    agentVersion: "0.1.0",
    cpuCores: 4,
    cpuPercent: 12,
    memTotal: 16 * GB,
    memUsed: 5.1 * GB,
    diskTotal: 160 * GB,
    diskUsed: 31 * GB,
    netRx: 120000,
    netTx: 240000,
    serversTotal: 1,
    serversRunning: 1,
  },
];

type DemoServer = Omit<Server, "stats" | "address" | "nodeName" | "permissions">;

const servers: DemoServer[] = [
  mk("a1b2c3d4", "Survival SMP", "Main community world", "n1", "paper", "1.21.4", 25565, 6144, "running"),
  mk("b2c3d4e5", "Creative Plots", "Build server", "n1", "purpur", "1.21.4", 25566, 4096, "running"),
  mk("c3d4e5f6", "Modded Adventures", "Fabric pack testing", "n1", "fabric", "1.20.1", 25567, 8192, "stopped"),
  mk("d4e5f6a7", "Minigames Lobby", "", "n2", "paper", "1.21.4", 25565, 3072, "running"),
];

function mk(
  id: string,
  name: string,
  description: string,
  nodeId: string,
  software: Server["software"],
  version: string,
  port: number,
  ramMb: number,
  status: Server["status"],
): DemoServer {
  return {
    id,
    name,
    description,
    nodeId,
    software,
    version,
    port,
    ramMb,
    cpuLimit: 200,
    diskMb: 20480,
    maxPlayers: 40,
    java: javaFor(version),
    autoRestart: true,
    startOnBoot: true,
    env: {},
    createdAt: ago(60 * 24 * 12),
    status,
  };
}

const playersOnline: Record<string, string[]> = {
  a1b2c3d4: ["Notch_Fan", "builder_kim", "RedstoneRavi", "Ayla"],
  b2c3d4e5: ["PlotMaster"],
  d4e5f6a7: ["speedrun_sam", "Mira"],
};

function statsFor(s: DemoServer): ServerStats | null {
  if (s.status !== "running" && s.status !== "starting") {
    return s.status === "installing"
      ? { ...zeroStats(s), installMessage: "Downloading server files…" }
      : zeroStats(s);
  }
  const players = playersOnline[s.id] ?? [];
  return {
    cpuPercent: wobble(18 + players.length * 6, 10),
    memUsed: wobble(s.ramMb * MB * 0.55, s.ramMb * MB * 0.05),
    memLimit: s.ramMb * MB,
    netRx: wobble(40000, 20000),
    netTx: wobble(90000, 40000),
    diskUsed: 2.4 * GB,
    uptime: 3600 * 31 + 240,
    playersOnline: players.length,
    playersMax: s.maxPlayers,
    players,
    installMessage: null,
  };
}

function zeroStats(s: DemoServer): ServerStats {
  return {
    cpuPercent: 0,
    memUsed: 0,
    memLimit: s.ramMb * MB,
    netRx: 0,
    netTx: 0,
    diskUsed: 1.1 * GB,
    uptime: 0,
    playersOnline: 0,
    playersMax: s.maxPlayers,
    players: [],
    installMessage: null,
  };
}

function view(s: DemoServer): Server {
  const node = nodes.find((n) => n.id === s.nodeId);
  return {
    ...s,
    nodeName: node?.name ?? "Unknown",
    address: `${node?.host ?? "0.0.0.0"}:${s.port}`,
    stats: statsFor(s),
    permissions: [...ALL],
  };
}

let auditId = 100;
const audit: AuditEntry[] = [
  { id: 6, at: ago(4), username: "admin", action: "server.restart", target: "Survival SMP", detail: "" },
  { id: 5, at: ago(38), username: "admin", action: "plugin.install", target: "Survival SMP", detail: "LuckPerms 5.4.150" },
  { id: 4, at: ago(120), username: "system", action: "backup.create", target: "Creative Plots", detail: "Scheduled backup" },
  { id: 3, at: ago(60 * 9), username: "admin", action: "node.add", target: "Games Node 2", detail: "" },
  { id: 2, at: ago(60 * 26), username: "builder_kim", action: "auth.login", target: "", detail: "" },
  { id: 1, at: ago(60 * 24 * 3), username: "admin", action: "server.create", target: "Minigames Lobby", detail: "paper 1.21.4" },
];
function log(action: string, target = "", detail = "") {
  audit.unshift({ id: auditId++, at: now(), username: "admin", action, target, detail });
}

const history: MetricPoint[] = Array.from({ length: 60 }, (_, i) => ({
  t: Date.now() - (60 - i) * 10000,
  cpu: wobble(30 + Math.sin(i / 6) * 10, 8),
  mem: wobble(44 + Math.cos(i / 9) * 4, 2),
  rx: wobble(500000, 200000),
  tx: wobble(1100000, 400000),
}));

const files: Record<string, Record<string, string | null>> = {};
function fsFor(id: string): Record<string, string | null> {
  let fs = files[id];
  if (!fs) {
    fs = {
      plugins: null,
      world: null,
      logs: null,
      "logs/latest.log": "[12:00:01] [Server thread/INFO]: Done (8.412s)! For help, type \"help\"\n",
      "server.properties": Object.entries(defaultProps())
        .map(([k, v]) => `${k}=${v}`)
        .join("\n"),
      "eula.txt": "eula=true\n",
      "ops.json": "[]\n",
      "world/level.dat": "",
    };
    files[id] = fs;
  }
  return fs;
}

function defaultProps(): Record<string, string> {
  return {
    motd: "A Minecraft Server",
    gamemode: "survival",
    difficulty: "normal",
    pvp: "true",
    "online-mode": "true",
    "max-players": "40",
    "view-distance": "10",
    "simulation-distance": "10",
    "white-list": "false",
    "spawn-protection": "16",
    "allow-flight": "false",
    "allow-nether": "true",
    hardcore: "false",
    "level-name": "world",
    "level-seed": "",
    "enable-command-block": "false",
  };
}
const props: Record<string, Record<string, string>> = {};
const addons: Record<string, InstalledAddon[]> = {
  "a1b2c3d4:plugin": [
    {
      file: "LuckPerms-Bukkit-5.4.150.jar",
      size: 1.5 * MB,
      modifiedAt: ago(38),
      source: "modrinth",
      projectId: "Vebnzrzj",
      title: "LuckPerms",
      versionId: "demo",
      versionName: "5.4.150",
      installedAt: ago(38),
    },
  ],
};
const backups: Record<string, Backup[]> = {
  a1b2c3d4: [
    { name: "backup-2026-12-25-0400.tar.gz", size: 1.9 * GB, createdAt: ago(60 * 15) },
    { name: "backup-2026-12-24-0400.tar.gz", size: 1.8 * GB, createdAt: ago(60 * 39) },
  ],
};
const schedules: Record<string, Schedule[]> = {
  a1b2c3d4: [
    { id: "s1", name: "Nightly backup", action: "backup", payload: "", cron: "0 4 * * *", keep: 7, enabled: true, lastRun: ago(60 * 15) },
    { id: "s2", name: "Morning restart", action: "restart", payload: "", cron: "0 6 * * *", keep: 0, enabled: true, lastRun: ago(60 * 13) },
  ],
};
const lists: Record<string, PlayerLists> = {};
function listsFor(id: string): PlayerLists {
  let l = lists[id];
  if (!l) {
    const online = playersOnline[id] ?? [];
    l = {
      online,
      max: 40,
      ops: online.slice(0, 1).map((name) => ({ name, uuid: fakeUuid(name) })),
      whitelist: [],
      banned: [],
      known: online.map((name) => ({ name, uuid: fakeUuid(name) })),
    };
    lists[id] = l;
  }
  return l;
}
function fakeUuid(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hex = h.toString(16).padStart(8, "0");
  return `${hex}-0000-4000-8000-${hex}${hex.slice(0, 4)}`;
}

interface DemoWorld {
  name: string;
  generated: boolean;
  seed: string;
  levelType: string | null;
  size: number;
  modifiedAt: string | null;
}
const worlds: Record<string, { active: string; list: DemoWorld[] }> = {};
const mapAccepted = new Set<string>();
function worldsFor(id: string) {
  return (worlds[id] ??= {
    active: "world",
    list: [{ name: "world", generated: true, seed: "-4172144997902289642", levelType: null, size: 1.1 * GB, modifiedAt: ago(12) }],
  });
}
function worldList(id: string): WorldList {
  const w = worldsFor(id);
  return {
    active: w.active,
    worlds: w.list
      .map((x) => ({
        name: x.name,
        active: x.name === w.active,
        generated: x.generated,
        size: x.generated ? x.size : 0,
        seed: x.seed,
        levelType: x.levelType,
        dimensions: x.generated ? ["overworld", "nether", "end"] : [],
        modifiedAt: x.generated ? x.modifiedAt : null,
      }))
      .sort((a, z) => Number(z.active) - Number(a.active) || a.name.toLowerCase().localeCompare(z.name.toLowerCase())),
  };
}
function demoMapStatus(s: DemoServer): MapStatus {
  const supported = s.software !== "vanilla";
  const installed = ["plugin", "mod"].some((k) => (addons[`${s.id}:${k}`] ?? []).some((a) => a.file.toLowerCase().includes("bluemap")));
  // No Minecraft server runs behind the demo, so a map is never drawn here.
  return { supported, installed, accepted: mapAccepted.has(s.id), ready: false, drawn: 0, activeWorld: worldList(s.id).active };
}

function need<T>(value: T | undefined): T {
  if (value === undefined) throw new ApiError(404, "Not found");
  return value;
}

const MODRINTH = "https://api.modrinth.com/v2";
function loadersFor(s: DemoServer): string[] {
  if (s.software === "paper" || s.software === "purpur") return ["paper", "spigot", "bukkit", "purpur"];
  if (s.software === "spigot") return ["spigot", "bukkit"];
  if (s.software === "quilt") return ["quilt", "fabric"];
  return [s.software];
}

async function modrinthSearch(s: DemoServer, kind: string, q: string, offset: number): Promise<MarketProject[]> {
  const facets = [
    [`project_type:${kind}`],
    loadersFor(s).map((l) => `categories:${l}`),
    [`versions:${s.version}`],
  ];
  const url = `${MODRINTH}/search?limit=24&offset=${offset}&query=${encodeURIComponent(q)}&facets=${encodeURIComponent(JSON.stringify(facets))}`;
  const res = await fetch(url);
  if (!res.ok) throw new ApiError(502, "Modrinth is not responding right now");
  const json = (await res.json()) as {
    hits: {
      project_id: string;
      slug: string;
      title: string;
      description: string;
      author: string;
      icon_url: string | null;
      downloads: number;
      date_modified: string;
    }[];
  };
  return json.hits.map((h) => ({
    source: "modrinth",
    id: h.project_id,
    title: h.title,
    description: h.description,
    author: h.author,
    iconUrl: h.icon_url || null,
    downloads: h.downloads,
    updatedAt: h.date_modified,
    url: `https://modrinth.com/project/${h.slug}`,
  }));
}

async function modrinthVersions(s: DemoServer, projectId: string, onlyCompatible = false): Promise<MarketVersion[]> {
  const filter = onlyCompatible
    ? `?loaders=${encodeURIComponent(JSON.stringify(loadersFor(s)))}&game_versions=${encodeURIComponent(JSON.stringify([s.version]))}`
    : "";
  const res = await fetch(`${MODRINTH}/project/${encodeURIComponent(projectId)}/version${filter}`);
  if (!res.ok) throw new ApiError(502, "Modrinth is not responding right now");
  const json = (await res.json()) as {
    id: string;
    version_number: string;
    game_versions: string[];
    loaders: string[];
    date_published: string;
    files: { filename: string; size: number; primary: boolean }[];
  }[];
  const loaders = loadersFor(s);
  const list = json.slice(0, 40).map((v) => {
    const file = v.files.find((f) => f.primary) ?? v.files[0];
    return {
      id: v.id,
      name: v.version_number,
      gameVersions: v.game_versions,
      loaders: v.loaders,
      publishedAt: v.date_published,
      fileName: file?.filename ?? `${v.version_number}.jar`,
      size: file?.size ?? 0,
      compatible: v.game_versions.includes(s.version) && v.loaders.some((l) => loaders.includes(l)),
      externalUrl: null,
    };
  });
  return preferOwnBuild(list, s.software);
}

const VERSIONS = ["1.21.4", "1.21.3", "1.21.1", "1.21", "1.20.6", "1.20.4", "1.20.1", "1.19.4", "1.18.2", "1.16.5", "1.12.2"];

export async function demoRequest(method: string, fullPath: string, body: unknown): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 120));
  const [path = "", queryString = ""] = fullPath.split("?");
  const query = new URLSearchParams(queryString);
  const b = (body && typeof body === "object" && !(body instanceof FormData) ? body : {}) as Record<
    string,
    unknown
  >;
  const str = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : "");
  const seg = path.split("/").filter(Boolean);
  const key = `${method} ${path}`;

  if (key === "GET /status") {
    const status: Status = { app: "minepanel", version: "0.1.0-demo", setupRequired: false, user: admin, hangarConfigured: false, curseforgeConfigured: false };
    return status;
  }
  if (method === "POST" && (path === "/auth/login" || path === "/setup")) return { user: admin };
  if (method === "POST" && path.startsWith("/auth/")) return { ok: true };

  if (key === "GET /dashboard") {
    history.push({ t: Date.now(), cpu: wobble(32, 14), mem: wobble(45, 3), rx: wobble(500000, 200000), tx: wobble(1100000, 400000) });
    if (history.length > 60) history.shift();
    const all = servers.map(view);
    const online = nodes.filter((n) => n.online);
    const dash: Dashboard = {
      servers: {
        total: all.length,
        running: all.filter((s) => s.status === "running").length,
        stopped: all.filter((s) => s.status !== "running").length,
      },
      nodes: { total: nodes.length, online: online.length, offline: nodes.length - online.length },
      ram: {
        allocated: servers.reduce((a, s) => a + s.ramMb * MB, 0),
        total: online.reduce((a, n) => a + n.memTotal, 0),
        used: online.reduce((a, n) => a + n.memUsed, 0),
      },
      cpuPercent: history[history.length - 1]?.cpu ?? 0,
      disk: { used: online.reduce((a, n) => a + n.diskUsed, 0), total: online.reduce((a, n) => a + n.diskTotal, 0) },
      net: { rx: history[history.length - 1]?.rx ?? 0, tx: history[history.length - 1]?.tx ?? 0 },
      players: all.reduce((a, s) => a + (s.stats?.playersOnline ?? 0), 0),
      history: [...history],
      activity: audit.slice(0, 8),
    };
    return dash;
  }

  if (key === "GET /versions") {
    const list: VersionList = {
      software: (query.get("software") ?? "paper") as VersionList["software"],
      recommended: "1.21.4",
      versions: VERSIONS.map((id) => ({ id, java: javaFor(id) })),
    };
    return list;
  }

  if (key === "GET /audit") return audit;

  if (seg[0] === "users") {
    if (method === "GET") return users;
    if (method === "POST") {
      const u: User = { id: uid(), username: str("username"), email: str("email"), role: (str("role") || "user") as User["role"], createdAt: now(), access: [] };
      if (u.role === "user" && Array.isArray(b["access"])) {
        const selected = b["access"] as User["access"];
        for (const entry of selected) {
          if (!servers.some((s) => s.id === entry.serverId)) throw new ApiError(400, "A selected server no longer exists");
          if (!entry.permissions.every((p) => ALL.includes(p))) throw new ApiError(400, "Unknown server permission");
          if (!entry.permissions.length) continue;
          const existing = u.access.find((a) => a.serverId === entry.serverId);
          if (existing) existing.permissions = [...new Set([...existing.permissions, ...entry.permissions])];
          else u.access.push({ serverId: entry.serverId, permissions: [...new Set(entry.permissions)] });
        }
      }
      users.push(u);
      log("user.create", u.username);
      return u;
    }
    const u = need(users.find((x) => x.id === seg[1]));
    if (method === "PATCH") {
      if (b["role"]) u.role = b["role"] as User["role"];
      if (Array.isArray(b["access"])) u.access = b["access"] as User["access"];
      log("user.update", u.username);
      return u;
    }
    if (method === "DELETE") {
      users.splice(users.indexOf(u), 1);
      log("user.delete", u.username);
      return { ok: true };
    }
  }

  if (seg[0] === "nodes") {
    if (method === "GET" && seg.length === 1) return nodes;
    if (method === "POST" && seg.length === 1) {
      const n: NodeInfo = {
        id: uid(), name: str("name"), location: str("location"), host: "", isLocal: false, maintenance: false,
        online: false, lastSeen: null, os: "", agentVersion: "", cpuCores: 0, cpuPercent: 0, memTotal: 0,
        memUsed: 0, diskTotal: 0, diskUsed: 0, netRx: 0, netTx: 0, serversTotal: 0, serversRunning: 0,
      };
      nodes.push(n);
      log("node.add", n.name);
      return enrollment(n);
    }
    const n = need(nodes.find((x) => x.id === seg[1]));
    if (method === "POST" && seg[2] === "token") return enrollment(n);
    if (method === "PATCH") {
      if (typeof b["maintenance"] === "boolean") n.maintenance = b["maintenance"];
      if (str("name")) n.name = str("name");
      if (typeof b["location"] === "string") n.location = b["location"];
      return n;
    }
    if (method === "DELETE") {
      if (servers.some((s) => s.nodeId === n.id)) throw new ApiError(409, "Move or delete this node's servers first");
      nodes.splice(nodes.indexOf(n), 1);
      log("node.remove", n.name);
      return { ok: true };
    }
  }

  if (seg[0] === "servers") {
    if (method === "GET" && seg.length === 1) return servers.map(view);
    if (method === "POST" && seg.length === 1) {
      const input = b as unknown as CreateServerInput;
      if (!input.acceptEula) throw new ApiError(400, "You must accept the Minecraft EULA");
      const used = servers.filter((s) => s.nodeId === input.nodeId).map((s) => s.port);
      let port = input.port ?? 25565;
      if (input.port === null) while (used.includes(port)) port++;
      else if (used.includes(port)) throw new ApiError(409, `Port ${port} is already in use on this node`);
      const s = mk(uid(), input.name, input.description, input.nodeId, input.software, input.version, port, input.ramMb, "installing");
      s.cpuLimit = input.cpuLimit;
      s.diskMb = input.diskMb;
      s.maxPlayers = input.maxPlayers;
      s.createdAt = now();
      servers.push(s);
      props[s.id] = { ...defaultProps(), ...input.properties };
      log("server.create", s.name, `${s.software} ${s.version}`);
      setTimeout(() => (s.status = "starting"), 5000);
      setTimeout(() => (s.status = "running"), 9000);
      return view(s);
    }
    const s = need(servers.find((x) => x.id === seg[1]));
    const sub = seg.slice(2).join("/");
    if (sub === "") {
      if (method === "GET") return view(s);
      if (method === "PATCH") {
        Object.assign(s, b);
        log("server.update", s.name);
        return view(s);
      }
      if (method === "DELETE") {
        servers.splice(servers.indexOf(s), 1);
        log("server.delete", s.name);
        return { ok: true };
      }
    }
    if (sub === "power") {
      const action = str("action");
      if (action === "start" || action === "restart") {
        // Minecraft builds the selected world the first time it starts with it.
        const w = worldsFor(s.id);
        const current = w.list.find((x) => x.name === w.active);
        if (current && !current.generated) Object.assign(current, { generated: true, size: 48 * MB, modifiedAt: now() });
        s.status = "starting";
        setTimeout(() => (s.status = "running"), 2500);
      } else {
        s.status = "stopped";
      }
      log(`server.${action}`, s.name);
      return { ok: true };
    }
    if (sub === "properties") {
      const p = (props[s.id] ??= defaultProps());
      if (method === "PUT") {
        props[s.id] = b as Record<string, string>;
        log("properties.update", s.name);
        return props[s.id];
      }
      return p;
    }
    if (sub === "roster" || sub.startsWith("roster/")) {
      const ctx = { serverId: s.id, serverName: s.name, running: s.status === "running", online: listsFor(s.id).online, max: s.maxPlayers, uuidOf: fakeUuid, log };
      return demoPlayers(ctx, method, sub, query, b);
    }
    if (sub === "players") {
      const l = listsFor(s.id);
      if (method === "GET") return { ...l, online: s.status === "running" ? l.online : [] };
      const player = str("player");
      const entry = { name: player, uuid: fakeUuid(player) };
      const action = str("action");
      if (action === "op") l.ops.push(entry);
      if (action === "deop") l.ops = l.ops.filter((p) => p.name !== player);
      if (action === "whitelist-add") l.whitelist.push(entry);
      if (action === "whitelist-remove") l.whitelist = l.whitelist.filter((p) => p.name !== player);
      if (action === "ban") l.banned.push({ ...entry, reason: str("reason") || "Banned by an operator" });
      if (action === "pardon") l.banned = l.banned.filter((p) => p.name !== player);
      if (action === "kick" || action === "ban") l.online = l.online.filter((p) => p !== player);
      log(`player.${action}`, s.name, player);
      return { ok: true };
    }
    if (sub === "worlds" || sub === "worlds/activate" || sub === "worlds/regenerate") {
      const w = worldsFor(s.id);
      if (method === "GET") return worldList(s.id);
      const stopped = () => {
        if (s.status !== "stopped" && s.status !== "crashed") throw new ApiError(409, "Stop the server before changing its worlds");
      };
      const plan = () => {
        const levelType = str("levelType") || "normal";
        if (!(WORLD_TYPES as readonly string[]).includes(levelType)) throw new ApiError(400, "Choose a supported world type");
        const problem = seedError(str("seed"));
        if (problem) throw new ApiError(400, problem);
        return { seed: str("seed") || randomSeed(), levelType };
      };
      const select = (name: string) => {
        w.active = name;
        (props[s.id] ??= defaultProps())["level-name"] = name;
      };
      if (method === "DELETE") {
        const name = query.get("name") ?? "";
        need(w.list.find((x) => x.name === name));
        if (name === w.active) throw new ApiError(409, "Switch the server to another world before deleting this one");
        stopped();
        w.list = w.list.filter((x) => x.name !== name);
        const fs = fsFor(s.id);
        for (const p of Object.keys(fs)) if (p === name || p.startsWith(`${name}/`)) delete fs[p];
        log("world.delete", s.name, name);
        return worldList(s.id);
      }
      const name = str("name");
      if (sub === "worlds") {
        const problem = worldNameError(name);
        if (problem) throw new ApiError(400, problem);
        const lower = name.toLowerCase();
        const taken = w.list.some((x) => x.name.toLowerCase() === lower) || Object.keys(fsFor(s.id)).some((p) => !p.includes("/") && p.toLowerCase() === lower);
        if (taken) throw new ApiError(409, "Something in the server folder already uses that name");
        const next = plan();
        if (b["activate"] === true) stopped();
        w.list.push({ name, generated: false, ...next, size: 0, modifiedAt: null });
        if (b["activate"] === true) select(name);
        log("world.create", s.name, name);
        return worldList(s.id);
      }
      const world = need(w.list.find((x) => x.name === name));
      if (sub === "worlds/activate") {
        stopped();
        select(name);
        log("world.switch", s.name, name);
        return worldList(s.id);
      }
      const next = plan();
      stopped();
      if (b["backup"] === true) {
        (backups[s.id] ??= []).unshift({ name: `backup-before-regenerate-${Date.now()}.tar.gz`, size: 1.1 * GB, createdAt: now() });
      }
      Object.assign(world, { ...next, generated: false, size: 0, modifiedAt: null });
      log("world.regenerate", s.name, name);
      return worldList(s.id);
    }
    if (sub === "map/status") return demoMapStatus(s);
    if (sub === "map/accept") {
      if (!demoMapStatus(s).supported) throw new ApiError(400, "BlueMap needs a server that supports plugins or mods");
      mapAccepted.add(s.id);
      log("map.enable", s.name);
      return demoMapStatus(s);
    }
    if (sub === "map/session" || sub === "map/refresh")
      throw new ApiError(503, "The live map is drawn by a real Minecraft server, so it only appears on your installed panel");
    if (sub.startsWith("files")) return demoFiles(s, method, sub, query, b, body);
    if (sub === "backups" || sub === "backups/restore") {
      const list = (backups[s.id] ??= []);
      if (method === "GET") return list;
      if (sub === "backups/restore") {
        log("backup.restore", s.name, str("name"));
        return { ok: true };
      }
      if (method === "POST") {
        const d = new Date();
        const pad = (n: number) => String(n).padStart(2, "0");
        const bk: Backup = {
          name: `backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.tar.gz`,
          size: 1.9 * GB,
          createdAt: now(),
        };
        list.unshift(bk);
        log("backup.create", s.name);
        return bk;
      }
      if (method === "DELETE") {
        backups[s.id] = list.filter((x) => x.name !== query.get("name"));
        return { ok: true };
      }
    }
    if (seg[2] === "schedules") {
      const list = (schedules[s.id] ??= []);
      if (method === "GET") return list;
      if (method === "POST") {
        const sc = { ...(b as unknown as Schedule), id: uid(), lastRun: null };
        list.push(sc);
        return sc;
      }
      const sc = need(list.find((x) => x.id === seg[3]));
      if (method === "PATCH") return Object.assign(sc, b);
      if (method === "DELETE") {
        schedules[s.id] = list.filter((x) => x !== sc);
        return { ok: true };
      }
    }
    if (sub === "marketplace/search") {
      if (query.get("source") === "curseforge")
        throw new ApiError(503, "CurseForge uses the private API key on your VPS and isn’t available in this demo preview");
      if (query.get("source") === "hangar")
        throw new ApiError(503, "Hangar search runs through your installed panel and isn't available in this demo preview");
      return modrinthSearch(s, query.get("kind") ?? "plugin", query.get("q") ?? "", Math.max(0, Number.parseInt(query.get("offset") ?? "0", 10) || 0));
    }
    if (sub === "marketplace/versions") {
      if (query.get("source") !== "modrinth") throw new ApiError(503, "This directory uses your installed panel and isn’t available in the demo preview");
      return modrinthVersions(s, query.get("projectId") ?? "", query.get("compatible") === "1");
    }
    if (sub === "marketplace/icon") {
      if (query.get("source") !== "modrinth") throw new ApiError(503, "This directory’s icons are available on your installed panel, not in this demo preview");
      const id = query.get("projectId") ?? "";
      const res = await fetch(`https://api.modrinth.com/v2/project/${encodeURIComponent(id)}`);
      if (!res.ok) throw new ApiError(502, "The plugin icon is unavailable");
      const project = await res.json() as { icon_url?: string };
      return { iconUrl: project.icon_url ?? null };
    }
    if (sub === "addons/updates") return [];
    if (sub === "addons/upload" && method === "POST" && body instanceof FormData) {
      const kind = query.get("kind");
      if (kind !== "plugin" && kind !== "mod") throw new ApiError(400, "Unknown add-on kind");
      const picked = body.getAll("files");
      const file = picked[0];
      if (picked.length !== 1 || !(file instanceof File)) throw new ApiError(400, "Choose one JAR file");
      validateAddonFile(file);
      const k = `${s.id}:${kind}`;
      const list = addons[k] ?? [];
      const subdir = kind === "plugin" ? "plugins" : "mods";
      const fs = fsFor(s.id);
      if ((list.some((item) => item.file === file.name) || `${subdir}/${file.name}` in fs) && query.get("overwrite") !== "true") throw new ApiError(409, "A file with that name already exists; confirm replacement");
      addons[k] = [...list.filter((item) => item.file !== file.name), { file: file.name, size: file.size, modifiedAt: now(), source: "manual", projectId: null, title: null, versionId: null, versionName: null, installedAt: null }];
      fs[subdir] = null;
      fs[`${subdir}/${file.name}`] = "[demo JAR upload]";
      log(`${kind}.upload`, s.name, file.name);
      return { uploaded: [file.name] };
    }
    if (sub === "addons") {
      const k = `${s.id}:${query.get("kind") ?? str("kind")}`;
      const list = (addons[k] ??= []);
      if (method === "GET") return list;
      if (method === "DELETE") {
        addons[k] = list.filter((a) => a.file !== query.get("file"));
        return { ok: true };
      }
      if (method === "POST") {
        if (str("source") !== "modrinth") throw new ApiError(503, "This directory installs through your VPS and isn’t available in this demo preview");
        const listed = await modrinthVersions(s, str("projectId"));
        const versions = listed.some((x) => x.id === str("versionId")) ? listed : await modrinthVersions(s, str("projectId"), true);
        const v = need(versions.find((x) => x.id === str("versionId")));
        if (!v.compatible && b["force"] !== true)
          throw new ApiError(409, `This version does not list support for ${s.software} ${s.version}`);
        const item: InstalledAddon = {
          file: v.fileName, size: v.size, modifiedAt: now(), source: "modrinth", projectId: str("projectId"),
          title: str("title") || v.fileName, versionId: v.id, versionName: v.name, installedAt: now(),
        };
        addons[k] = [...list.filter((a) => a.projectId !== item.projectId), item];
        log(`${str("kind")}.install`, s.name, `${item.title} ${v.name}`);
        return { installed: [item.file] };
      }
    }
  }
  throw new ApiError(404, `Not available in the demo preview (${method} ${path})`);
}

function enrollment(n: NodeInfo) {
  return {
    node: n,
    command: "curl -fsSL https://your-panel.example.com/install-agent.sh | sudo bash -s -- --panel https://your-panel.example.com --token DEMO-TOKEN-NOT-REAL",
    expiresAt: new Date(Date.now() + 15 * 60000).toISOString(),
  };
}

async function demoFiles(
  s: DemoServer,
  method: string,
  sub: string,
  query: URLSearchParams,
  b: Record<string, unknown>,
  raw: unknown,
): Promise<unknown> {
  const fs = fsFor(s.id);
  const clean = (p: string) => p.split("/").filter((x) => x && x !== "." && x !== "..").join("/");
  const entry = (p: string): FileEntry => ({
    name: p.split("/").pop() ?? p,
    path: p,
    dir: fs[p] === null,
    size: fs[p]?.length ?? 0,
    modifiedAt: ago(90),
  });
  const str = (k: string) => clean(typeof b[k] === "string" ? (b[k] as string) : "");
  if (sub === "files" && method === "GET") {
    const dir = clean(query.get("path") ?? "");
    return Object.keys(fs)
      .filter((p) => (dir ? p.startsWith(`${dir}/`) : true) && !p.slice(dir ? dir.length + 1 : 0).includes("/"))
      .map(entry)
      .sort((a, z) => Number(z.dir) - Number(a.dir) || a.name.localeCompare(z.name));
  }
  if (sub === "files/search") {
    const q = (query.get("q") ?? "").toLowerCase();
    return Object.keys(fs).filter((p) => p.toLowerCase().includes(q)).map(entry);
  }
  if (sub === "files/content") {
    if (method === "GET") return { content: need(fs[clean(query.get("path") ?? "")] ?? undefined) };
    fs[str("path")] = typeof b["content"] === "string" ? b["content"] : "";
    return { ok: true };
  }
  if (sub === "files/mkdir") {
    fs[str("path")] = null;
    return { ok: true };
  }
  if (sub === "files/rename") {
    const from = str("from");
    const to = str("to");
    for (const p of Object.keys(fs)) {
      if (p === from || p.startsWith(`${from}/`)) {
        fs[to + p.slice(from.length)] = fs[p] ?? null;
        delete fs[p];
      }
    }
    return { ok: true };
  }
  if (sub === "files/delete") {
    const paths = Array.isArray(b["paths"]) ? (b["paths"] as string[]).map(clean) : [];
    for (const p of Object.keys(fs)) if (paths.some((d) => p === d || p.startsWith(`${d}/`))) delete fs[p];
    return { ok: true };
  }
  if (sub === "files/upload" && raw instanceof FormData) {
    const dir = clean(query.get("path") ?? "");
    for (const f of raw.getAll("files")) if (f instanceof File) {
      const path = dir ? `${dir}/${f.name}` : f.name;
      // Demo uploads stay in memory; keep supported image bytes for the image preview.
      fs[path] = imageType(f.name) && f.size <= 10 * 1024 * 1024
        ? await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Couldn't read the demo image."));
          reader.readAsDataURL(new Blob([f], { type: imageType(f.name) ?? "image/png" }));
        }) : "";
    }
    return { ok: true };
  }
  throw new ApiError(404, "Not available in the demo preview");
}

const SAMPLE_LOG = [
  "[Server thread/INFO]: Starting minecraft server",
  "[Server thread/INFO]: Loading properties",
  "[Server thread/INFO]: Preparing level \"world\"",
  "[Server thread/WARN]: Can't keep up! Is the server overloaded? Running 2104ms behind",
  "[Server thread/INFO]: Done (8.412s)! For help, type \"help\"",
  "[Server thread/INFO]: builder_kim joined the game",
];

export function demoConsole(
  serverId: string,
  on: { line: (line: string) => void; state: (state: ConsoleState) => void },
): ConsoleHandle {
  const stamp = () => `[${new Date().toTimeString().slice(0, 8)}]`;
  const running = servers.find((s) => s.id === serverId)?.status === "running";
  on.state("open");
  on.line("[MinePanel] Demo preview — this console shows sample output, not a real server.");
  if (running) for (const l of SAMPLE_LOG) on.line(`${stamp()} ${l}`);
  else on.line("[MinePanel] Server is stopped.");
  const timer = setInterval(() => {
    if (servers.find((s) => s.id === serverId)?.status === "running")
      on.line(`${stamp()} [Server thread/INFO]: Saved the game`);
  }, 15000);
  return {
    send: (command) => {
      on.line(`> ${command}`);
      on.line(`${stamp()} [Server thread/INFO]: (demo) command received: ${command}`);
    },
    close: () => clearInterval(timer),
  };
}
