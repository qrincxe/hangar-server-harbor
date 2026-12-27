import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { AddonIcon } from "@/components/addon-icon";
import { api } from "@/lib/api/client";
import type { InstalledAddon, Server } from "@/lib/api/types";

vi.mock("@/lib/api/client", () => ({ api: { get: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const mount = (source: "manual" | "modrinth") => render(<QueryClientProvider client={new QueryClient()}><AddonIcon addon={{ source, title: "LuckPerms", projectId: source === "manual" ? null : "Vebnzrzj" } as InstalledAddon} server={{ id: "s1" } as Server} kind="plugin" /></QueryClientProvider>);
it("loads an installed plugin's real icon by its saved project ID and handles a broken image", async () => {
  vi.mocked(api.get).mockResolvedValue({ iconUrl: "https://cdn.modrinth.com/icon.png" });
  mount("modrinth");
  const icon = await screen.findByRole("img", { name: "LuckPerms icon" });
  expect(api.get).toHaveBeenCalledWith("/servers/s1/marketplace/icon?kind=plugin&source=modrinth&projectId=Vebnzrzj");
  fireEvent.error(icon);
  expect(screen.queryByRole("img")).toBeNull();
});
it("does not guess an identity for a manually uploaded JAR", () => {
  mount("manual");
  expect(api.get).not.toHaveBeenCalled();
  expect(screen.queryByRole("img")).toBeNull();
});