import { afterEach, describe, expect, it, vi } from "vitest";
import { fileLanguage, imageType } from "@/lib/file-preview";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

describe("File previews", () => {
  it("recognises images without treating HTML or JAR files as images", () => {
    expect(imageType("plugins/logo.JPG")).toBe("image/jpeg");
    expect(imageType("world/icon.webp")).toBe("image/webp");
    expect(imageType("logo.svg")).toBe("image/svg+xml");
    expect(imageType("page.html")).toBeUndefined();
    expect(imageType("plugin.jar")).toBeUndefined();
  });
  it("selects the language for Minecraft settings", () => {
    expect(fileLanguage("server.properties")).toBe("ini");
    expect(fileLanguage("plugins/config.yml")).toBe("yaml");
    expect(fileLanguage("pack.mcmeta")).toBe("json");
    expect(fileLanguage("latest.log")).toBe("plaintext");
  });
  it("loads private images via the authenticated file API and assigns an image MIME type", async () => {
    vi.stubEnv("VITE_MINEPANEL_LIVE", "1");
    vi.resetModules();
    const fetch = vi.fn().mockResolvedValue(new Response(new Blob(["jpeg"], { type: "application/octet-stream" })));
    vi.stubGlobal("fetch", fetch);
    const { api } = await import("@/lib/api/client");
    expect(await api.previewImage("/servers/s1/files/download?path=plugins%2Flogo.jpg")).toMatch(/^data:image\/jpeg;base64,/);
    expect(fetch).toHaveBeenCalledWith("/api/v1/servers/s1/files/download?path=plugins%2Flogo.jpg", expect.objectContaining({ credentials: "same-origin", cache: "no-store" }));
    await expect(api.previewImage("/servers/s1/files/download?path=page.html")).rejects.toThrow("format");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("rejects oversized previews before reading the response body", async () => {
    vi.stubEnv("VITE_MINEPANEL_LIVE", "1");
    vi.resetModules();
    const blob = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ "Content-Length": String(10 * 1024 * 1024 + 1) }), blob }));
    const { api } = await import("@/lib/api/client");
    await expect(api.previewImage("/servers/s1/files/download?path=large.png")).rejects.toThrow("10 MB");
    expect(blob).not.toHaveBeenCalled();
  });
});