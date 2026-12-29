import { useMemo, useState } from "react";

import { isModelSheet, sourceUsable, textureAnswer, textureFailed, textureKey, textureLoaded, textureSources } from "@/lib/item-textures";
import { cn } from "@/lib/utils";

// Minecraft item pictures. Every item gets a small pixel drawing made in code (its shape from the
// kind of item, its colour from the material), so the inventory reads offline and in the demo.
// A real panel also asks a public icon site for the game's own picture and shows it once loaded.
// Colours here are pixel data for the drawings, not interface colours.

// . empty · k outline · c light · a main · b dark · h handle · i handle dark · w pale
const SHAPES = {
  sword: ["..........kk", ".........kck", "........kcak", ".......kcak.", "......kcak..", ".k...kcak...", ".kk.kcak....", "..kkcak.....", "..khkk......", ".khikk......", "khi..kk.....", "kk.........."],
  pickaxe: ["..kkkkkk....", ".kccaaabk...", "..kkkkhabk..", ".....khkak..", "....khi.kak.", "...khi..kbk.", "..khi...kbk.", ".khi.....k..", "khi.........", "ki..........", "............", "............"],
  axe: [".....kkk....", "....kcaak...", "...kcaahk...", "...kaahik...", "...kbkhi....", "....khi.....", "...khi......", "..khi.......", ".khi........", "khi.........", "ki..........", "............"],
  shovel: [".......kkk..", "......kcaak.", "......kaaak.", "......kaabk.", ".....khkkk..", "....khi.....", "...khi......", "..khi.......", ".khi........", "khi.........", "ki..........", "............"],
  hoe: ["....kkkkk...", "...kcaaak...", "....kkhkk...", ".....khi....", "....khi.....", "...khi......", "..khi.......", ".khi........", "khi.........", "ki..........", "............", "............"],
  helmet: ["............", "..kkkkkkkk..", ".kccaaaaabk.", ".kcaaaaaabk.", ".kaaaaaaabk.", ".kaakkkkabk.", ".kak....kbk.", ".kak....kbk.", ".kkk....kkk.", "............", "............", "............"],
  chestplate: ["............", ".kk......kk.", "kcakk..kkabk", "kcaaakkaaabk", ".kkaaaaaakk.", "..kcaaaabk..", "..kcaaaabk..", "..kcaaaabk..", "..kaaaabbk..", "..kkkkkkkk..", "............", "............"],
  leggings: ["............", "..kkkkkkkk..", "..kcaaaabk..", "..kcaaaabk..", "..kcakkabk..", "..kak..kbk..", "..kak..kbk..", "..kak..kbk..", "..kak..kbk..", "..kkk..kkk..", "............", "............"],
  boots: ["............", "............", "..kkk..kkk..", "..kak..kak..", "..kak..kak..", "..kak..kak..", ".kcak..kack.", "kcaak..kaack", "kabbk..kbbak", "kkkkk..kkkkk", "............", "............"],
  bow: [".....kkk....", "....khhk....", "...khk.w....", "..khk..w....", "..kik..w....", "..kik..w....", "..khk..w....", "...khk.w....", "....khhk....", ".....kkk....", "............", "............"],
  ingot: ["............", "............", "....kkkkkk..", "...kccccak..", "..kccaaabkk.", ".kcaaaabkbk.", ".kaaaabkbbk.", ".kkkkkkbbk..", "..kbbbbkk...", "...kkkkk....", "............", "............"],
  gem: ["............", "....kkkk....", "...kccack...", "..kccaaabk..", ".kcaaaaaabk.", ".kaaaaaabbk.", "..kaaaabbk..", "...kaabbk...", "....kabk....", ".....kk.....", "............", "............"],
  food: ["............", "......kk....", ".....kh.....", "...kkkkkk...", "..kccaaaak..", ".kcaaaaaabk.", ".kaaaaaaabk.", ".kaaaaaabbk.", ".kaaaaabbbk.", "..kaabbbbk..", "...kkkkkk...", "............"],
  bottle: ["............", "....kkkk....", "....khhk....", ".....kk.....", "....kwwk....", "...kwccwk...", "..kwcaaawk..", "..kcaaaabk..", "..kaaaabbk..", "...kabbbk...", "....kkkk....", "............"],
  book: ["............", "..kkkkkkkk..", ".kcaaaaaawk.", ".kcaaaaaawk.", ".kcaakkaawk.", ".kcaaaaaawk.", ".kcaaaaaawk.", ".kcaaaaaawk.", ".kbbbbbbbwk.", ".kwwwwwwwwk.", "..kkkkkkkk..", "............"],
  rod: ["..........kk", ".........kck", "........kcak", ".......kcak.", "......kcak..", ".....kcak...", "....kcak....", "...kcak.....", "..kcak......", ".kcak.......", "kcak........", "kkk........."],
  block: ["....cccc....", "..cccccccc..", "cccccccccccc", "aaccccccccbb", "aaaaccccbbbb", "aaaaaabbbbbb", "aaaaaabbbbbb", "aaaaaabbbbbb", "aaaaaabbbbbb", "..aaaabbbb..", "....aabb....", "............"],
} as const;
type Shape = keyof typeof SHAPES;

