import { describe, expect, it } from "vitest";
import { demoRequest } from "@/lib/api/demo";
import type { User } from "@/lib/api/types";

describe("Preview user creation", () => {
  it("returns saved server selections and permissions", async () => {
    const access = [{ serverId: "a1b2c3d4", permissions: ["console", "power"] }];
    const user = await demoRequest("POST", "/users", { username: "selected", email: "selected@example.com", role: "user", access }) as User;
    expect(user.access).toEqual(access);
    const users = await demoRequest("GET", "/users", undefined) as User[];
    expect(users.find((u) => u.id === user.id)?.access).toEqual(access);
  });
  it("rejects missing servers without creating an account", async () => {
    await expect(demoRequest("POST", "/users", { username: "missing", role: "user", access: [{ serverId: "absent", permissions: ["console"] }] })).rejects.toThrow("no longer exists");
    const users = await demoRequest("GET", "/users", undefined) as User[];
    expect(users.some((u) => u.username === "missing")).toBe(false);
  });
  it("does not store limited server grants for global roles", async () => {
    const user = await demoRequest("POST", "/users", { username: "operator", role: "operator", access: [{ serverId: "a1b2c3d4", permissions: ["console"] }] }) as User;
    expect(user.access).toEqual([]);
  });
});