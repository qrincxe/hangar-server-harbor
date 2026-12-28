import { beforeEach, describe, expect, it } from "vitest";

import { itemInVersion, maxStack, resetTextureCache, sourceUsable, textureAnswer, textureFailed, textureLoaded, textureSources } from "@/lib/item-textures";

describe("Minecraft item textures and metadata", () => {
  beforeEach(resetTextureCache);

  it("maps an item ID to its texture, with or without the minecraft: prefix", () => {
    expect(textureSources("minecraft:diamond_sword")[0]).toBe("https://project-crafting.github.io/minecraft-auto-updated-textures-api/items/diamond_sword.png");
    expect(textureSources("diamond_sword")).toEqual(textureSources("minecraft:diamond_sword"));
  });

  it("tries the present name of an item an older server reports under its old one", () => {
    expect(textureSources("grass")[1]).toMatch(/\/items\/short_grass\.png$/);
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
