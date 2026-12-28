import { describe, expect, it } from "vitest";
import { demoRequest } from "@/lib/api/demo";
import type { AuditEntry, PlayerDetail, PlayerEvent, Roster } from "@/lib/api/types";
import { formatTicks, maxDurability, roman, slotLabel } from "@/lib/players";

const S = "/servers/a1b2c3d4";
const roster = async () => (await demoRequest("GET", `${S}/roster`, undefined)) as Roster;
const detail = async (uuid: string) => (await demoRequest("GET", `${S}/roster/player?uuid=${uuid}&fresh=1`, undefined)) as PlayerDetail;
const act = (p: { uuid: string; name: string }, action: string, body: unknown = {}) =>
  demoRequest("POST", `${S}/roster/action?uuid=${p.uuid}&name=${p.name}&do=${action}`, body);

describe("Player Management in the preview", () => {
  it("lists online and offline players, and never invents a ping", async () => {
    const r = await roster();
    expect(r.players.filter((p) => p.online).map((p) => p.name).sort()).toEqual(["Ayla", "Notch_Fan", "RedstoneRavi", "builder_kim"]);
    expect(r.players.some((p) => !p.online)).toBe(true);
    expect(r.players.every((p) => p.ping === null)).toBe(true);
  });

  it("moves an item only into an empty slot", async () => {
    const ayla = (await roster()).players.find((p) => p.name === "Ayla")!;
    const before = await detail(ayla.uuid);
    const [first, second] = before.inventory.filter((i) => i.slot.startsWith("container."));
    await expect(act(ayla, "item-move", { slot: first!.slot, to: second!.slot })).rejects.toMatchObject({ status: 409 });
    await act(ayla, "item-move", { slot: first!.slot, to: "container.35" });
    const after = await detail(ayla.uuid);
    expect(after.inventory.find((i) => i.slot === "container.35")?.id).toBe(first!.id);
    expect(after.inventory.some((i) => i.slot === first!.slot)).toBe(false);
  });

  it("refuses slots, items and quantities Minecraft doesn't have", async () => {
    const ayla = (await roster()).players.find((p) => p.name === "Ayla")!;
    await expect(act(ayla, "item-set", { slot: "container.99", item: "diamond", count: 1 })).rejects.toMatchObject({ status: 400 });
    await expect(act(ayla, "item-set", { slot: "container.30", item: "diamond 64", count: 1 })).rejects.toMatchObject({ status: 400 });
    await expect(act(ayla, "item-set", { slot: "container.30", item: "diamond", count: 100 })).rejects.toMatchObject({ status: 400 });
    await act(ayla, "item-set", { slot: "enderchest.5", item: "diamond", count: 7 });
    expect((await detail(ayla.uuid)).enderChest.find((i) => i.slot === "enderchest.5")).toMatchObject({ id: "diamond", count: 7 });
  });

  it("changes only players who are online, and only the player named", async () => {
    const r = await roster();
    const offline = r.players.find((p) => !p.online)!;
    const ayla = r.players.find((p) => p.name === "Ayla")!;
    await expect(act(offline, "heal")).rejects.toMatchObject({ status: 409 });
    await expect(act({ uuid: ayla.uuid, name: "Notch_Fan" }, "kill")).rejects.toMatchObject({ status: 400 });
    await expect(act(ayla, "op")).rejects.toMatchObject({ status: 400 });
  });

  it("says flight is unavailable instead of pretending", async () => {
    const ayla = (await roster()).players.find((p) => p.name === "Ayla")!;
    expect((await detail(ayla.uuid)).capabilities.flight).toBe(false);
    await expect(act(ayla, "fly-on")).rejects.toMatchObject({ status: 409 });
    expect((await detail(ayla.uuid)).fly).toBe(false);
  });

  it("records who did what in the player's history and in Activity", async () => {
    const kim = (await roster()).players.find((p) => p.name === "builder_kim")!;
    await act(kim, "heal");
    await act(kim, "clear");
    const d = await detail(kim.uuid);
    expect(d.health).toBe(d.maxHealth);
    expect(d.inventory).toEqual([]);
    const history = (await demoRequest("GET", `${S}/roster/history?uuid=${kim.uuid}`, undefined)) as PlayerEvent[];
    expect(history[0]).toMatchObject({ kind: "inventory", text: "player.clear", by: "admin" });
    expect(history[1]).toMatchObject({ kind: "admin", text: "player.heal", by: "admin" });
    const audit = (await demoRequest("GET", "/audit", undefined)) as AuditEntry[];
    expect(audit[0]).toMatchObject({ action: "player.clear", target: "Survival SMP", detail: "builder_kim" });
  });
});

describe("Player Management helpers", () => {
  it("knows how long tools and armor last", () => {
    expect(maxDurability("diamond_sword")).toBe(1561);
    expect(maxDurability("iron_chestplate")).toBe(240);
    expect(maxDurability("elytra")).toBe(432);
    expect(maxDurability("cobblestone")).toBeNull();
  });

  it("words levels, time left and slots the way players know them", () => {
    expect(roman(4)).toBe("IV");
    expect(roman(255)).toBe("CCLV");
    expect(formatTicks(20 * 95)).toBe("1:35");
    expect(formatTicks(-1)).toBe("Never ends");
    expect(slotLabel("container.0")).toBe("Hotbar slot 1");
    expect(slotLabel("container.9")).toBe("Inventory slot 1");
    expect(slotLabel("armor.head")).toBe("Helmet");
    expect(slotLabel("enderchest.26")).toBe("Ender Chest slot 27");
  });
});
