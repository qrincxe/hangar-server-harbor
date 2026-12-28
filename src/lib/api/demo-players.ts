// Sample players for the Lovable preview only. A real panel never loads this file's data: it
// reads the Minecraft server's own player files through the node. The checks here mirror the
// node's, so the preview behaves like a real server would.

import { ApiError } from "./client";
import type { Gamemode, ItemStack, PlayerActionParams, PlayerDetail, PlayerEffect, PlayerEvent, Roster, RosterPlayer } from "./types";


export interface DemoPlayersContext {
  serverId: string;
  serverName: string;
  running: boolean;
  online: string[];
  max: number;
  uuidOf: (name: string) => string;
  log: (action: string, target: string, detail: string) => void;
}

interface DemoPlayer extends Omit<PlayerDetail, "online" | "capabilities"> {
  history: PlayerEvent[];
}

const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const item = (slot: string, id: string, count = 1, extra: Partial<ItemStack> = {}): ItemStack => ({ slot, id, count, damage: null, name: null, enchanted: false, ...extra });

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const KITS: ItemStack[][] = [
  [
    item("container.0", "diamond_sword", 1, { enchanted: true, name: "Creeper Bane", damage: 214 }),
    item("container.1", "diamond_pickaxe", 1, { enchanted: true, damage: 760 }),
    item("container.2", "bow", 1, { damage: 61 }),
    item("container.3", "cooked_beef", 37),
    item("container.4", "torch", 64),
    item("container.8", "water_bucket"),
    item("container.9", "cobblestone", 64),
    item("container.10", "cobblestone", 22),
    item("container.11", "oak_log", 48),
    item("container.14", "arrow", 64),
    item("container.18", "iron_ingot", 31),
    item("container.19", "diamond", 9),
    item("container.27", "ender_pearl", 7),
    item("armor.head", "diamond_helmet", 1, { enchanted: true, damage: 40 }),
    item("armor.chest", "diamond_chestplate", 1, { damage: 122 }),
    item("armor.legs", "iron_leggings", 1, { damage: 88 }),
    item("armor.feet", "diamond_boots", 1),
    item("weapon.offhand", "shield", 1, { damage: 97 }),
  ],
  [
    item("container.0", "iron_axe", 1, { damage: 31 }),
    item("container.1", "iron_shovel"),
    item("container.2", "bread", 12),
    item("container.5", "oak_planks", 64),
    item("container.6", "glass", 40),
    item("container.12", "white_wool", 16),
    item("container.13", "red_wool", 16),
    item("container.20", "redstone", 53),
    item("container.21", "repeater", 6),
    item("armor.chest", "leather_chestplate", 1, { damage: 12 }),
    item("armor.feet", "leather_boots"),
  ],
  [
    item("container.0", "stone_sword", 1, { damage: 70 }),
    item("container.1", "stone_pickaxe", 1, { damage: 99 }),
    item("container.2", "apple", 5),
    item("container.3", "dirt", 64),
    item("container.9", "wheat_seeds", 21),
    item("container.10", "oak_sapling", 4),
  ],
];
const CHESTS: ItemStack[][] = [
  [item("enderchest.0", "netherite_ingot", 3), item("enderchest.1", "diamond_block", 12), item("enderchest.2", "elytra", 1, { damage: 120 }), item("enderchest.9", "totem_of_undying"), item("enderchest.13", "enchanted_book", 1, { enchanted: true }), item("enderchest.26", "emerald", 64)],
  [item("enderchest.0", "gold_ingot", 18), item("enderchest.4", "name_tag", 2)],
  [],
];
const MODES: Gamemode[] = ["survival", "survival", "creative", "adventure"];
const DIMENSIONS = ["minecraft:overworld", "minecraft:overworld", "minecraft:the_nether", "minecraft:overworld", "minecraft:the_end"];

