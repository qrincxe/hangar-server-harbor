import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { FilesTab } from "@/components/server-tabs/files";
import { api } from "@/lib/api/client";
import type { Server } from "@/lib/api/types";

vi.mock("@tanstack/react-router", () => ({ ClientOnly: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/file-code-editor", () => ({ default: ({ value, onChange, onSave }: { value: string; onChange: (v: string) => void; onSave: () => void }) => <textarea aria-label="File contents" value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.ctrlKey && e.key === "s") onSave(); }} /> }));
vi.mock("@/lib/api/client", () => ({ api: { get: vi.fn(), put: vi.fn(), previewImage: vi.fn() }, errorMessage: (e: Error) => e.message }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function mount() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><FilesTab server={{ id: "s1" } as Server} /></QueryClientProvider>);
}

it("saves the edited file rather than its original contents", async () => {
  vi.mocked(api.get).mockImplementation(async (path) => path.includes("/content?") ? { content: "view-distance=10" } : [{ name: "server.properties", path: "server.properties", dir: false, size: 16, modifiedAt: new Date().toISOString() }] as never);
  vi.mocked(api.put).mockResolvedValue({ ok: true });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "server.properties" }));
  const editor = await screen.findByRole("textbox", { name: "File contents" });
  fireEvent.change(editor, { target: { value: "view-distance=12" } });
  fireEvent.click(screen.getByRole("button", { name: "Save file" }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith("/servers/s1/files/content", { path: "server.properties", content: "view-distance=12" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("opens an image preview instead of the text editor", async () => {
  vi.mocked(api.get).mockResolvedValue([{ name: "logo.png", path: "logo.png", dir: false, size: 40, modifiedAt: new Date().toISOString() }]);
  vi.mocked(api.previewImage).mockResolvedValue("data:image/png;base64,aGVsbG8=");
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "logo.png" }));
  expect(await screen.findByRole("img", { name: "logo.png" })).toBeVisible();
  expect(api.previewImage).toHaveBeenCalledWith("/servers/s1/files/download?path=logo.png");
  expect(screen.queryByRole("textbox", { name: "File contents" })).toBeNull();
});