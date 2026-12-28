import { api } from "@/lib/api/client";
import type { Gamemode, PlayerActionName, PlayerActionParams } from "@/lib/api/types";

// Shared words, lists and small maths for Player Management.

/** Carries out one fixed player action. The panel checks permission and records who did it. */
export function playerAction(serverId: string, player: { uuid: string; name: string }, action: PlayerActionName, params: PlayerActionParams = {}) {
  const query = new URLSearchParams({ uuid: player.uuid, name: player.name, do: action });
  return api.post<{ ok: boolean }>(`/servers/${serverId}/roster/action?${query.toString()}`, params);
}

export const PREF_MY_PLAYER = "minepanel.players.me";

export const GAMEMODES: { id: Gamemode; label: string }[] = [
  { id: "survival", label: "Survival" },
  { id: "creative", label: "Creative" },
  { id: "adventure", label: "Adventure" },
  { id: "spectator", label: "Spectator" },
];

export function gamemodeLabel(mode: Gamemode | null): string {
  return GAMEMODES.find((g) => g.id === mode)?.label ?? "—";
}

const DIMENSIONS: Record<string, string> = {
  "minecraft:overworld": "Overworld",
  "minecraft:the_nether": "Nether",
  "minecraft:the_end": "The End",
};

export function dimensionLabel(id: string | null): string {
  if (!id) return "—";
  return DIMENSIONS[id] ?? titleCase(id.replace(/^[a-z0-9_.-]+:/, ""));
}

export function titleCase(id: string): string {
  return id
    .split(/[_/]/)
    .filter(Boolean)
    .map((w) => (w[0]?.toUpperCase() ?? "") + w.slice(1))
    .join(" ");
}

/** "diamond_sword" or "minecraft:diamond_sword" to "Diamond Sword". */
export function itemLabel(id: string): string {
  return titleCase(id.replace(/^minecraft:/, "").replace(/^[a-z0-9_.-]+:/, ""));
}