function sample(uuid: string, name: string, lastSeenMinutes: number): DemoPlayer {
  const h = hash(name);
  const kit = h % KITS.length;
  const playtime = 3600 * (4 + (h % 180)) + (h % 3000);
  const effects: PlayerEffect[] = h % 3 === 0 ? [{ id: "regeneration", amplifier: 1, duration: 20 * 95 }, { id: "night_vision", amplifier: 0, duration: 20 * 440 }] : [];
  const joined = 60 * 24 * (3 + (h % 120));
  return {
    uuid, name,
    health: 20 - (h % 9), maxHealth: 20, hunger: 20 - (h % 7), xpLevel: 5 + (h % 40), xpTotal: 300 + (h % 9000), xpProgress: (h % 100) / 100,
    gamemode: MODES[h % MODES.length] ?? "survival",
    dimension: DIMENSIONS[h % DIMENSIONS.length] ?? "minecraft:overworld",
    pos: [(h % 4000) - 2000 + 0.5, 62 + (h % 40), ((h >>> 8) % 4000) - 2000 + 0.5],
    playtime, firstJoined: ago(joined), lastSeen: ago(lastSeenMinutes), ping: null, savedAt: ago(Math.min(lastSeenMinutes, 3)),
    inventory: (KITS[kit] ?? []).map((i) => ({ ...i })),
    enderChest: (CHESTS[kit] ?? []).map((i) => ({ ...i })),
    effects,
    stats: {
      playtime, playerKills: h % 14, deaths: 3 + (h % 40), mobKills: 200 + (h % 4000), mined: 4000 + (h % 90000), used: 2500 + (h % 60000),
      distance: 20000 + (h % 400000), jumps: 3000 + (h % 50000),
      distanceBy: [
        { id: "walk", count: 9000 + (h % 150000) }, { id: "sprint", count: 7000 + (h % 120000) }, { id: "aviate", count: h % 90000 },
        { id: "boat", count: h % 20000 }, { id: "swim", count: 400 + (h % 6000) }, { id: "fall", count: 300 + (h % 3000) },
      ].sort((a, b) => b.count - a.count),
      topMined: [
        { id: "stone", count: 1500 + (h % 40000) }, { id: "deepslate", count: 700 + (h % 20000) }, { id: "dirt", count: 500 + (h % 9000) },
        { id: "oak_log", count: 200 + (h % 3000) }, { id: "iron_ore", count: 40 + (h % 700) }, { id: "diamond_ore", count: 3 + (h % 90) },
      ].sort((a, b) => b.count - a.count),
    },
    frozen: false, god: false, fly: false,
    history: [
      { at: ago(lastSeenMinutes + 4), kind: "join", text: "Joined the server", by: "" },
      { at: ago(lastSeenMinutes + 190), kind: "leave", text: "Left the server", by: "" },
      { at: ago(lastSeenMinutes + 215), kind: "death", text: `${name} was slain by Zombie`, by: "" },
      { at: ago(lastSeenMinutes + 260), kind: "join", text: "Joined the server", by: "" },
      { at: ago(joined), kind: "join", text: "Joined the server", by: "" },
    ],
  };
}

const state: Record<string, Map<string, DemoPlayer>> = {};
const OFFLINE = [["OldTimer_Jo", 60 * 26], ["creeper_hugger", 60 * 24 * 9], ["Wanderer77", 60 * 24 * 41]] as const;

function playersFor(ctx: DemoPlayersContext): Map<string, DemoPlayer> {
  let map = state[ctx.serverId];
  if (!map) {
    map = new Map();
    for (const [name, minutes] of OFFLINE) map.set(ctx.uuidOf(name), sample(ctx.uuidOf(name), name, minutes));
    state[ctx.serverId] = map;
  }
  for (const name of ctx.online) {
    const uuid = ctx.uuidOf(name);
    if (!map.has(uuid)) map.set(uuid, sample(uuid, name, 0));
  }
  return map;
}

const isOnline = (ctx: DemoPlayersContext, p: DemoPlayer) => ctx.running && ctx.online.includes(p.name);

function summary(ctx: DemoPlayersContext, p: DemoPlayer): RosterPlayer {
  return {
    uuid: p.uuid, name: p.name, online: isOnline(ctx, p), health: p.health, maxHealth: p.maxHealth, gamemode: p.gamemode,
    dimension: p.dimension, playtime: p.playtime, firstJoined: p.firstJoined, lastSeen: isOnline(ctx, p) ? new Date().toISOString() : p.lastSeen, ping: null,
  };
}

