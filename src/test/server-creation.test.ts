import { describe, expect, it } from "vitest";
import { api } from "@/lib/api/client";
import type { CreateServerInput, NodeInfo, Server } from "@/lib/api/types";

describe("server creation seeds", () => {
  it.each(["-4172144997902289642", "gargamel", "0", ""])("preserves seed %j in the new server's properties", async (seed) => {
    const nodes = await api.get<NodeInfo[]>("/nodes");
    const input: CreateServerInput = {
      name: "Seed test", description: "", nodeId: nodes[0]!.id, software: "paper", version: "1.21.4",
      ramMb: 2048, cpuLimit: 100, diskMb: 10240, port: null, maxPlayers: 20, acceptEula: true,
      properties: { "level-seed": seed },
    };
    const server = await api.post<Server>("/servers", input);
    const properties = await api.get<Record<string, string>>(`/servers/${server.id}/properties`);
    expect(properties["level-seed"]).toBe(seed);
    await api.delete(`/servers/${server.id}`);
  });
});