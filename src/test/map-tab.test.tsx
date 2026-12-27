import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MapTab, mapAddress } from "@/components/server-tabs/map";
import { api } from "@/lib/api/client";
import type { MapStatus, Server } from "@/lib/api/types";

vi.mock("@/lib/api/client", () => ({ LIVE: true, api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() }, errorMessage: (e: Error) => e.message }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const server = (over: Partial<Server> = {}) => ({ id: "s1", name: "Survival", software: "paper", version: "1.21.4", status: "stopped", permissions: ["worlds", "plugins", "power"], ...over }) as Server;
function mount(s: Server, status: MapStatus) {
  vi.mocked(api.get).mockImplementation(async (path) => (path.endsWith("/map/status") ? status : path.includes("/addons?") ? [{ file: "BlueMap-old.jar" }, { file: "bluemap-5.jar" }, { file: "essentials.jar" }] : [
    { id: "old", compatible: false, externalUrl: null, loaders: ["paper"], publishedAt: "2026-12-20T10:00:00Z" },
    // One release, two files: the Spigot one was uploaded last, so it is listed first.
    { id: "v5-spigot", compatible: true, externalUrl: null, loaders: ["spigot"], publishedAt: "2026-12-09T12:02:00Z" },
    { id: "v5", compatible: true, externalUrl: null, loaders: ["folia", "paper", "purpur"], publishedAt: "2026-12-09T12:00:00Z" },
  ]) as never);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MapTab server={s} /></QueryClientProvider>);
  return qc;
}