const SLOT = /^(?:container\.([0-9]|[12][0-9]|3[0-5])|enderchest\.([0-9]|1[0-9]|2[0-6])|armor\.(?:head|chest|legs|feet)|weapon\.offhand)$/;
const ITEM = /^(?:[a-z0-9_.-]{1,32}:)?[a-z0-9_]{1,64}$/;
const ACTIONS = new Set(["tp-to", "tp-here", "heal", "feed", "kill", "freeze", "unfreeze", "god-on", "god-off", "fly-on", "fly-off", "gamemode", "health", "xp", "clear", "item-set", "item-remove", "item-move", "item-count", "effect-add", "effect-remove", "effect-clear"]);

function act(ctx: DemoPlayersContext, p: DemoPlayer, action: string, v: PlayerActionParams) {
  const slotOk = (s: string | undefined): s is string => typeof s === "string" && SLOT.test(s);
  const bag = (slot: string) => (slot.startsWith("enderchest.") ? p.enderChest : p.inventory);
  const take = (slot: string) => {
    const list = bag(slot);
    const i = list.findIndex((x) => x.slot === slot);
    return i >= 0 ? list.splice(i, 1)[0] : undefined;
  };
  switch (action) {
    case "tp-to":
    case "tp-here": {
      const me = v.admin ?? "";
      if (!ctx.online.includes(me) || me === p.name) throw new ApiError(409, "That player isn't online. Join the server, then try again");
      return;
    }
    case "heal":
      p.health = p.maxHealth;
      return;
    case "feed":
      p.hunger = 20;
      return;
    case "kill":
      p.health = p.maxHealth;
      p.hunger = 20;
      p.history.unshift({ at: new Date().toISOString(), kind: "death", text: `${p.name} was killed`, by: "" });
      return;
    case "clear":
      p.inventory = [];
      return;
    case "freeze":
    case "unfreeze":
      p.frozen = action === "freeze";
      return;
    case "god-on":
    case "god-off":
      p.god = action === "god-on";
      p.effects = p.effects.filter((e) => e.id !== "resistance");
      if (p.god) p.effects.push({ id: "resistance", amplifier: 4, duration: -1 });
      return;
    case "fly-on":
    case "fly-off":
      throw new ApiError(409, "Minecraft has no command for flight. Install the EssentialsX plugin and restart the server to switch it from here.");
    case "gamemode":
      if (!v.mode || !["survival", "creative", "adventure", "spectator"].includes(v.mode)) throw new ApiError(400, "unknown game mode");
      p.gamemode = v.mode;
      return;
    case "health": {
      const max = p.maxHealth ?? 20;
      if (typeof v.value !== "number" || v.value < 1 || v.value > max) throw new ApiError(400, `health must be between 1 and ${max}`);
      p.health = v.value;
      return;
    }
    case "xp": {
      const amount = Math.floor(v.value ?? 0);
      if ((v.unit !== "points" && v.unit !== "levels") || amount < 1 || amount > 1000000) throw new ApiError(400, "experience must be between 1 and 1,000,000");
      if (v.unit === "levels") p.xpLevel = (p.xpLevel ?? 0) + amount;
      else p.xpTotal = (p.xpTotal ?? 0) + amount;
      return;
    }
    case "item-set":
      if (!slotOk(v.slot) || !v.item || !ITEM.test(v.item) || !v.count || v.count < 1 || v.count > 99) throw new ApiError(400, "choose an item and a quantity from 1 to 99");
      take(v.slot);
      bag(v.slot).push({ slot: v.slot, id: v.item.replace(/^minecraft:/, ""), count: Math.floor(v.count), damage: null, name: null, enchanted: false });
      return;
    case "item-remove":
      if (!slotOk(v.slot)) throw new ApiError(400, "unknown inventory slot");
      take(v.slot);
      return;
    case "item-count": {
      if (!slotOk(v.slot) || !v.count || v.count < 1 || v.count > 99) throw new ApiError(400, "quantity must be between 1 and 99");
      const it = bag(v.slot).find((x) => x.slot === v.slot);
      if (!it) throw new ApiError(409, "Those slots changed in the game. Refresh and try again.");
      it.count = Math.floor(v.count);
      return;
    }
    case "item-move": {
      if (!slotOk(v.slot) || !slotOk(v.to) || v.slot === v.to) throw new ApiError(400, "unknown inventory slot");
      if (bag(v.to).some((x) => x.slot === v.to) || !bag(v.slot).some((x) => x.slot === v.slot)) throw new ApiError(409, "Those slots changed in the game. Refresh and try again.");
      const it = take(v.slot);
      if (it) bag(v.to).push({ ...it, slot: v.to });
      return;
    }
    case "effect-add": {
      const amplifier = v.amplifier ?? 0;
      if (!v.effect || !/^[a-z_]{2,40}$/.test(v.effect) || amplifier < 0 || amplifier > 255) throw new ApiError(400, "choose an effect and a level from 1 to 256");
      if (!v.infinite && (!v.seconds || v.seconds < 1 || v.seconds > 1000000)) throw new ApiError(400, "duration must be between 1 second and 1,000,000 seconds");
      p.effects = p.effects.filter((e) => e.id !== v.effect);
      p.effects.push({ id: v.effect, amplifier, duration: v.infinite ? -1 : (v.seconds ?? 0) * 20 });
      p.god = p.effects.some((e) => e.id === "resistance" && e.amplifier >= 4);
      return;
    }
    case "effect-remove":
      p.effects = p.effects.filter((e) => e.id !== v.effect);
      p.god = p.effects.some((e) => e.id === "resistance" && e.amplifier >= 4);
      return;
    case "effect-clear":
      p.effects = [];
      p.god = false;
      return;
  }
}

