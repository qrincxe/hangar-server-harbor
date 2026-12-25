import { describe, expect, it, vi } from "vitest";
import { validateIconFile, uploadServerIcon } from "@/lib/server-icon";
import { api } from "@/lib/api/client";

describe("Minecraft server icons", () => {
  it("accepts supported images and rejects other formats and oversized files", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp"]) expect(() => validateIconFile({ type, size: 100 })).not.toThrow();
    expect(() => validateIconFile({ type: "image/svg+xml", size: 100 })).toThrow("PNG, JPG or WebP");
    expect(() => validateIconFile({ type: "image/png", size: 5 * 1024 * 1024 + 1 })).toThrow("5 MB");
  });
  it("uploads to the main server folder with Minecraft's fixed filename", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ ok: true });
    const get = vi.spyOn(api, "get").mockResolvedValue([{ name: "server-icon.png", dir: false, size: 4 }]);
    try {
      await uploadServerIcon("test-id", new File(["test"], "anything.png", { type: "image/png" }));
      expect(post).toHaveBeenCalledOnce();
      const [path, body] = post.mock.calls[0]!;
      expect(path).toBe("/servers/test-id/files/upload?path=");
      expect(body).toBeInstanceOf(FormData);
      expect((body as FormData).getAll("files")).toHaveLength(1);
      expect(((body as FormData).get("files") as File).name).toBe("server-icon.png");
      expect(get).toHaveBeenCalledWith("/servers/test-id/files?path=");
    } finally { post.mockRestore(); get.mockRestore(); }
  });
  it("doesn't claim success when the uploaded file is missing", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ ok: true });
    const get = vi.spyOn(api, "get").mockResolvedValue([]);
    try {
      await expect(uploadServerIcon("test-id", new File(["test"], "icon.png", { type: "image/png" }))).rejects.toThrow("wasn't found");
    } finally { post.mockRestore(); get.mockRestore(); }
  });
});