import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddonsTab } from "@/components/server-tabs/addons";
import { api } from "@/lib/api/client";
import type { Server } from "@/lib/api/types";

vi.mock("@/lib/api/client", () => ({ api: { get: vi.fn() }, errorMessage: (e: Error) => e.message }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const project = (id: number) => ({ source: "modrinth", id: String(id), title: `Plugin ${id}`, author: "Author", downloads: 10, description: "A plugin" });

function mount() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <AddonsTab server={{ id: "s1", software: "paper", version: "1.21.4" } as Server} kind="plugin" />
  </QueryClientProvider>);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Browse" }), { button: 0, ctrlKey: false });
}

describe("Plugin Load more", () => {
  it("offers only Modrinth and Hangar for browsing", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    vi.mocked(api.get).mockResolvedValue([]);
    mount();
    fireEvent.click(screen.getByRole("combobox", { name: "Source" }));
    expect(await screen.findByRole("option", { name: "Modrinth" })).toBeVisible();
    expect(screen.getByRole("option", { name: "Paper Hangar" })).toBeVisible();
    expect(screen.queryByRole("option", { name: "CurseForge" })).toBeNull();
  });

  it("appends the next page, keeps existing results, and ends after a short page", async () => {
    vi.mocked(api.get).mockImplementation(async (path) => path.includes("marketplace/search")
      ? path.includes("offset=24") ? [project(25)] : Array.from({ length: 24 }, (_, i) => project(i + 1)) : []);
    mount();
    fireEvent.click(await screen.findByRole("button", { name: /^Load more$/ }));
    await screen.findByText("Plugin 25");
    expect(screen.getByText("Plugin 1")).toBeVisible();
    expect(screen.getByText("25 plugins shown")).toBeVisible();
    expect(screen.getByText("All results loaded")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Load more$/ })).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "Search plugins" }), { target: { value: "other" } });
    fireEvent.click(screen.getByRole("button", { name: /^Search$/ }));
    await waitFor(() => expect(screen.queryByText("Plugin 25")).toBeNull());
    expect(api.get).toHaveBeenCalledWith(expect.stringContaining("q=other&offset=0"));
  });

  it("keeps loaded plugins when the next page fails and permits retry", async () => {
    let failed = false;
    vi.mocked(api.get).mockImplementation(async (path) => {
      if (!path.includes("marketplace/search")) return [];
      if (!path.includes("offset=24")) return Array.from({ length: 24 }, (_, i) => project(i + 1));
      if (!failed) { failed = true; throw new Error("Source unavailable"); }
      return [project(25)];
    });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: /^Load more$/ }));
    const retry = await screen.findByRole("button", { name: "Retry loading more" });
    expect(screen.getByText("Plugin 1")).toBeVisible();
    fireEvent.click(retry);
    await screen.findByText("Plugin 25");
  });
});
