import { describe, expect, it, vi } from "vitest";
import { validateAddonFile, uploadAddon } from "@/lib/addon-upload";
import { api } from "@/lib/api/client";
import { demoRequest } from "@/lib/api/demo";

 describe("Direct JAR upload", () => {
  it("accepts only non-empty JAR files up to 256 MB with safe filenames", () => {
    expect(() => validateAddonFile({ name: "Plugin.jar", size: 100 })).not.toThrow();
    for (const name of ["plugin.zip", "../plugin.jar", "unsafe!.jar"]) expect(() => validateAddonFile({ name, size: 100 })).toThrow(".jar");
    expect(() => validateAddonFile({ name: "Plugin.jar", size: 0 })).toThrow("non-empty");
    expect(() => validateAddonFile({ name: "Plugin.jar", size: 256 * 1024 * 1024 + 1 })).toThrow("256 MB");
  });
  it("sends a JAR through the permission-scoped addon endpoint", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValueOnce({ uploaded: ["Plugin.jar"] });
    const file = new File(["jar"], "Plugin.jar");
    await uploadAddon("a1b2c3d4", "plugin", file, false);
    expect(post).toHaveBeenCalledWith("/servers/a1b2c3d4/addons/upload?kind=plugin&overwrite=false", expect.any(FormData));
    const body = post.mock.calls[0]?.[1] as FormData;
    expect((body.get("files") as File).name).toBe("Plugin.jar");
    post.mockRestore();
  });
  it("shows uploaded JARs in Installed and requires confirmed replacement", async () => {
    const data = new FormData(); data.append("files", new File(["jar"], "Direct-Test.jar"));
    const path = "/servers/a1b2c3d4/addons/upload?kind=plugin";
    await expect(demoRequest("POST", path, data)).resolves.toEqual({ uploaded: ["Direct-Test.jar"] });
    const list = await demoRequest("GET", "/servers/a1b2c3d4/addons?kind=plugin", undefined);
    expect(list).toEqual(expect.arrayContaining([expect.objectContaining({ file: "Direct-Test.jar", source: "manual" })]));
    await expect(demoRequest("POST", path, data)).rejects.toThrow("confirm replacement");
    await expect(demoRequest("POST", path + "&overwrite=true", data)).resolves.toEqual({ uploaded: ["Direct-Test.jar"] });
  });
});