const MATERIAL: Record<string, string> = {
  wooden: "#9c7a4a", stone: "#8e8e8e", iron: "#d6d6d6", golden: "#f2cf3d", diamond: "#4cdcd2", netherite: "#4d464a",
  leather: "#a0603b", chainmail: "#a8adb3", copper: "#d87a52", turtle: "#47b85a",
};
const DYES: Record<string, string> = {
  white: "#e9ecec", orange: "#f07613", magenta: "#bd44b3", light_blue: "#3aafd9", yellow: "#f8c627", lime: "#70b919", pink: "#ed8dac",
  light_gray: "#8e8e86", gray: "#3e4447", cyan: "#158991", purple: "#792aac", blue: "#35399d", brown: "#724728", green: "#546d1b",
  red: "#a12722", black: "#141519",
};
// First match wins, so more specific words come first.
const WORDS: [string, string][] = [
  ["golden_apple", "#f2cf3d"], ["golden_carrot", "#f2b63d"], ["grass", "#6aad42"], ["leaves", "#3f8a2f"], ["sapling", "#4f9a35"], ["dirt", "#8a5f3c"],
  ["deepslate", "#4d4d52"], ["cobblestone", "#7b7b7b"], ["stone", "#8a8a8a"], ["gravel", "#857f7b"], ["andesite", "#888a88"],
  ["spruce", "#6b4f2e"], ["birch", "#d5c58a"], ["oak", "#a8834d"], ["planks", "#a8834d"], ["log", "#6f5433"], ["chest", "#a06d2c"],
  ["crafting", "#a8834d"], ["ladder", "#a8834d"], ["bookshelf", "#a8834d"], ["sand", "#dfd3a0"], ["glass", "#cfe8ef"], ["obsidian", "#2a2038"],
  ["tnt", "#d9432f"], ["redstone", "#d21f1f"], ["lapis", "#2b5fc7"], ["emerald", "#2fd06a"], ["diamond", "#4cdcd2"], ["netherite", "#4d464a"],
  ["gold", "#f2cf3d"], ["iron", "#d6d6d6"], ["charcoal", "#3a3530"], ["coal", "#2f2f35"], ["copper", "#d87a52"], ["quartz", "#ece6dc"],
  ["amethyst", "#a678f1"], ["netherrack", "#7a2f2f"], ["nether_star", "#e6f0d0"], ["end_stone", "#dcdc9a"], ["ender", "#1f7a6a"],
  ["water", "#3f76e4"], ["lava", "#e8731d"], ["milk", "#f2f2f2"], ["snow", "#eef6ff"], ["ice", "#a9cdf5"], ["bread", "#c9913f"],
  ["wheat", "#d5b84a"], ["cooked", "#9a5a35"], ["beef", "#c04a3f"], ["porkchop", "#e58a8a"], ["chicken", "#eac7b0"], ["mutton", "#c2554b"],
  ["salmon", "#d86a54"], ["cod", "#c9a57c"], ["apple", "#d9342b"], ["carrot", "#ea8b23"], ["potato", "#c9a35a"], ["melon", "#7fbf3f"],
  ["berries", "#b3243a"], ["cookie", "#c98a45"], ["pie", "#d9933a"], ["cake", "#f0e6dc"], ["torch", "#f6c343"], ["lantern", "#e8a83a"],
  ["bone", "#e8e6da"], ["arrow", "#c9c9c9"], ["blaze", "#f0a81f"], ["experience", "#b6f23c"], ["potion", "#c653d9"], ["enchanted_book", "#8a5ad6"],
  ["book", "#7a4a2a"], ["paper", "#e8e2cf"], ["map", "#e3d6a8"], ["totem", "#f0d469"], ["elytra", "#8a8fb8"], ["shield", "#8a6a3a"],
  ["bucket", "#d6d6d6"], ["string", "#eeeeee"], ["feather", "#f2f2f2"], ["slime", "#7fd45f"], ["honey", "#e8a21f"], ["prismarine", "#5fb8a5"],
  ["brick", "#a8553f"], ["terracotta", "#b0694a"], ["clay", "#a2a8b8"], ["gunpowder", "#6a6a6a"], ["ghast", "#dfeef0"], ["flint", "#3a3a3f"],
  ["sugar", "#8fc76a"], ["sponge", "#c9c94a"], ["furnace", "#7b7b7b"], ["anvil", "#4a4a4f"], ["hopper", "#4a4a4f"], ["piston", "#9a8a5a"],
  ["beacon", "#7fe0e0"], ["enchanting", "#3a2a4f"], ["rail", "#8a7a5a"], ["minecart", "#9a9a9a"], ["boat", "#a8834d"], ["bed", "#a12722"],
  ["compass", "#b03a3a"], ["clock", "#f2cf3d"], ["spyglass", "#d87a52"], ["name_tag", "#d5c58a"], ["lead", "#b08a5a"], ["saddle", "#c06a2a"],
  ["firework", "#d9432f"], ["shears", "#c9c9c9"], ["trident", "#4ca89a"], ["mace", "#8a8a9a"], ["scaffolding", "#d5b46a"], ["shulker", "#9a6a9a"],
];

