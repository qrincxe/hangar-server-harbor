/**
 * The landing page's little block world: block list, pixel textures drawn in code and the island
 * generator. Nothing here touches three.js or the network, so a self-hosted panel shows it offline.
 */
export const B = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, COBBLE: 4, SAND: 5, WATER: 6, LOG: 7, LEAVES: 8, PLANKS: 9, GLASS: 10,
  COAL: 11, IRON: 12, GOLD: 13, DIAMOND: 14, TNT: 15, GLOW: 16, ROOF: 17, LAVA: 18,
  EMBER: 19, ASH: 20, MAGMA: 21, AMBER: 22, CHAR: 23, CRIMSON: 24, PALE: 25, PALE_BRICK: 26, VIOLET: 27, OBSIDIAN: 28, SNOW: 29, ICE: 30, PINE: 31,
} as const;

export const SIZE = 40;
export const HALF = 20;
export const inside = (x: number, y: number, z: number) => x >= -HALF && x < HALF && y >= -HALF && y < HALF && z >= -HALF && z < HALF;
export const cell = (x: number, y: number, z: number) => x + HALF + (z + HALF) * SIZE + (y + HALF) * SIZE * SIZE;
export const isOpaque = (id: number) => id !== B.AIR && id !== B.WATER && id !== B.GLASS && id !== B.ICE;
/** Blocks that light what is around them after dark. */
export const casts = (id: number) => id === B.GLOW || id === B.LAVA || id === B.AMBER || id === B.VIOLET;
/** Blocks that shine themselves. */
export const glows = (id: number) => casts(id) || id === B.MAGMA;

/** Atlas tile for a block's top, sides and bottom. */
const TILES: readonly (readonly [number, number, number])[] = [
  [0, 0, 0], [0, 1, 2], [2, 2, 2], [3, 3, 3], [4, 4, 4], [5, 5, 5], [6, 6, 6], [8, 7, 8], [9, 9, 9], [10, 10, 10], [11, 11, 11],
  [12, 12, 12], [13, 13, 13], [14, 14, 14], [15, 15, 15], [17, 16, 18], [19, 19, 19], [20, 20, 20], [21, 21, 21],
  [22, 22, 22], [23, 23, 23], [24, 24, 24], [25, 25, 25], [26, 26, 26], [27, 27, 27], [28, 28, 28], [29, 29, 29], [30, 30, 30], [31, 31, 31], [32, 33, 2], [34, 34, 34], [35, 35, 35],
];
export const tileOf = (id: number, face: 0 | 1 | 2) => (TILES[id] ?? [0, 0, 0])[face];

export const TILE = 16;
export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 8;

export function hash(x: number, y: number, seed = 0): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed + 1, 362437)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed), c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

type RGBA = readonly [number, number, number, number?];
const tone = (c: RGBA, by: number): RGBA => [c[0] + by, c[1] + by, c[2] + by, c[3] ?? 255];
const grain = (c: RGBA, amount: number, x: number, y: number, seed: number) => tone(c, Math.round((hash(x, y, seed) - 0.5) * amount));

const STONE: RGBA = [126, 126, 126];
const stone = (x: number, y: number): RGBA => tone(STONE, Math.round((hash(x >> 1, y >> 2, 31) - 0.5) * 22 + (hash(x, y, 32) - 0.5) * 12));
const ore = (c: RGBA, seed: number) => (x: number, y: number): RGBA => {
  const spot = hash(x >> 1, (y + (x >> 2)) >> 1, seed) > 0.78 && x > 0 && x < 15 && y > 0 && y < 15;
  return spot ? grain(c, 26, x, y, seed + 1) : stone(x, y);
};
const planks = (c: RGBA, seed: number) => (x: number, y: number): RGBA => {
  const row = y >> 2;
  if (y % 4 === 3) return tone(c, -38);
  if (x === (row * 7 + 3) % 16) return tone(c, -26);
  return tone(c, Math.round((hash(x >> 2, row, seed) - 0.5) * 18 + (hash(x, y, seed + 1) - 0.5) * 8));
};
const crystal = (c: RGBA, light: RGBA, dark: RGBA) => (x: number, y: number): RGBA => {
  if (x === 0 || y === 0 || x === 15 || y === 15) return dark;
  if ((x + y) % 6 === 0) return light;
  return (x - y + 16) % 7 === 0 ? dark : grain(c, 16, x, y, 69);
};
const DIRT: RGBA = [134, 96, 67];
const dirt = (x: number, y: number): RGBA => (hash(x, y, 3) > 0.9 ? tone(DIRT, -30) : grain(DIRT, 26, x, y, 4));
const grassTop = (x: number, y: number): RGBA => grain([104, 168, 58], 34, x, y, 1);
// Tiny 3x5 letters for the TNT label.
const TNT_LABEL = ["### # # ###", " #  ### # ", " #  ###  # ", " #  # #  # ", " #  # #  # "];

