import { describe, expect, it } from "vitest";
import { api } from "@/lib/api/client";
import type { MapStatus, Server, WorldList } from "@/lib/api/types";
import { randomSeed, seedError, worldNameError } from "@/lib/worlds";

// Demo servers: c3d4e5f6 is stopped (Fabric), a1b2c3d4 is running (Paper).
const STOPPED = "/servers/c3d4e5f6";
const RUNNING = "/servers/a1b2c3d4";
const rejects = (p: Promise<unknown>, status: number) => expect(p).rejects.toMatchObject({ status });

describe("world names and seeds", () => {
  it("accepts simple folder names and refuses unsafe or reserved ones", () => {
    expect(worldNameError("survival_2")).toBeNull();
    for (const bad of ["", "../world", "my world", "-start", "a".repeat(33), "lobby_nether", "lobby_THE_END"]) expect(worldNameError(bad)).not.toBeNull();
  });
  it("allows word and number seeds on one line, up to 64 characters", () => {
    expect(seedError("")).toBeNull();
    expect(seedError("gargamel")).toBeNull();
    expect(seedError("-4172144997902289642")).toBeNull();
    expect(seedError("a".repeat(65))).not.toBeNull();
    expect(seedError("a\nb")).not.toBeNull();
    expect(seedError(" padded ")).not.toBeNull();
    expect(randomSeed()).toMatch(/^-?\d+$/);
  });
});

describe("world management", () => {
  it("creates a world from a chosen seed and switches a stopped server to it", async () => {
    const list = await api.post<WorldList>(`${STOPPED}/worlds`, { name: "skyblock", seed: "gargamel", levelType: "flat", structures: false, activate: true });
    expect(list.active).toBe("skyblock");
    expect(list.worlds[0]).toMatchObject({ name: "skyblock", active: true, generated: false, seed: "gargamel", levelType: "flat" });
    expect(list.worlds.find((w) => w.name === "world")).toMatchObject({ active: false, generated: true });
    expect((await api.get<Record<string, string>>(`${STOPPED}/properties`))["level-name"]).toBe("skyblock");
  });

  it("picks a random seed when none is given and refuses duplicate or invalid names", async () => {
    const list = await api.post<WorldList>(`${STOPPED}/worlds`, { name: "random1", seed: "", levelType: "normal", structures: true, activate: false });
    expect(list.worlds.find((w) => w.name === "random1")?.seed).toMatch(/^-?\d+$/);
    expect(list.active).toBe("skyblock");
    await rejects(api.post(`${STOPPED}/worlds`, { name: "RANDOM1", seed: "", levelType: "normal" }), 409);
    await rejects(api.post(`${STOPPED}/worlds`, { name: "plugins", seed: "", levelType: "normal" }), 409);
    await rejects(api.post(`${STOPPED}/worlds`, { name: "bad name", seed: "", levelType: "normal" }), 400);
    await rejects(api.post(`${STOPPED}/worlds`, { name: "odd", seed: "", levelType: "void" }), 400);
  });

  it("never deletes the active world, and deletes others only on request", async () => {
    await rejects(api.delete(`${STOPPED}/worlds?name=skyblock`), 409);
    const list = await api.delete<WorldList>(`${STOPPED}/worlds?name=random1`);
    expect(list.worlds.map((w) => w.name)).toEqual(["skyblock", "world"]);
  });

  it("regenerates a world with a new seed and backs up first when asked", async () => {
    const before = (await api.get<unknown[]>(`${STOPPED}/backups`)).length;
    const list = await api.post<WorldList>(`${STOPPED}/worlds/regenerate`, { name: "world", seed: "404", levelType: "amplified", structures: true, backup: true });
    expect(list.worlds.find((w) => w.name === "world")).toMatchObject({ generated: false, seed: "404", levelType: "amplified", size: 0 });
    expect((await api.get<unknown[]>(`${STOPPED}/backups`)).length).toBe(before + 1);
  });

  it("refuses to switch, regenerate or delete while the server is running, but allows planning a world", async () => {
    expect((await api.get<Server>(RUNNING)).status).toBe("running");
    const list = await api.post<WorldList>(`${RUNNING}/worlds`, { name: "later", seed: "1", levelType: "normal", structures: true, activate: false });
    expect(list.active).toBe("world");
    await rejects(api.post(`${RUNNING}/worlds`, { name: "now", seed: "1", levelType: "normal", activate: true }), 409);
    await rejects(api.post(`${RUNNING}/worlds/activate`, { name: "later" }), 409);
    await rejects(api.post(`${RUNNING}/worlds/regenerate`, { name: "world", seed: "", levelType: "normal" }), 409);
    await rejects(api.delete(`${RUNNING}/worlds?name=later`), 409);
    expect((await api.get<WorldList>(`${RUNNING}/worlds`)).worlds.find((w) => w.name === "world")?.generated).toBe(true);
  });
});

describe("live map in the demo", () => {
  it("never claims a map exists and records consent only when asked", async () => {
    expect(await api.get<MapStatus>(`${STOPPED}/map/status`)).toEqual({ supported: true, installed: false, accepted: false, ready: false, drawn: 0, activeWorld: "skyblock" });
    expect(await api.post<MapStatus>(`${STOPPED}/map/accept`)).toMatchObject({ accepted: true, ready: false, drawn: 0 });
    await rejects(api.post(`${STOPPED}/map/session`), 503);
  });
});
