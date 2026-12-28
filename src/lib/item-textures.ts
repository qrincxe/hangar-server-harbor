import meta from "@/lib/item-meta.json";

/**
 * Where Minecraft item pictures come from, and what minecraft-data says about each item.
 * Pictures: the user's Cloudflare R2 pack first, then fallback icon sources, then the drawn icon.
 */
const R2 = "https://pub-d0a1a3c79c7f4b9da7b448cb1c6c4196.r2.dev/assets";
const TEXTURES = "https://project-crafting.github.io/minecraft-auto-updated-textures-api/items";
const SECOND = "https://mc.nerothe.com/img/1.21.8";

/** IDs Minecraft renamed: a server on an older version still reports the old one. */
const RENAMED: Record<string, string> = { grass: "short_grass", scute: "turtle_scute", chain: "iron_chain", grass_path: "dirt_path" };

/** Items stored in the R2 pack only under variant filenames. */
const R2_VARIANT: Record<string, string> = {
  enchanted_book: "enchanted_book__enchanted_book_aqua_affinity__ae0c3ddb",
  potion: "potion__water_bottle__8281f226",
  splash_potion: "splash_potion__splash_water_bottle__8281f226",
  lingering_potion: "lingering_potion__lingering_water_bottle__8281f226",
  tipped_arrow: "tipped_arrow__arrow_of_healing__387dc34b",
  suspicious_stew: "suspicious_stew__1c0f0534",
};

const STACK: Record<string, number> = meta.stack;
const AFTER: Record<string, string> = meta.after;

export const textureKey = (id: string) => id.replace(/^minecraft:/, "");

/** The addresses to try for one item, best first. Empty for anything that isn't a plain item ID. */
export function textureSources(id: string): string[] {
  const key = textureKey(id);
  if (!/^[a-z0-9_]+$/.test(key)) return [];
  const renamed = RENAMED[key];
  const r2Name = R2_VARIANT[key] ?? key;
  return [
    `${R2}/${r2Name}.png`,
    ...(renamed ? [`${R2}/${renamed}.png`] : []),
    `${TEXTURES}/${key}.png`,
    ...(renamed ? [`${TEXTURES}/${renamed}.png`] : []),
    `${SECOND}/minecraft_${key}.png`,
  ];
}

// One answer per item for as long as the page is open: the address that worked, or null when none did.
// The browser's own cache keeps the image files, so a picture is downloaded once.
const answers = new Map<string, string | null>();
// A source that keeps failing without ever working is down or blocked: stop asking it.
const health = new Map<string, { ok: boolean; failed: number }>();
const GIVE_UP_AFTER = 6;
const hostOf = (url: string) => (url.startsWith(R2) ? R2 : url.startsWith(TEXTURES) ? TEXTURES : SECOND);

/** Only the flat-texture fallback serves wide model sheets for chests, shields and shulker boxes. */
export function isModelSheet(url: string, naturalWidth: number): boolean {
  return url.startsWith(TEXTURES) && naturalWidth > 32;
}

export function sourceUsable(url: string): boolean {
  const h = health.get(hostOf(url));
  return !h || h.ok || h.failed < GIVE_UP_AFTER;
}

export function textureAnswer(id: string): string | null | undefined {
  return answers.get(textureKey(id));
}

export function textureLoaded(id: string, url: string): void {
  answers.set(textureKey(id), url);
  health.set(hostOf(url), { ok: true, failed: 0 });
}

/** Records one failed address. A missing picture (the host answers for others) doesn't count against the host. */
export function textureFailed(id: string, url: string, last: boolean): void {
  const host = hostOf(url);
  const h = health.get(host) ?? { ok: false, failed: 0 };
  health.set(host, { ok: h.ok, failed: h.failed + 1 });
  if (last) answers.set(textureKey(id), null);
}

export function resetTextureCache(): void {
  answers.clear();
  health.clear();
}

/** How many of this item fit in one slot, from minecraft-data. */
export function maxStack(id: string): number {
  return STACK[textureKey(id)] ?? 64;
}

function compareVersions(a: string, b: string): number {
  const [x, y] = [a.split(".").map(Number), b.split(".").map(Number)];
  for (let i = 0; i < 3; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Whether a Minecraft version has this item. An unknown or unreadable version hides nothing. */
export function itemInVersion(id: string, version: string): boolean {
  if (!/^\d+\.\d+(\.\d+)?$/.test(version)) return true;
  const after = AFTER[textureKey(id)];
  return !after || compareVersions(version, after) > 0;
}
