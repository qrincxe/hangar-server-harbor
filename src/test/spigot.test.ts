import { describe, expect, it } from "vitest";
import { demoRequest } from "@/lib/api/demo";

describe("SpigotMC preview boundaries", () => {
  it("clearly states that browsing and versions require the installed VPS panel", async () => {
    await expect(demoRequest("GET", "/servers/a1b2c3d4/marketplace/search?source=spigot&kind=plugin", undefined)).rejects.toThrow("not available in the demo preview");
    await expect(demoRequest("GET", "/servers/a1b2c3d4/marketplace/versions?source=spigot&projectId=28140", undefined)).rejects.toThrow("not this demo preview");
  });
  it("never pretends to auto-install a SpigotMC download", async () => {
    await expect(demoRequest("POST", "/servers/a1b2c3d4/addons", { source: "spigot", kind: "plugin", projectId: "28140" })).rejects.toThrow("must be obtained on SpigotMC");
  });
});
