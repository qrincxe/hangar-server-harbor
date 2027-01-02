import { ATLAS_COLS, B, TILE, paintAtlas, tileOf } from "./voxel-data";
import type { WorldKind } from "./voxel-data";

let sheet: ReturnType<typeof paintAtlas> | null = null;
let canvas: HTMLCanvasElement | null = null;

/** The block textures as one sheet. Browser only. */
export function atlas() {
  sheet ??= paintAtlas();
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.width = sheet.width;
    canvas.height = sheet.height;
    const image = new ImageData(sheet.width, sheet.height);
    image.data.set(sheet.pixels);
    canvas.getContext("2d")?.putImageData(image, 0, 0);
  }
  return { ...sheet, canvas };
}

const cache = new Map<string, string>();

/** One 16x16 face of a block as an image address. face: 0 top, 1 side, 2 bottom. */
export function tileImage(id: number, face: 0 | 1 | 2): string {
  const key = `t${id}/${face}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const out = document.createElement("canvas");
  out.width = out.height = TILE;
  const t = tileOf(id, face);
  out.getContext("2d")?.drawImage(atlas().canvas, (t % ATLAS_COLS) * TILE, Math.floor(t / ATLAS_COLS) * TILE, TILE, TILE, 0, 0, TILE, TILE);
  const url = out.toDataURL();
  cache.set(key, url);
  return url;
}

/** A small picture of a block seen from its corner, for the hotbar. */
export function blockIcon(id: number): string {
  const key = `i${id}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const out = document.createElement("canvas");
  out.width = out.height = 48;
  const g = out.getContext("2d");
  if (!g) return "";
  g.imageSmoothingEnabled = false;
  const draw = (face: 0 | 1 | 2, m: [number, number, number, number, number, number], shade: number) => {
    const t = tileOf(id, face);
    g.setTransform(...m);
    g.drawImage(atlas().canvas, (t % ATLAS_COLS) * TILE, Math.floor(t / ATLAS_COLS) * TILE, TILE, TILE, 0, 0, TILE, TILE);
    g.fillStyle = `rgba(0,0,0,${shade})`;
    g.fillRect(0, 0, TILE, TILE);
  };
  draw(0, [1.25, -0.625, 1.25, 0.625, 4, 14], 0);
  draw(1, [1.25, 0.625, 0, 1.375, 4, 14], 0.22);
  draw(1, [1.25, -0.625, 0, 1.375, 24, 24], 0.42);
  const url = out.toDataURL();
  cache.set(key, url);
  return url;
}

export const BLOCK_NAME: Record<number, string> = {
  [B.GRASS]: "Grass", [B.PLANKS]: "Planks", [B.COBBLE]: "Cobblestone", [B.GLASS]: "Glass", [B.GLOW]: "Glowstone", [B.TNT]: "TNT",
  [B.SNOW]: "Snow", [B.ICE]: "Ice", [B.EMBER]: "Ember rock", [B.MAGMA]: "Magma", [B.AMBER]: "Amber crystal", [B.OBSIDIAN]: "Obsidian",
  [B.PALE]: "Pale stone", [B.PALE_BRICK]: "Pale bricks", [B.VIOLET]: "Violet crystal",
};

/** The worlds the island can become: name, signature block, what the hotbar offers and whether day and night exist there. */
export const WORLDS: Record<WorldKind, { name: string; about: string; block: number; ground: number; hotbar: readonly number[]; daylight: boolean }> = {
  meadow: { name: "Meadow", about: "Grass, a pond and a cabin", block: B.GRASS, ground: B.GRASS, hotbar: [B.GRASS, B.PLANKS, B.COBBLE, B.GLASS, B.GLOW, B.TNT], daylight: true },
  frost: { name: "Frostpeak", about: "Snow, pines and a frozen fall", block: B.SNOW, ground: B.SNOW, hotbar: [B.SNOW, B.ICE, B.PLANKS, B.COBBLE, B.GLOW, B.TNT], daylight: true },
  ember: { name: "Emberdeep", about: "Lava, magma and amber spires", block: B.MAGMA, ground: B.EMBER, hotbar: [B.EMBER, B.MAGMA, B.AMBER, B.OBSIDIAN, B.GLASS, B.TNT], daylight: false },
  void: { name: "Starvoid", about: "Pale ruins adrift among the stars", block: B.VIOLET, ground: B.PALE, hotbar: [B.PALE, B.PALE_BRICK, B.VIOLET, B.OBSIDIAN, B.GLASS, B.TNT], daylight: false },
};
