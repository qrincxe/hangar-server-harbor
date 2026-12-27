import { afterEach, describe, expect, it, vi } from "vitest";
import { writeClipboard } from "@/lib/clipboard";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

function clipboard(value: unknown) {
  vi.stubGlobal("navigator", { clipboard: value });
}

describe("clipboard", () => {
  it("copies the exact address using the modern API", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    clipboard({ writeText });
    await writeClipboard("mc.example.com:25565");
    expect(writeText).toHaveBeenCalledWith("mc.example.com:25565");
  });

  it.each(["missing", "blocked"])("copies on %s clipboard access and restores focus", async (mode) => {
    clipboard(mode === "missing" ? undefined : { writeText: vi.fn().mockRejectedValue(new Error("Denied")) });
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();
    const exec = vi.fn(() => {
      expect((document.activeElement as HTMLTextAreaElement).value).toBe("192.0.2.1:25565");
      return true;
    });
    Object.defineProperty(document, "execCommand", { configurable: true, value: exec });
    await writeClipboard("192.0.2.1:25565");
    expect(exec).toHaveBeenCalledWith("copy");
    expect(document.querySelector("textarea")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("rejects rather than claiming success when fallback copying fails", async () => {
    clipboard(undefined);
    Object.defineProperty(document, "execCommand", { configurable: true, value: () => false });
    await expect(writeClipboard("address")).rejects.toThrow("Clipboard access is unavailable");
    expect(document.querySelector("textarea")).toBeNull();
  });
});