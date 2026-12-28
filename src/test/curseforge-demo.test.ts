import { describe, expect, it } from "vitest";
import { demoRequest } from "@/lib/api/demo";

describe("CurseForge demo isolation", () => {
  it("never substitutes Modrinth search, versions or installation for CurseForge", async () => {
    const base = "/servers/a1b2c3d4";
    await expect(demoRequest("GET", `${base}/marketplace/search?kind=plugin&source=curseforge`, undefined)).rejects.toThrow("private API key on your VPS");
    await expect(demoRequest("GET", `${base}/marketplace/versions?kind=plugin&source=curseforge&projectId=42`, undefined)).rejects.toThrow("demo preview");
    await expect(demoRequest("POST", `${base}/addons`, { kind: "plugin", source: "curseforge", projectId: "42", versionId: "99" })).rejects.toThrow("demo preview");
  });
});