const FOODS = ["apple", "bread", "beef", "porkchop", "chicken", "mutton", "cod", "salmon", "carrot", "potato", "cookie", "melon_slice", "stew", "pie", "berries", "rabbit", "cake"];
const GEMS = ["diamond", "emerald", "amethyst_shard", "quartz", "lapis_lazuli", "ender_pearl", "ender_eye", "redstone", "coal", "charcoal", "flint", "nether_star", "prismarine_shard", "slime_ball", "ghast_tear", "gunpowder", "blaze_powder", "bone_meal", "totem_of_undying", "compass", "clock"];
const BOTTLES = ["potion", "bottle", "bucket"];
const BOOKS = ["book", "paper", "map", "name_tag"];
const RODS = ["stick", "blaze_rod", "bone", "arrow", "torch", "end_rod", "trident", "lead", "string", "feather", "spyglass", "firework_rocket", "mace", "shears", "flint_and_steel"];

function shapeOf(id: string): Shape {
  const piece = id.slice(id.lastIndexOf("_") + 1);
  if (piece === "sword" || piece === "pickaxe" || piece === "axe" || piece === "shovel" || piece === "hoe" || piece === "helmet" || piece === "chestplate" || piece === "leggings" || piece === "boots") return piece;
  if (id === "bow" || id === "crossbow" || id === "fishing_rod") return "bow";
  if (id === "shield" || id === "elytra") return "chestplate";
  if (id.endsWith("_ingot") || id.endsWith("_nugget") || id === "netherite_scrap" || id === "brick" || id === "nether_brick") return "ingot";
  if (BOTTLES.some((w) => id.endsWith(w))) return "bottle";
  if (BOOKS.some((w) => id === w || id.endsWith(`_${w}`))) return "book";
  if (FOODS.some((w) => id === w || id.endsWith(`_${w}`) || id.startsWith(`${w}_`)) && !id.endsWith("_block")) return "food";
  if (GEMS.includes(id)) return "gem";
  if (RODS.includes(id)) return "rod";
  return "block";
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function hex(n: number): string {
  return Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
}

/** A muted colour for items no rule names, steady for the same item. */
function fallbackColour(id: string): string {
  const h = hash(id);
  const hue = (h % 360) / 60;
  const light = (44 + (h % 14)) / 100;
  const chroma = (1 - Math.abs(2 * light - 1)) * 0.28;
  const x = chroma * (1 - Math.abs((hue % 2) - 1));
  const [r, g, b] = [[chroma, x, 0], [x, chroma, 0], [0, chroma, x], [0, x, chroma], [x, 0, chroma], [chroma, 0, x]][Math.floor(hue) % 6] ?? [0, 0, 0];
  const m = light - chroma / 2;
  return `#${hex(((r ?? 0) + m) * 255)}${hex(((g ?? 0) + m) * 255)}${hex(((b ?? 0) + m) * 255)}`;
}

function colourOf(id: string): string {
  const material = MATERIAL[id.slice(0, id.indexOf("_"))];
  if (material && shapeOf(id) !== "block") return material;
  for (const [dye, colour] of Object.entries(DYES)) if (id.startsWith(`${dye}_`)) return colour;
  for (const [word, colour] of WORDS) if (id.includes(word)) return colour;
  return fallbackColour(id);
}

/** Mixes a #rrggbb colour towards black or white by a share from 0 to 1. */
function shade(colour: string, towards: 0 | 255, amount: number): string {
  const part = (i: number) => parseInt(colour.slice(i, i + 2), 16) * (1 - amount) + towards * amount;
  return `#${hex(part(1))}${hex(part(3))}${hex(part(5))}`;
}

// Each drawing is built once as a tiny picture, so a grid of hundreds of items is one element each.
const drawings = new Map<string, string>();
export function drawing(id: string): string {
  const known = drawings.get(id);
  if (known) return known;
  const main = colourOf(id);
  const fills: Record<string, string> = {
    a: main, b: shade(main, 0, 0.3), c: shade(main, 255, 0.32), k: shade(main, 0, 0.68),
    h: "#8a6a3a", i: "#5c4424", w: "#e6e6e6",
  };
  let rects = "";
  SHAPES[shapeOf(id)].forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const c = row[x] ?? ".";
      let end = x + 1;
      while (end < row.length && row[end] === c) end++;
      const fill = fills[c];
      if (fill) rects += `<rect x='${x}' y='${y}' width='${end - x}' height='1' fill='${fill}'/>`;
      x = end;
    }
  });
  const url = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' shape-rendering='crispEdges'>${rects}</svg>`)}`;
  drawings.set(id, url);
  return url;
}

