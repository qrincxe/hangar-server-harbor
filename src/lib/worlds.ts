// Rules for world names and seeds, shared by the forms and the demo data. The agent in
// backend/internal/agent/worlds.go enforces the same rules for a real panel.

import type { WorldType } from "./api/types";

export const WORLD_TYPE_INFO: Record<WorldType, { label: string; blurb: string }> = {
  normal: { label: "Default", blurb: "Regular Minecraft terrain." },
  flat: { label: "Superflat", blurb: "A flat world, good for building." },
  large_biomes: { label: "Large biomes", blurb: "The same terrain with much bigger biomes." },
  amplified: { label: "Amplified", blurb: "Extreme mountains. Needs a strong server." },
};

export function worldTypeLabel(levelType: string | null): string | null {
  if (!levelType) return null;
  return levelType in WORLD_TYPE_INFO ? WORLD_TYPE_INFO[levelType as WorldType].label : levelType;
}

/** Returns what is wrong with a world name, or null when it can be used. */
export function worldNameError(name: string): string | null {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(name))
    return "World names use letters, numbers, dashes and underscores, up to 32 characters";
  for (const suffix of ["_nether", "_the_end"])
    if (name.toLowerCase().endsWith(suffix)) return `World names can't end with ${suffix}: Minecraft uses that for dimensions`;
  return null;
}

/** Returns what is wrong with a seed, or null. An empty seed means "pick one at random". */
export function seedError(seed: string): string | null {
  return seed.length > 64 || /[\n\r\0]/.test(seed) || seed !== seed.trim() ? "Seeds can be up to 64 characters on one line" : null;
}

/** A random seed in the range Minecraft itself uses. */
export function randomSeed(): string {
  return crypto.getRandomValues(new BigInt64Array(1))[0]?.toString() ?? "0";
}