const PAINTERS: readonly ((x: number, y: number) => RGBA)[] = [
  grassTop,
  (x, y) => (y < 3 + Math.floor(hash(x, 0, 2) * 3) ? grassTop(x, y) : dirt(x, y)),
  dirt,
  stone,
  (x, y) => {
    const ox = x + ((y >> 2) % 2) * 3;
    const edge = y % 4 === 0 || ox % 6 === 0;
    return tone([122, 122, 122], edge ? -44 : Math.round((hash(Math.floor(ox / 6), y >> 2, 5) - 0.5) * 40));
  },
  (x, y) => grain([219, 207, 163], 20, x, y, 6),
  (x, y) => [48 + Math.round(hash(x >> 1, y, 7) * 18), 104 + Math.round(hash(x, y >> 1, 8) * 26), 222, 178],
  (x, y) => tone([104, 82, 50], Math.round((hash(x, 0, 9) - 0.5) * 34 + (hash(x, y >> 2, 10) - 0.5) * 12)),
  (x, y) => {
    const r = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
    if (r > 6.6) return tone([104, 82, 50], Math.round((hash(x, y, 11) - 0.5) * 20));
    return tone([186, 150, 96], Math.floor(r) % 2 === 0 ? -22 : 0);
  },
  (x, y) => (hash(x, y, 12) > 0.8 ? [28, 74, 24] : grain([58, 124, 40], 44, x, y, 13)),
  planks([166, 132, 80], 14),
  (x, y) => {
    if (x === 0 || y === 0 || x === 15 || y === 15) return [206, 230, 238, 255];
    return (x + y === 6 || x + y === 7) && x > 1 && x < 6 ? [235, 248, 252, 210] : [190, 225, 240, 34];
  },
  ore([44, 44, 44], 15),
  ore([214, 172, 142], 17),
  ore([248, 214, 64], 19),
  ore([88, 220, 214], 21),
  (x, y) => {
    if (y >= 5 && y <= 10) {
      const row = TNT_LABEL[y - 6];
      return row && row[x - 2] === "#" ? [30, 30, 30] : [232, 232, 232];
    }
    return tone([204, 52, 36], x % 4 === 3 ? -50 : Math.round((hash(x, y, 23) - 0.5) * 14));
  },
  (x, y) => {
    const r = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
    if (r < 1.6) return [40, 40, 40];
    return r < 5.6 ? grain([170, 170, 170], 18, x, y, 24) : tone([204, 52, 36], 0);
  },
  (x, y) => tone([204, 52, 36], x % 4 === 3 ? -50 : Math.round((hash(x, y, 25) - 0.5) * 14)),
  (x, y) => {
    const n = hash(x >> 1, y >> 1, 26);
    if (n > 0.8) return [255, 246, 190];
    return n < 0.22 ? [156, 108, 52] : grain([248, 208, 110], 26, x, y, 27);
  },
  planks([88, 58, 36], 28),
  (x, y) => (noise(x / 3, y / 3, 29) > 0.58 ? grain([252, 206, 70], 18, x, y, 30) : grain([226, 104, 18], 30, x, y, 30)),
  // 22 onward: the other worlds.
  (x, y) => tone([96, 40, 42], Math.round((hash(x >> 1, y >> 1, 70) - 0.5) * 30 + (hash(x, y, 71) - 0.5) * 14)),
  (x, y) => (hash(x, y, 72) > 0.9 ? [104, 98, 104] : grain([60, 56, 62], 18, x, y, 73)),
  (x, y) => {
    const n = Math.abs(noise(x / 2.6, y / 2.6, 74) - 0.5);
    if (n < 0.05) return [255, 170, 50];
    return n < 0.1 ? [206, 78, 22] : grain([58, 28, 26], 16, x, y, 75);
  },
  crystal([255, 176, 64], [255, 230, 160], [206, 116, 30]),
  (x, y) => (hash(x, y, 76) > 0.965 ? [184, 70, 30] : tone([48, 40, 42], Math.round((hash(x, 0, 77) - 0.5) * 22 + (hash(x, y >> 2, 78) - 0.5) * 8))),
  (x, y) => (hash(x, y, 79) > 0.8 ? [98, 18, 34] : grain([178, 42, 56], 44, x, y, 80)),
  (x, y) => tone([204, 198, 216], Math.round((hash(x >> 1, y >> 1, 81) - 0.5) * 22 + (hash(x, y, 82) - 0.5) * 10)),
  (x, y) => {
    const ox = x + ((y >> 2) % 2) * 4;
    return tone([190, 182, 206], y % 4 === 0 || ox % 8 === 0 ? -46 : Math.round((hash(ox >> 3, y >> 2, 83) - 0.5) * 24));
  },
  crystal([168, 98, 255], [228, 196, 255], [108, 52, 198]),
  (x, y) => (hash(x, y, 84) > 0.9 ? [74, 52, 112] : grain([28, 21, 44], 10, x, y, 85)),
  (x, y) => grain([238, 244, 250], 12, x, y, 86),
  (x, y) => (y < 4 + Math.floor(hash(x, 0, 87) * 3) ? grain([238, 244, 250], 12, x, y, 86) : dirt(x, y)),
  (x, y) => ((x + y * 2) % 9 === 0 ? [214, 236, 252, 215] : [142 + Math.round(hash(x >> 1, y >> 1, 88) * 18), 196, 242, 168]),
  (x, y) => (hash(x, y, 89) > 0.9 ? [228, 238, 246] : hash(x, y, 90) > 0.78 ? [18, 52, 42] : grain([42, 94, 72], 34, x, y, 91)),
];