export function formatPlaytime(seconds: number | null): string {
  if (seconds === null) return "—";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h >= 48) return `${Math.floor(h / 24)}d ${h % 24}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function formatBlocks(blocks: number): string {
  if (blocks >= 1000) return `${(blocks / 1000).toFixed(blocks >= 100000 ? 0 : 1)} km`;
  return `${Math.round(blocks)} m`;
}

export function formatCount(n: number): string {
  return Math.round(n).toLocaleString();
}

/** Time left on an effect, from game ticks (20 a second). */
export function formatTicks(ticks: number): string {
  if (ticks < 0) return "Never ends";
  const total = Math.floor(ticks / 20);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

const ROMAN: [number, string][] = [[100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
export function roman(level: number): string {
  let n = level;
  let out = "";
  for (const [value, letters] of ROMAN) {
    while (n >= value) {
      out += letters;
      n -= value;
    }
  }
  return out;
}

export const EFFECTS: { id: string; label: string; good: boolean }[] = [
  { id: "speed", label: "Speed", good: true },
  { id: "slowness", label: "Slowness", good: false },
  { id: "haste", label: "Haste", good: true },
  { id: "mining_fatigue", label: "Mining Fatigue", good: false },
  { id: "strength", label: "Strength", good: true },
  { id: "instant_health", label: "Instant Health", good: true },
  { id: "instant_damage", label: "Instant Damage", good: false },
  { id: "jump_boost", label: "Jump Boost", good: true },
  { id: "nausea", label: "Nausea", good: false },
  { id: "regeneration", label: "Regeneration", good: true },
  { id: "resistance", label: "Resistance", good: true },
  { id: "fire_resistance", label: "Fire Resistance", good: true },
  { id: "water_breathing", label: "Water Breathing", good: true },
  { id: "invisibility", label: "Invisibility", good: true },
  { id: "blindness", label: "Blindness", good: false },
  { id: "night_vision", label: "Night Vision", good: true },
  { id: "hunger", label: "Hunger", good: false },
  { id: "weakness", label: "Weakness", good: false },
  { id: "poison", label: "Poison", good: false },
  { id: "wither", label: "Wither", good: false },
  { id: "health_boost", label: "Health Boost", good: true },
  { id: "absorption", label: "Absorption", good: true },
  { id: "saturation", label: "Saturation", good: true },
  { id: "glowing", label: "Glowing", good: true },
  { id: "levitation", label: "Levitation", good: false },
  { id: "luck", label: "Luck", good: true },
  { id: "unluck", label: "Bad Luck", good: false },
  { id: "slow_falling", label: "Slow Falling", good: true },
  { id: "conduit_power", label: "Conduit Power", good: true },
  { id: "dolphins_grace", label: "Dolphin's Grace", good: true },
  { id: "darkness", label: "Darkness", good: false },
];

export function effectInfo(id: string): { label: string; good: boolean } {
  return EFFECTS.find((e) => e.id === id) ?? { label: titleCase(id), good: true };
}

const TOOL_USES: Record<string, number> = { wooden: 59, stone: 131, copper: 190, iron: 250, golden: 32, diamond: 1561, netherite: 2031 };
const ARMOR_FACTOR: Record<string, number> = { leather: 5, chainmail: 15, copper: 11, iron: 15, golden: 7, diamond: 33, netherite: 37 };
const ARMOR_PIECE: Record<string, number> = { helmet: 11, chestplate: 16, leggings: 15, boots: 13 };
const OTHER_USES: Record<string, number> = {
  bow: 384, crossbow: 465, trident: 250, shield: 336, elytra: 432, fishing_rod: 64, flint_and_steel: 64, shears: 238,
  carrot_on_a_stick: 25, warped_fungus_on_a_stick: 100, mace: 500, brush: 64, turtle_helmet: 275,
};

/** How many uses an item has when new, or null when it never wears out. */
export function maxDurability(id: string): number | null {
  const other = OTHER_USES[id];
  if (other) return other;
  const cut = id.lastIndexOf("_");
  if (cut < 0) return null;
  const material = id.slice(0, cut);
  const piece = id.slice(cut + 1);
  if (["sword", "pickaxe", "axe", "shovel", "hoe"].includes(piece)) return TOOL_USES[material] ?? null;
  const factor = ARMOR_FACTOR[material];
  const base = ARMOR_PIECE[piece];
  return factor && base ? factor * base : null;
}

const MATERIALS = ["wooden", "stone", "iron", "golden", "diamond", "netherite"];
const ARMORS = ["leather", "chainmail", "iron", "golden", "diamond", "netherite"];
const COMMON = [
  "bow", "crossbow", "arrow", "shield", "trident", "mace", "elytra", "totem_of_undying", "fishing_rod", "shears", "flint_and_steel",
  "golden_apple", "enchanted_golden_apple", "apple", "bread", "cooked_beef", "cooked_porkchop", "cooked_chicken", "cooked_mutton",
  "cooked_salmon", "cooked_cod", "baked_potato", "carrot", "golden_carrot", "cookie", "pumpkin_pie", "melon_slice", "sweet_berries", "cake",
  "diamond", "emerald", "netherite_ingot", "netherite_scrap", "gold_ingot", "iron_ingot", "copper_ingot", "coal", "charcoal", "redstone",
  "lapis_lazuli", "quartz", "amethyst_shard", "flint", "gold_nugget", "iron_nugget",
  "diamond_block", "emerald_block", "gold_block", "iron_block", "netherite_block", "redstone_block", "coal_block", "lapis_block",
  "ender_pearl", "ender_eye", "blaze_rod", "blaze_powder", "nether_star", "ghast_tear", "slime_ball", "gunpowder", "bone", "bone_meal",
  "string", "feather", "leather", "stick", "paper", "book", "enchanted_book", "experience_bottle", "name_tag", "lead", "saddle", "map",
  "torch", "lantern", "bucket", "water_bucket", "lava_bucket", "milk_bucket", "glass_bottle", "potion", "splash_potion", "firework_rocket",
  "stone", "cobblestone", "deepslate", "cobbled_deepslate", "dirt", "grass_block", "sand", "gravel", "glass", "obsidian", "crying_obsidian",
  "netherrack", "end_stone", "bricks", "stone_bricks", "oak_log", "spruce_log", "birch_log", "oak_planks", "spruce_planks", "birch_planks",
  "white_wool", "red_wool", "blue_wool", "green_wool", "black_wool", "tnt", "chest", "ender_chest", "shulker_box", "crafting_table", "furnace",
  "anvil", "enchanting_table", "bookshelf", "beacon", "hopper", "piston", "redstone_torch", "repeater", "ladder", "scaffolding", "white_bed",
  "oak_sapling", "wheat", "wheat_seeds", "sugar_cane", "ice", "snow_block", "sponge", "oak_boat", "minecart", "rail", "compass", "clock", "spyglass",
];

/** Items offered in the picker. Any other Minecraft item can still be typed by its ID. */
export const ITEM_CATALOG: string[] = [
  ...MATERIALS.flatMap((m) => ["sword", "pickaxe", "axe", "shovel", "hoe"].map((t) => `${m}_${t}`)),
  ...ARMORS.flatMap((m) => ["helmet", "chestplate", "leggings", "boots"].map((p) => `${m}_${p}`)),
  ...COMMON,
];

export const ITEM_ID = /^(?:[a-z0-9_.-]{1,32}:)?[a-z0-9_]{1,64}$/;

/** Slots as Minecraft names them, in the order the inventory screen shows them. */
export const SLOTS = {
  armor: ["armor.head", "armor.chest", "armor.legs", "armor.feet"],
  offhand: "weapon.offhand",
  main: Array.from({ length: 27 }, (_, i) => `container.${i + 9}`),
  hotbar: Array.from({ length: 9 }, (_, i) => `container.${i}`),
  ender: Array.from({ length: 27 }, (_, i) => `enderchest.${i}`),
};

export function slotLabel(slot: string): string {
  const [group = "", key = ""] = slot.split(".");
  const n = Number(key);
  if (group === "armor") return { head: "Helmet", chest: "Chestplate", legs: "Leggings", feet: "Boots" }[key] ?? "Armor";
  if (group === "weapon") return "Offhand";
  if (group === "enderchest") return `Ender Chest slot ${n + 1}`;
  if (n < 9) return `Hotbar slot ${n + 1}`;
  return `Inventory slot ${n - 8}`;
}

/** What each recorded player action is called in Activity and in a player's history. */
export const PLAYER_ACTION_LABELS: Record<string, string> = {
  "player.action": "Moderated a player on",
  "player.manage": "Managed a player on",
  "player.kick": "Kicked a player from",
  "player.ban": "Banned a player on",
  "player.pardon": "Unbanned a player on",
  "player.op": "Made a player operator on",
  "player.deop": "Removed an operator on",
  "player.whitelist-add": "Whitelisted a player on",
  "player.whitelist-remove": "Removed a player from the whitelist of",
  "player.tp-to": "Teleported to a player on",
  "player.tp-here": "Teleported a player on",
  "player.heal": "Healed a player on",
  "player.feed": "Fed a player on",
  "player.kill": "Killed a player on",
  "player.freeze": "Froze a player on",
  "player.unfreeze": "Unfroze a player on",
  "player.god-on": "Turned on god mode for a player on",
  "player.god-off": "Turned off god mode for a player on",
  "player.fly-on": "Allowed a player to fly on",
  "player.fly-off": "Stopped a player flying on",
  "player.gamemode": "Changed a player's game mode on",
  "player.health": "Set a player's health on",
  "player.xp": "Gave experience to a player on",
  "player.clear": "Cleared a player's inventory on",
  "player.item-set": "Added an item for a player on",
  "player.item-remove": "Removed a player's item on",
  "player.item-move": "Moved a player's item on",
  "player.item-count": "Changed a player's item quantity on",
  "player.effect-add": "Gave an effect to a player on",
  "player.effect-remove": "Removed a player's effect on",
  "player.effect-clear": "Cleared a player's effects on",
};

/** The same actions, worded for one player's own timeline. */
export const HISTORY_TEXT: Record<string, string> = {
  "player.action": "Moderation action",
  "player.manage": "Changed by an administrator",
  "player.kick": "Kicked from the server",
  "player.ban": "Banned",
  "player.pardon": "Unbanned",
  "player.op": "Made an operator",
  "player.deop": "Operator removed",
  "player.whitelist-add": "Added to the whitelist",
  "player.whitelist-remove": "Removed from the whitelist",
  "player.tp-to": "An administrator teleported to them",
  "player.tp-here": "Teleported to an administrator",
  "player.heal": "Healed",
  "player.feed": "Fed",
  "player.kill": "Killed by an administrator",
  "player.freeze": "Frozen in place",
  "player.unfreeze": "Unfrozen",
  "player.god-on": "God mode turned on",
  "player.god-off": "God mode turned off",
  "player.fly-on": "Flight turned on",
  "player.fly-off": "Flight turned off",
  "player.gamemode": "Game mode changed",
  "player.health": "Health set",
  "player.xp": "Experience given",
  "player.clear": "Inventory cleared",
  "player.item-set": "Item added",
  "player.item-remove": "Item removed",
  "player.item-move": "Item moved",
  "player.item-count": "Item quantity changed",
  "player.effect-add": "Effect given",
  "player.effect-remove": "Effect removed",
  "player.effect-clear": "All effects cleared",
};