describe("Map tab", () => {
  it("shows installation instead of saved maps when BlueMap is removed", async () => {
    mount(server(), { supported: true, installed: false, accepted: true, ready: true, drawn: 6, view: { map: "world", x: 0, z: 0, distance: 250 } });
    expect(await screen.findByRole("button", { name: "Install BlueMap" })).toBeVisible();
    expect(screen.queryByTitle("Live map of Survival")).toBeNull();
    expect(api.post).not.toHaveBeenCalledWith("/servers/s1/map/session");
  });

  it("removes an open map when refreshed status reports the plugin was deleted", async () => {
    vi.mocked(api.post).mockResolvedValue({ url: "/api/v1/map/abc123/" } as never);
    mount(server(), { supported: true, installed: true, accepted: true, ready: true, drawn: 1 });
    await screen.findByTitle("Live map of Survival");
    vi.mocked(api.get).mockResolvedValue({ supported: true, installed: false, accepted: false, ready: false, drawn: 0 } as never);
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(await screen.findByRole("button", { name: "Install BlueMap" })).toBeVisible();
    expect(screen.queryByTitle("Live map of Survival")).toBeNull();
  });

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
    const newTab = screen.getByRole("link", { name: "Open in new tab" });
    expect(newTab).toHaveAttribute("href", frame.getAttribute("src"));
    expect(newTab).toHaveAttribute("target", "_blank");
    expect(newTab).toHaveAttribute("rel", "noopener noreferrer");
    expect(api.post).toHaveBeenCalledWith("/servers/s1/map/session");
  });

  it("offers to reinstall BlueMap when players are online but can't be placed on the map", async () => {
    vi.mocked(api.post).mockImplementation(async (path) => (path.endsWith("/addons") ? { installed: ["bluemap-5.jar"] } : { url: "/api/v1/map/abc123/" }) as never);
    mount(server(), { supported: true, installed: true, accepted: true, ready: true, drawn: 6, playersLost: true, view: { map: "world", x: 0, z: 0, distance: 250 } });
    expect(await screen.findByText("Players can't be shown on this map")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Reinstall BlueMap" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/servers/s1/addons", expect.objectContaining({ versionId: "v5" })));
    // Only the stale copy of BlueMap is removed, never another plugin or the new file.
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith("/servers/s1/addons?kind=plugin&file=BlueMap-old.jar"));
    expect(api.delete).toHaveBeenCalledTimes(1);
  });

  it("offers the server's own BlueMap file when a Paper server runs the Spigot one", async () => {
    vi.mocked(api.post).mockImplementation(async (path) => (path.endsWith("/addons") ? { installed: ["bluemap-5.jar"] } : { url: "/api/v1/map/abc123/" }) as never);
    mount(server(), { supported: true, installed: true, accepted: true, ready: true, drawn: 6, wrongBuild: true, view: { map: "overworld", x: 0, z: 0, distance: 250 } });
    expect(await screen.findByText("This server has BlueMap's Spigot file")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Switch BlueMap file" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/servers/s1/addons", expect.objectContaining({ versionId: "v5" })));
  });

  it("gives a Spigot server the Spigot file of the same release", async () => {
    vi.mocked(api.post).mockResolvedValue({ installed: ["bluemap-5.jar"] } as never);
    mount(server({ software: "spigot" }), { supported: true, installed: false, accepted: false, ready: false, drawn: 0 });
    fireEvent.click(await screen.findByRole("button", { name: "Install BlueMap" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/servers/s1/addons", expect.objectContaining({ versionId: "v5-spigot" })));
  });

  it("shows no player warning on a healthy map", async () => {
    vi.mocked(api.post).mockResolvedValue({ url: "/api/v1/map/abc123/" } as never);
    mount(server(), { supported: true, installed: true, accepted: true, ready: true, drawn: 6, view: { map: "world", x: 0, z: 0, distance: 250 } });
    await screen.findByTitle("Live map of Survival");
    expect(screen.queryByText("Players can't be shown on this map")).toBeNull();
    expect(screen.queryByText("This server has BlueMap's Spigot file")).toBeNull();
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

  it("does not open an old map while the selected world's map is missing", async () => {
    mount(server(), { supported: true, installed: true, accepted: true, ready: false, drawn: 0, activeWorld: "newworld" });
    expect(await screen.findByText("Waiting for the map of newworld")).toBeVisible();
    expect(screen.queryByTitle("Live map of Survival")).toBeNull();
    expect(api.post).not.toHaveBeenCalledWith("/servers/s1/map/session");
  });

  it("reopens for another world even when both maps already have terrain", async () => {
    vi.mocked(api.post).mockResolvedValue({ url: "/api/v1/map/abc123/" } as never);
    const qc = mount(server(), { supported: true, installed: true, accepted: true, ready: true, drawn: 1, activeWorld: "world", view: { map: "world", x: 0, z: 0, distance: 250 } });
    expect(await screen.findByTitle("Live map of Survival")).toHaveAttribute("src", expect.stringContaining("#world:"));
    await act(async () => {
      qc.setQueryData(["map-status", "s1"], { supported: true, installed: true, accepted: true, ready: true, drawn: 1, activeWorld: "newworld", view: { map: "newworld", x: 50, z: 80, distance: 250 } });
    });
    await waitFor(() => expect(screen.getByTitle("Live map of Survival")).toHaveAttribute("src", "/api/v1/map/abc123/#newworld:50:0:80:250:0:0:0:0:perspective"));
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it("targets the new world even before its first terrain tile exists", async () => {
    vi.mocked(api.post).mockResolvedValue({ url: "/api/v1/map/abc123/" } as never);
    mount(server(), { supported: true, installed: true, accepted: true, ready: true, drawn: 0, activeWorld: "newworld", view: { map: "newworld", x: 100, z: -200, distance: 250 } });
    expect(await screen.findByTitle("Live map of Survival")).toHaveAttribute("src", "/api/v1/map/abc123/#newworld:100:0:-200:250:0:0:0:0:perspective");
  });

  it("reload checks world selection again instead of only reopening the old session", async () => {
    vi.mocked(api.post).mockResolvedValue({ url: "/api/v1/map/abc123/" } as never);
    mount(server(), { supported: true, installed: true, accepted: true, ready: true, drawn: 1, activeWorld: "world", view: { map: "world", x: 0, z: 0, distance: 250 } });
    await screen.findByTitle("Live map of Survival");
    vi.mocked(api.get).mockResolvedValue({ supported: true, installed: true, accepted: true, ready: false, drawn: 0, activeWorld: "newworld" } as never);
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(await screen.findByText("Waiting for the map of newworld")).toBeVisible();
    expect(screen.queryByTitle("Live map of Survival")).toBeNull();
  });

  it("offers a restart while a running server has no map for the selected world yet", async () => {
    vi.mocked(api.post).mockResolvedValue({} as never);
    mount(server({ status: "running" }), { supported: true, installed: true, accepted: true, ready: false, drawn: 0, activeWorld: "survival" });
    expect(await screen.findByText("Waiting for the map of survival")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Restart server" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/servers/s1/power", { action: "restart" }));
  });

  it("asks a running server to save and draw the map by itself, and on request", async () => {
    vi.mocked(api.post).mockImplementation(async (path) => (path.endsWith("/map/refresh") ? { started: true } : { url: "/api/v1/map/abc123/" }) as never);
    mount(server({ status: "running" }), { supported: true, installed: true, accepted: true, ready: true, drawn: 0, activeWorld: "survival", view: { map: "survival", x: 637, z: -421, distance: 250 } });
    expect(await screen.findByText("Drawing the map…")).toBeVisible();
    await waitFor(() => expect(vi.mocked(api.post).mock.calls.filter(([p]) => p === "/servers/s1/map/refresh")).toHaveLength(1));
    // Nothing is drawn yet, so the map opens where the player stands.
    expect(await screen.findByTitle("Live map of Survival")).toHaveAttribute("src", "/api/v1/map/abc123/#survival:637:0:-421:250:0:0:0:0:perspective");
    fireEvent.click(screen.getByRole("button", { name: "Update map" }));
    await waitFor(() => expect(vi.mocked(api.post).mock.calls.filter(([p]) => p === "/servers/s1/map/refresh")).toHaveLength(2));
  });

  it("does not ask a stopped server to draw the map", async () => {
    vi.mocked(api.post).mockResolvedValue({ url: "/api/v1/map/abc123/" } as never);
    mount(server(), { supported: true, installed: true, accepted: true, ready: true, drawn: 0, view: { map: "world", x: 0, z: 0, distance: 250 } });
    expect(await screen.findByTitle("Live map of Survival")).toBeVisible();
    expect(screen.getByRole("button", { name: "Update map" })).toBeDisabled();
    expect(api.post).not.toHaveBeenCalledWith("/servers/s1/map/refresh");
  });
});
