import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MapTab, mapAddress } from "@/components/server-tabs/map";
import { api } from "@/lib/api/client";
import type { MapStatus, Server } from "@/lib/api/types";

vi.mock("@/lib/api/client", () => ({ LIVE: true, api: { get: vi.fn(), post: vi.fn() }, errorMessage: (e: Error) => e.message }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const server = (over: Partial<Server> = {}) => ({ id: "s1", name: "Survival", software: "paper", version: "1.21.4", status: "stopped", permissions: ["worlds", "plugins", "power"], ...over }) as Server;
function mount(s: Server, status: MapStatus) {
  vi.mocked(api.get).mockImplementation(async (path) => (path.endsWith("/map/status") ? status : [
    { id: "old", compatible: false, externalUrl: null }, { id: "v5", compatible: true, externalUrl: null },
  ]) as never);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MapTab server={s} /></QueryClientProvider>);
}

describe("Map tab", () => {
  it("installs the newest compatible BlueMap release as the first step", async () => {
    vi.mocked(api.post).mockResolvedValue({ installed: ["bluemap-5.jar"] } as never);
    mount(server(), { supported: true, installed: false, accepted: false, ready: false, drawn: 0 });
    fireEvent.click(await screen.findByRole("button", { name: "Install BlueMap" }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith(expect.stringContaining("projectId=swbUV1cr&compatible=1")));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/servers/s1/addons", expect.objectContaining({ kind: "plugin", source: "modrinth", versionId: "v5" })));
    expect(screen.queryByRole("button", { name: "Allow and continue" })).toBeNull();
  });

  it("asks for consent before BlueMap may download textures, and does not offer install without permission", async () => {
    vi.mocked(api.post).mockResolvedValue({ supported: true, installed: true, accepted: true, ready: false, drawn: 0 } as never);
    mount(server({ permissions: ["worlds"] }), { supported: true, installed: true, accepted: false, ready: false, drawn: 0 });
    fireEvent.click(await screen.findByRole("button", { name: "Allow and continue" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/servers/s1/map/accept"));
    expect(screen.queryByRole("button", { name: "Install BlueMap" })).toBeNull();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Allow and continue" })).toBeNull());
    expect(screen.queryByRole("button", { name: "Start server" })).toBeNull();
  });

  it("shows the map in a frame that cannot reach the panel's login", async () => {
    vi.mocked(api.post).mockResolvedValue({ url: "/api/v1/map/abc123/" } as never);
    mount(server(), { supported: true, installed: true, accepted: true, ready: true, drawn: 6, view: { map: "world", x: 210, z: -340, distance: 250 } });
    const frame = await screen.findByTitle("Live map of Survival");
    // Opens over the drawn terrain rather than BlueMap's default 0,0 from high up.
    expect(frame).toHaveAttribute("src", "/api/v1/map/abc123/#world:210:0:-340:250:0:0:0:0:perspective");
    expect(screen.queryByText("Nothing has been drawn yet, so the map is black")).toBeNull();
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-pointer-lock");
    expect(api.post).toHaveBeenCalledWith("/servers/s1/map/session");
  });

  it("says why the map is black while no terrain has been drawn", async () => {
    vi.mocked(api.post).mockResolvedValue({ url: "/api/v1/map/abc123/" } as never);
    mount(server(), { supported: true, installed: true, accepted: true, ready: true, drawn: 0 });
    expect(await screen.findByText("Nothing has been drawn yet, so the map is black")).toBeVisible();
    expect(await screen.findByTitle("Live map of Survival")).toHaveAttribute("src", "/api/v1/map/abc123/");
    expect(mapAddress("/m/", undefined)).toBe("/m/");
  });

  it("explains that vanilla servers cannot draw a map", async () => {
    mount(server({ software: "vanilla" }), { supported: false, installed: false, accepted: false, ready: false, drawn: 0 });
    expect(await screen.findByText("The map needs a plugin or mod server")).toBeVisible();
  });
});