export interface Atlas { pixels: Uint8ClampedArray; width: number; height: number; colour: (id: number) => [number, number, number] }

export function paintAtlas(): Atlas {
  const width = ATLAS_COLS * TILE, height = ATLAS_ROWS * TILE;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const average: [number, number, number][] = [];
  PAINTERS.forEach((painter, t) => {
    const ox = (t % ATLAS_COLS) * TILE, oy = Math.floor(t / ATLAS_COLS) * TILE;
    const sum: [number, number, number] = [0, 0, 0];
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const c = painter(x, y);
      pixels.set([c[0], c[1], c[2], c[3] ?? 255], ((oy + y) * width + ox + x) * 4);
      sum[0] += c[0]; sum[1] += c[1]; sum[2] += c[2];
    }
    average.push([sum[0] / 65280, sum[1] / 65280, sum[2] / 65280]);
  });
  return { pixels, width, height, colour: (id) => average[tileOf(id, 1)] ?? [0.5, 0.5, 0.5] };
}

/** Where the pig starts and returns to. */
export const SPAWN: readonly [number, number] = [-1, 1];

export type WorldKind = "meadow" | "frost" | "ember" | "void";
export const WORLD_KINDS: readonly WorldKind[] = ["meadow", "frost", "ember", "void"];

export function generateIsland(kind: WorldKind = "meadow"): Uint8Array {
  const world = new Uint8Array(SIZE * SIZE * SIZE);
  const get = (x: number, y: number, z: number) => (inside(x, y, z) ? world[cell(x, y, z)] ?? 0 : 0);
  const set = (x: number, y: number, z: number, id: number) => { if (inside(x, y, z)) world[cell(x, y, z)] = id; };
  const top = (x: number, z: number) => { for (let y = HALF - 1; y >= -HALF; y--) if (get(x, y, z)) return y; return null; };

  /** The floating lump of land itself; `pick` chooses each block from its depth below the surface. */
  const mass = (radius: number, rise: number, deep: number, pick: (x: number, y: number, z: number, height: number) => number) => {
    for (let x = -14; x <= 14; x++) for (let z = -14; z <= 14; z++) {
      const cx = x + 0.5, cz = z + 0.5;
      const t = Math.hypot(cx, cz) / (radius + (noise(x * 0.3 + 40, z * 0.3 + 40, 41) - 0.5) * 4.5);
      if (t >= 1) continue;
      const hill = 3.6 * rise * Math.exp(-((cx - 5.5) ** 2 + (cz + 5) ** 2) / 13);
      const height = Math.floor(0.4 + (1 - t * t) * 1.1 + hill + noise(x * 0.4, z * 0.4, 42) * 0.9);
      const depth = Math.floor(1 + Math.pow(1 - t, 0.75) * deep + noise(x * 0.55, z * 0.55, 43) * 3.2 + (hash(x, z, 44) > 0.88 ? 2 : 0));
      for (let y = -depth; y <= height; y++) set(x, y, z, pick(x, y, z, height));
    }
  };
  /** A pool with a shore, spilling over the near edge. */
  const pool = (liquid: number, bed: number, shore: number) => {
    for (let x = -9; x <= 0; x++) for (let z = -1; z <= 8; z++) {
      const d = Math.hypot(x + 0.5 + 4.5, z + 0.5 - 3.5);
      if (get(x, -2, z) === 0) continue;
      if (d < 2.7) { for (let y = 1; y < 8; y++) set(x, y, z, B.AIR); set(x, 0, z, liquid); set(x, -1, z, bed); }
      else if (d < 3.8) { const y = top(x, z); if (y !== null && y <= 1) set(x, y, z, shore); }
    }
    for (let x = -7; x >= -16; x--) {
      if (get(x, -1, 3) !== 0) { for (let y = 1; y < 8; y++) set(x, y, 3, B.AIR); set(x, 0, 3, liquid); set(x, -1, 3, bed); }
      else { for (let y = 0; y >= -9; y--) set(x, y, 3, liquid); break; }
    }
  };
  const tree = (x: number, z: number, h: number, log: number = B.LOG, leaves: number = B.LEAVES) => {
    const y0 = top(x, z);
    if (y0 === null) return;
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = h - 2; dy <= h + 1; dy++) {
      const reach = dy >= h ? 1 : 2;
      if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
      if (Math.abs(dx) === reach && Math.abs(dz) === reach && (dy === h + 1 || hash(x + dx, z + dz, 50 + dy) > 0.45)) continue;
      if (!get(x + dx, y0 + 1 + dy, z + dz)) set(x + dx, y0 + 1 + dy, z + dz, leaves);
    }
    for (let dy = 0; dy < h; dy++) set(x, y0 + 1 + dy, z, log);
  };
  /** A column standing on the ground: `h` blocks of `body` with `cap` on top. */
  const spire = (x: number, z: number, h: number, body: number, cap: number, gap = 0) => {
    const y0 = top(x, z);
    if (y0 === null) return;
    for (let dy = 1; dy <= h; dy++) set(x, y0 + dy, z, body);
    set(x, y0 + h + 1 + gap, z, cap);
  };

  if (kind === "ember") {
    mass(10.2, 1.5, 10, (x, y, z, height) => {
      if (y === height) return hash(x, z, 71) > 0.72 ? B.ASH : B.EMBER;
      if (y >= height - 2) return B.EMBER;
      const r = hash(x * 31 + y, z * 17 - y, 72);
      return r > 0.985 ? B.AMBER : r > 0.965 ? B.GOLD : r > 0.89 ? B.MAGMA : r < 0.03 && y < -2 ? B.LAVA : B.EMBER;
    });
    pool(B.LAVA, B.OBSIDIAN, B.OBSIDIAN);
    tree(-6, -4, 5, B.CHAR, B.CRIMSON); tree(8, 2, 4, B.CHAR, B.CRIMSON); tree(-1, -7, 3, B.CHAR, B.CRIMSON);
    spire(3, 2, 6, B.OBSIDIAN, B.AMBER); spire(4, 2, 3, B.OBSIDIAN, B.AMBER); spire(3, 3, 4, B.OBSIDIAN, B.MAGMA); spire(2, 1, 2, B.OBSIDIAN, B.AMBER);
    spire(-2, 7, 2, B.OBSIDIAN, B.AMBER); spire(9, -3, 3, B.OBSIDIAN, B.MAGMA);
    return world;
  }

  if (kind === "void") {
    mass(9.6, 0.3, 5, (x, y, z, height) => {
      if (y >= height - 1) return B.PALE;
      const r = hash(x * 31 + y, z * 17 - y, 73);
      return r > 0.97 ? B.VIOLET : r > 0.9 ? B.OBSIDIAN : B.PALE;
    });
    // Small islets drifting beside the main one.
    for (const [cx, cy, cz, r] of [[-14, 4, -8, 2.6], [13, 6, 6, 2.2], [11, -3, -13, 1.9], [-11, -5, 11, 1.7]] as const) {
      for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = -4; y <= 0; y++) {
        if (Math.hypot(x, z) + -y * 0.75 > r + (hash(cx + x, cz + z, 74) - 0.5)) continue;
        set(cx + x, cy + y, cz + z, y < -1 && hash(x + y, z - y, 75) > 0.8 ? B.VIOLET : B.PALE);
      }
    }
    set(13, 7, 6, B.VIOLET); set(-14, 5, -8, B.OBSIDIAN); set(-14, 6, -8, B.VIOLET);
    // A ruined ring of brick pillars, some still joined by a lintel.
    const heights = [5, 5, 3, 5, 5, 2, 4, 1];
    const ring = heights.map((h, i) => {
      const a = (i / heights.length) * Math.PI * 2 + 0.4;
      const x = Math.round(1 + Math.cos(a) * 6), z = Math.round(1 + Math.sin(a) * 6);
      spire(x, z, h - 1, B.PALE_BRICK, B.PALE_BRICK);
      return [x, z, (top(x, z) ?? 0)] as const;
    });
    for (const [from, to] of [[0, 1], [3, 4]] as const) {
      const a = ring[from], b = ring[to];
      if (!a || !b) continue;
      const y = Math.max(a[2], b[2]) + 1;
      for (let i = 0; i <= 8; i++) set(Math.round(a[0] + ((b[0] - a[0]) * i) / 8), y, Math.round(a[1] + ((b[1] - a[1]) * i) / 8), B.PALE_BRICK);
    }
    // A crystal hovering over its pedestal in the middle, and a few shards around.
    spire(1, 1, 1, B.OBSIDIAN, B.VIOLET, 2);
    const mid = top(1, 1);
    if (mid !== null) set(1, mid + 1, 1, B.VIOLET);
    spire(-5, -4, 3, B.VIOLET, B.VIOLET); spire(-4, -4, 1, B.VIOLET, B.VIOLET); spire(6, -5, 2, B.OBSIDIAN, B.VIOLET); spire(-6, 5, 1, B.OBSIDIAN, B.VIOLET);
    return world;
  }

  mass(10.4, 1, 9, (x, y, z, height) => {
    if (y === height) return B.GRASS;
    if (y >= height - 2) return B.DIRT;
    const r = hash(x * 31 + y, z * 17 - y, 45);
    return r > 0.992 ? B.DIAMOND : r > 0.98 ? B.GOLD : r > 0.955 ? B.IRON : r > 0.91 ? B.COAL : r < 0.012 && y < -3 ? B.LAVA : B.STONE;
  });
  pool(B.WATER, B.SAND, B.SAND);

  // Cabin: level the plot, then walls, windows, a lamp and a stepped roof.
  const base = 1;
  for (let x = 0; x <= 6; x++) for (let z = -1; z <= 5; z++) {
    for (let y = base + 1; y < 12; y++) set(x, y, z, B.AIR);
    if (get(x, -1, z) === 0 && Math.hypot(x, z) > 9.5) continue;
    for (let y = -1; y < base; y++) if (!get(x, y, z) || get(x, y, z) === B.GRASS) set(x, y, z, B.DIRT);
    set(x, base, z, B.GRASS);
  }
  for (let x = 1; x <= 5; x++) for (let z = 0; z <= 4; z++) {
    set(x, base, z, B.PLANKS);
    const wall = x === 1 || x === 5 || z === 0 || z === 4;
    const corner = (x === 1 || x === 5) && (z === 0 || z === 4);
    if (wall) for (let y = base + 1; y <= base + 3; y++) set(x, y, z, corner ? B.LOG : y === base + 1 ? B.COBBLE : B.PLANKS);
  }
  set(3, base + 1, 4, B.AIR); set(3, base + 2, 4, B.AIR);
  set(1, base + 2, 2, B.GLASS); set(5, base + 2, 2, B.GLASS); set(3, base + 2, 0, B.GLASS); set(2, base + 2, 4, B.GLASS); set(4, base + 2, 4, B.GLASS);
  for (let step = 0; step <= 3; step++) for (let x = step; x <= 6 - step; x++) for (let z = -1 + step; z <= 5 - step; z++) set(x, base + 4 + step, z, B.ROOF);
  set(3, base + 4, 2, B.GLOW);

  tree(-6, -4, 5); tree(8, 2, 4); tree(7, -6, 4); tree(-1, -7, 4);

  // Lamp post by the path.
  const lamp = top(-1, 5);
  if (lamp !== null) { set(-1, lamp + 1, 5, B.COBBLE); set(-1, lamp + 2, 5, B.COBBLE); set(-1, lamp + 3, 5, B.GLOW); }

  if (kind === "frost") {
    // The same island under snow: frozen pond and waterfall, snowy pines, and a white cap on the roof.
    const swap: Record<number, number> = { [B.GRASS]: B.SNOW, [B.WATER]: B.ICE, [B.LEAVES]: B.PINE, [B.SAND]: B.SNOW };
    for (let i = 0; i < world.length; i++) { const to = swap[world[i] ?? 0]; if (to) world[i] = to; }
  }
  return world;
}