function kindOf(action: string): PlayerEvent["kind"] {
  if (action.startsWith("item-") || action === "clear") return "inventory";
  if (action.startsWith("tp-")) return "teleport";
  if (action === "gamemode") return "gamemode";
  return "admin";
}

/** Answers the Player Management routes of one sample server. */
export function demoPlayers(ctx: DemoPlayersContext, method: string, sub: string, query: URLSearchParams, body: Record<string, unknown>): unknown {
  const map = playersFor(ctx);
  if (method === "GET" && sub === "roster") {
    const roster: Roster = { running: ctx.running, max: ctx.max, players: [...map.values()].map((p) => summary(ctx, p)) };
    return roster;
  }
  const p = map.get(query.get("uuid") ?? "");
  if (!p) throw new ApiError(404, "not found");
  if (method === "GET" && sub === "roster/player") {
    const { history: _history, ...rest } = p;
    const detail: PlayerDetail = {
      ...rest, ...summary(ctx, p),
      inventory: p.inventory.map((i) => ({ ...i })), enderChest: p.enderChest.map((i) => ({ ...i })), effects: p.effects.map((e) => ({ ...e })),
      savedAt: isOnline(ctx, p) ? new Date().toISOString() : p.savedAt,
      capabilities: { flight: false, health: true, itemCount: true, itemMove: true },
    };
    return detail;
  }
  if (method === "GET" && sub === "roster/history") return [...p.history].sort((a, b) => b.at.localeCompare(a.at));
  if (method === "POST" && sub === "roster/action") {
    const action = query.get("do") ?? "";
    if (!ACTIONS.has(action)) throw new ApiError(400, "unknown action");
    if (!ctx.running) throw new ApiError(409, "Start the server first: players can only be changed while it runs");
    if (query.get("name") !== p.name) throw new ApiError(400, "player name and ID don't match");
    if (!isOnline(ctx, p)) throw new ApiError(409, `${p.name} is offline. Players can only be changed while they are on the server`);
    act(ctx, p, action, body as PlayerActionParams);
    p.savedAt = new Date().toISOString();
    p.history.unshift({ at: new Date().toISOString(), kind: kindOf(action), text: `player.${action}`, by: "admin" });
    ctx.log(`player.${action}`, ctx.serverName, p.name);
    return { ok: true };
  }
  throw new ApiError(404, "Not found");
}