/**
 * One item's picture: the game's own texture, with the drawn icon underneath until it arrives and
 * whenever no source has it. Decorative: the item's name is given by the slot around it.
 */
export function ItemIcon({ id, enchanted = false, className }: { id: string; enchanted?: boolean; className?: string | undefined }) {
  const key = textureKey(id);
  const sources = useMemo(() => textureSources(key), [key]);
  // Which address is being tried, remembered per item so a slot that changes item starts over.
  const [tried, setTried] = useState({ key, at: 0, loaded: false });
  const now = tried.key === key ? tried : { key, at: 0, loaded: false };
  const known = textureAnswer(key);
  let at = now.at;
  while (known === undefined && at < sources.length && !sourceUsable(sources[at] ?? "")) at++;
  const url = known !== undefined ? known : (sources[at] ?? null);
  const shown = url !== null && (now.loaded || known === url);
  const next = (failed: string) => {
    textureFailed(key, failed, at + 1 >= sources.length);
    setTried({ key, at: at + 1, loaded: false });
  };
  return (
    <span className={cn("relative block size-8 shrink-0", enchanted && "[filter:drop-shadow(0_0_3px_#b06cff)]", className)}>
      {!shown ? <img src={drawing(key)} alt="" draggable={false} className="size-full [image-rendering:pixelated]" /> : null}
      {url ? (
        <img
          key={url}
          src={url}
          alt=""
          loading="lazy"
          draggable={false}
          data-texture={key}
          onLoad={(e) => {
            // Chests, shields and shulker boxes come as a model sheet rather than an icon: try the next source.
            if (isModelSheet(url, e.currentTarget.naturalWidth)) return next(url);
            textureLoaded(key, url);
            setTried({ key, at, loaded: true });
          }}
          onError={() => next(url)}
          // An animated texture is a strip of frames: show the first.
          className={cn("absolute inset-0 size-full object-cover object-top [image-rendering:pixelated]", !shown && "opacity-0")}
        />
      ) : null}
    </span>
  );
}
