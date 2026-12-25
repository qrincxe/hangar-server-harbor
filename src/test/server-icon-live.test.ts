import { afterEach, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

it("loads VPS icons through the authenticated file download without browser caching", async () => {
  vi.stubEnv("VITE_MINEPANEL_LIVE", "1");
  vi.resetModules();
  const fetch = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["png-bytes"], { type: "application/octet-stream" }) });
  vi.stubGlobal("fetch", fetch);
  const { api } = await import("@/lib/api/client");
  const preview = await api.fileImage("/servers/test-id/files/download?path=server-icon.png");
  expect(preview).toMatch(/^data:image\/png;base64,/);
  expect(fetch).toHaveBeenCalledWith("/api/v1/servers/test-id/files/download?path=server-icon.png", {
    credentials: "same-origin", headers: { "X-Requested-With": "MinePanel" }, cache: "no-store",
  });
});