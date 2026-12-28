import { beforeEach, describe, expect, it } from "vitest";

import { isModelSheet, itemInVersion, maxStack, resetTextureCache, sourceUsable, textureAnswer, textureFailed, textureLoaded, textureSources } from "@/lib/item-textures";

describe("Minecraft item textures and metadata", () => {
  beforeEach(resetTextureCache);

  it("maps an item ID to its texture, with or without the minecraft: prefix", () => {
    expect(textureSources("minecraft:diamond_sword")[0]).toBe("https://pub-d0a1a3c79c7f4b9da7b448cb1c6c4196.r2.dev/assets/diamond_sword.png");
    expect(textureSources("diamond_sword")).toEqual(textureSources("minecraft:diamond_sword"));
  });

  it("tries the present name of an item an older server reports under its old one", () => {
    expect(textureSources("grass")[1]).toBe("https://pub-d0a1a3c79c7f4b9da7b448cb1c6c4196.r2.dev/assets/short_grass.png");
  });

  it("maps variant-only items in the R2 pack to a real icon filename", () => {
    expect(textureSources("potion")[0]).toBe("https://pub-d0a1a3c79c7f4b9da7b448cb1c6c4196.r2.dev/assets/potion__water_bottle__8281f226.png");
    expect(textureSources("enchanted_book")[0]).toBe("https://pub-d0a1a3c79c7f4b9da7b448cb1c6c4196.r2.dev/assets/enchanted_book__enchanted_book_aqua_affinity__ae0c3ddb.png");
  });

  it("accepts 128px icons from R2 while rejecting wide model sheets from the flat-texture fallback", () => {
    const sources = textureSources("chest");
    expect(isModelSheet(sources[0] ?? "", 128)).toBe(false);
    expect(isModelSheet(sources[1] ?? "", 64)).toBe(true);
  });

  it("asks nothing for text that isn't an item ID", () => {
    expect(textureSources("../secret")).toEqual([]);
  });

  it("remembers the address that worked, and that an item has no picture", () => {
    const [first = "", second = ""] = textureSources("stone");
    expect(textureAnswer("stone")).toBeUndefined();
    textureLoaded("stone", first);
    expect(textureAnswer("minecraft:stone")).toBe(first);
    textureFailed("made_up", second, true);
    expect(textureAnswer("made_up")).toBeNull();
  });

  it("stops asking a source that only ever fails, but not one that has worked", () => {
    const [url = ""] = textureSources("stone");
    for (let i = 0; i < 6; i++) textureFailed(`missing_${i}`, url, false);
    expect(sourceUsable(url)).toBe(false);
    resetTextureCache();
    textureLoaded("stone", url);
    for (let i = 0; i < 6; i++) textureFailed(`missing_${i}`, url, false);
    expect(sourceUsable(url)).toBe(true);
  });

  it("knows the game's stack sizes", () => {
    expect(maxStack("stone")).toBe(64);
    expect(maxStack("minecraft:ender_pearl")).toBe(16);
    expect(maxStack("diamond_sword")).toBe(1);
  });

  it("lists only the items a Minecraft version has", () => {
    expect(itemInVersion("mace", "1.20.1")).toBe(false);
    expect(itemInVersion("mace", "1.21.4")).toBe(true);
    expect(itemInVersion("netherite_sword", "1.15.2")).toBe(false);
    expect(itemInVersion("netherite_sword", "1.16.5")).toBe(true);
    expect(itemInVersion("stone", "1.13")).toBe(true);
    expect(itemInVersion("mace", "")).toBe(true);
  });
});
