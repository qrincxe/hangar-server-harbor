import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { EmptyState, ErrorBlock, LoadingBlock, Section } from "@/components/common";
import { Check, Download, ExternalLink, Loader2, MapIcon, Maximize, Play, RefreshCw, ShieldCheck } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { LIVE, api, errorMessage } from "@/lib/api/client";
import type { InstalledAddon, MapRefresh, MapStatus, MarketVersion, Server } from "@/lib/api/types";
import { preferOwnBuild } from "@/lib/api/types";
import { SOFTWARE_INFO } from "@/lib/format";
import { cn } from "@/lib/utils";

/** BlueMap's project on Modrinth, the same source the Plugins and Mods tabs install from. */
const BLUEMAP_PROJECT = "swbUV1cr";

export function MapTab({ server }: { server: Server }) {
  const qc = useQueryClient();
  const base = `/servers/${server.id}`;
  const status = useQuery({
    queryKey: ["map-status", server.id],
    queryFn: () => api.get<MapStatus>(`${base}/map/status`),
    // While BlueMap is drawing its first map, keep checking until it is there.
    // The same goes for a map that exists but has no terrain on it yet.
    // An open map is checked now and then, so a problem with player markers shows up by itself.
    refetchInterval: (q) => (q.state.data?.installed && q.state.data.accepted ? (q.state.data.ready && q.state.data.drawn > 0 ? 30000 : 10000) : false),
  });

  const kind = SOFTWARE_INFO[server.software]?.kind === "mods" ? "mod" : "plugin";
  const canInstall = server.permissions.includes(kind === "mod" ? "mods" : "plugins");
  const running = server.status === "running" || server.status === "starting";
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["map-status", server.id] });
    void qc.invalidateQueries({ queryKey: ["addons", server.id] });
    void qc.invalidateQueries({ queryKey: ["files", server.id] });
  };

  const install = useMutation({
    mutationFn: async () => {
      const versions = await api.get<MarketVersion[]>(`${base}/marketplace/versions?kind=${kind}&source=modrinth&projectId=${BLUEMAP_PROJECT}&compatible=1`);
      // BlueMap ships one file per server software. Paper also runs the Spigot one, but with it
      // the map of the main world never shows players, so the server's own file always wins.
      const version = preferOwnBuild(versions, server.software).find((v) => v.compatible && !v.externalUrl);
      if (!version) throw new Error(`BlueMap has no release for ${SOFTWARE_INFO[server.software]?.label ?? server.software} ${server.version} yet.`);
      const res = await api.post<{ installed: string[] }>(`${base}/addons`, { kind, source: "modrinth", projectId: BLUEMAP_PROJECT, versionId: version.id, title: "BlueMap", force: false });
      // A BlueMap file that was uploaded by hand is not replaced by the install, and two copies stop the server from loading either.
      const files = await api.get<InstalledAddon[]>(`${base}/addons?kind=${kind}`);
      for (const old of files)
        if (/bluemap/i.test(old.file) && !res.installed.includes(old.file)) await api.delete(`${base}/addons?kind=${kind}&file=${encodeURIComponent(old.file)}`);
      return res;
    },
    onSuccess: (res) => {
      toast.success(status.data?.ready ? `Installed ${res.installed.join(", ")}. Restart the server to load it.` : `Installed ${res.installed.join(", ")}`);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const accept = useMutation({
    mutationFn: () => api.post<MapStatus>(`${base}/map/accept`),
    onSuccess: (next) => {
      qc.setQueryData(["map-status", server.id], next);
      toast.success("Texture download allowed");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const power = useMutation({
    mutationFn: () => api.post(`${base}/power`, { action: running ? "restart" : "start" }),
    onSuccess: () => {
      toast.success(running ? "Restarting the server" : "Starting the server");
      void qc.invalidateQueries({ queryKey: ["servers"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (status.isPending) return <Section title="Live map"><LoadingBlock /></Section>;
  if (status.isError) return <Section title="Live map"><ErrorBlock error={status.error} onRetry={() => void status.refetch()} /></Section>;
  const st = status.data;

  if (!st.supported)
    return (
      <Section title="Live map">
        <EmptyState
          icon={MapIcon}
          title="The map needs a plugin or mod server"
          description="The map is drawn by BlueMap, which runs on Paper, Purpur, Spigot, Fabric, Forge and NeoForge. Vanilla servers can't load it."
        />
      </Section>
    );

  if (st.installed && st.ready)
    return (
      <MapViewer
        server={server}
        status={st}
        notice={
          st.playersLost ? (
            <div role="alert" className="mb-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm">
              <p className="font-medium">Players can't be shown on this map</p>
              <p className="mt-1 text-xs text-muted-foreground">
                BlueMap sees who is online but can't tell which world they are in, so it lists them without drawing them. That happens when the installed BlueMap wasn't made for{" "}
                {SOFTWARE_INFO[server.software]?.label ?? server.software} {server.version}.{" "}
                {canInstall ? "Reinstall the matching release, then restart the server." : `Ask someone who may manage ${kind === "mod" ? "mods" : "plugins"} to reinstall BlueMap for this version.`}
              </p>
              {canInstall ? (
                <Button className="mt-2.5" size="sm" disabled={install.isPending} onClick={() => install.mutate()}>
                  {install.isPending ? <Loader2 className="animate-spin" /> : <Download />} Reinstall BlueMap
                </Button>
              ) : null}
            </div>
          ) : st.wrongBuild ? (
            <div role="alert" className="mb-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm">
              <p className="font-medium">This server has BlueMap's Spigot file</p>
              <p className="mt-1 text-xs text-muted-foreground">
                It runs on {SOFTWARE_INFO[server.software]?.label ?? server.software}, but BlueMap makes a separate file for it and warns against using the Spigot one.{" "}
                {canInstall ? "Switch to the right file, then restart the server. Your drawn maps are kept." : `Ask someone who may manage plugins to install BlueMap's ${SOFTWARE_INFO[server.software]?.label ?? server.software} file.`}
              </p>
              {canInstall ? (
                <Button className="mt-2.5" size="sm" disabled={install.isPending} onClick={() => install.mutate()}>
                  {install.isPending ? <Loader2 className="animate-spin" /> : <Download />} Switch BlueMap file
                </Button>
              ) : null}
            </div>
          ) : null
        }
      />
    );

  if (st.installed && st.accepted && LIVE) return (
    <Section title="Live map">
      <EmptyState icon={MapIcon} title={st.activeWorld ? `Waiting for the map of ${st.activeWorld}` : "Waiting for the active world's map"}
        description={running
          ? "BlueMap only picks up a new world while the server starts. Restart the server and the panel adds this world to BlueMap; the map appears a minute or two later. Maps of your other worlds stay saved."
          : "Start the server and the panel adds this world to BlueMap; the map appears a minute or two later. Maps of your other worlds stay saved."} />
      <div className="mt-4 flex flex-wrap gap-2">
        {server.permissions.includes("power") ? (
          <Button variant={running ? "power-restart" : "power-start"} size="sm" disabled={power.isPending || server.status === "starting" || server.status === "installing"} onClick={() => power.mutate()}>
            {power.isPending ? <Loader2 className="animate-spin" /> : running ? <RefreshCw /> : <Play />} {running ? "Restart server" : "Start server"}
          </Button>
        ) : null}
        <Button variant="outline" size="sm" disabled={status.isFetching} onClick={() => void status.refetch()}><RefreshCw /> Reload</Button>
      </div>
    </Section>
  );

  return (
    <Section
      title="Live map"
      description="A 3D map of your world that you can explore in the browser, drawn by the free BlueMap add-on running inside your Minecraft server."
    >
      <ol className="space-y-3">
        <Step
          number={1}
          title="Install BlueMap"
          done={st.installed}
          current={!st.installed}
          body={
            canInstall
              ? `Adds the newest BlueMap release for ${SOFTWARE_INFO[server.software]?.label ?? server.software} ${server.version} from Modrinth to this server's ${kind === "mod" ? "mods" : "plugins"}.`
              : `Ask someone who may manage ${kind === "mod" ? "mods" : "plugins"} on this server to install BlueMap.`
          }
          action={
            canInstall ? (
              <Button size="sm" disabled={install.isPending} onClick={() => install.mutate()}>
                {install.isPending ? <Loader2 className="animate-spin" /> : <Download />} Install BlueMap
              </Button>
            ) : null
          }
        />
        <Step
          number={2}
          title="Allow the texture download"
          done={st.accepted}
          current={st.installed && !st.accepted}
          body="To draw blocks, BlueMap downloads Minecraft's own textures from Mojang once and keeps them on your server. Allowing this confirms that you accept Mojang's Minecraft EULA."
          action={
            <Button size="sm" disabled={accept.isPending} onClick={() => accept.mutate()}>
              {accept.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Allow and continue
            </Button>
          }
        />
        <Step
          number={3}
          title={running ? "Restart the server" : "Start the server"}
          done={false}
          current={st.installed && st.accepted}
          body="BlueMap starts drawing as soon as the server loads it. A new world shows up once someone has joined it; a large one can take much longer. This page opens the map by itself once it is there."
          action={
            server.permissions.includes("power") ? (
              <Button variant={running ? "power-restart" : "power-start"} size="sm" disabled={power.isPending || server.status === "starting" || server.status === "installing"} onClick={() => power.mutate()}>
                {power.isPending ? <Loader2 className="animate-spin" /> : running ? <RefreshCw /> : <Play />} {running ? "Restart server" : "Start server"}
              </Button>
            ) : null
          }
        />
      </ol>
      {!LIVE ? (
        <p className="mt-4 rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
          Demo preview: no Minecraft server runs here, so no map is drawn. On your installed panel the map appears on this page.
        </p>
      ) : null}
    </Section>
  );
}

function Step({ number, title, body, done, current, action }: { number: number; title: string; body: string; done: boolean; current: boolean; action: ReactNode }) {
  return (
    <li
      aria-current={current ? "step" : undefined}
      className={cn("grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-lg border bg-surface p-4 transition-opacity", !done && !current && "opacity-55")}
    >
      <span className={cn("grid size-7 shrink-0 place-items-center rounded-full border text-xs font-medium", done ? "border-primary bg-primary text-primary-foreground" : current ? "border-primary text-primary" : "text-muted-foreground")}>
        {done ? <Check className="size-4" aria-label="Done" /> : number}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-1 text-xs text-muted-foreground">{body}</p>
        {current && action ? <div className="mt-3">{action}</div> : null}
      </div>
    </li>
  );
}

/**
 * BlueMap opens at 0,0 from high up, which on a young world is usually empty black space.
 * Its page address can carry a camera position, so the viewer starts over drawn terrain instead.
 */
export function mapAddress(url: string, view: MapStatus["view"]): string {
  if (!view) return url;
  return `${url}#${encodeURIComponent(view.map)}:${view.x}:0:${view.z}:${view.distance}:0:0:0:0:perspective`;
}

function MapViewer({ server, status, notice }: { server: Server; status: MapStatus; notice?: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();
  const hasTerrain = status.drawn > 0;
  const view = status.view;
  // The map opens through a short-lived private link, so each visit asks for a fresh one.
  const session = useQuery({
    // Keyed on whether terrain exists, so the map reopens over it once the first pieces are drawn.
    queryKey: ["map-session", server.id, status.activeWorld, view?.map, hasTerrain],
    queryFn: async () => ({ url: mapAddress((await api.post<{ url: string }>(`/servers/${server.id}/map/session`)).url, view) }),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  // BlueMap draws from the world's saved files, and a running server saves only every few minutes.
  // Asking for a save and a redraw makes new terrain show up in seconds instead.
  const running = server.status === "running";
  const catchUp = useMutation({
    mutationFn: (_manual: boolean) => api.post<MapRefresh>(`/servers/${server.id}/map/refresh`),
    onSuccess: (res, manual) => {
      if (manual) toast.success(res.started ? "Saving the world and drawing the map" : "The map was updated a moment ago");
      for (const wait of [6000, 20000]) window.setTimeout(() => void qc.invalidateQueries({ queryKey: ["map-status", server.id] }), wait);
    },
    onError: (e, manual) => {
      if (manual) toast.error(errorMessage(e));
    },
  });
  const update = catchUp.mutate;
  const updateQuietly = catchUp.mutateAsync;
  useEffect(() => {
    if (!running) return;
    let timer = 0;
    let stopped = false;
    // A server that is still starting can't take the request yet, so that is tried again soon.
    const tick = () =>
      void updateQuietly(false).then(() => 180000, () => 30000).then((wait) => {
        if (!stopped) timer = window.setTimeout(tick, wait);
      });
    tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [running, server.id, status.activeWorld, updateQuietly]);

  // The map opens the moment its first pieces exist, while BlueMap is still drawing the rest.
  // Open it once more shortly after, so the whole area shows without anyone pressing Reload.
  const reopen = session.refetch;
  const sawEmpty = useRef(!hasTerrain);
  useEffect(() => {
    if (!hasTerrain) {
      sawEmpty.current = true;
      return;
    }
    if (!sawEmpty.current) return;
    sawEmpty.current = false;
    const timer = window.setTimeout(() => void reopen(), 20000);
    return () => window.clearTimeout(timer);
  }, [hasTerrain, reopen]);

  return (
    <Section
      title="Live map"
      description="Drag to move, scroll to zoom, right-drag to rotate. BlueMap keeps the map up to date while the server runs. Black areas are parts of the world nobody has visited yet."
      actions={
        <>
          <Button
            variant="outline"
            size="sm"
            disabled={!running || catchUp.isPending}
            tip={running ? "Save the world and draw what changed" : "Start the server to update the map"}
            onClick={() => update(true)}
          >
            {catchUp.isPending ? <Loader2 className="animate-spin" /> : <MapIcon />} Update map
          </Button>
          <Button variant="outline" size="sm" disabled={session.isFetching} onClick={() => {
            void qc.invalidateQueries({ queryKey: ["map-status", server.id] });
            void session.refetch();
          }}>
            {session.isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />} Reload
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!session.data}
            onClick={() => {
              frame.current?.requestFullscreen().catch(() => toast.error("Your browser didn't allow full screen"));
            }}
          >
            <Maximize /> Full screen
          </Button>
          {session.data ? (
            <Button variant="outline" size="sm" asChild>
              <a href={session.data.url} target="_blank" rel="noopener noreferrer">
                <ExternalLink /> Open in new tab
              </a>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled><ExternalLink /> Open in new tab</Button>
          )}
        </>
      }
    >
      {notice}
      {!hasTerrain ? (
        <div role="status" className="mb-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm">
          <p className="font-medium">{running ? "Drawing the map…" : "Nothing has been drawn yet, so the map is black"}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {running
              ? "The panel asked the server to save the world and BlueMap to draw it. The area around players appears within a few seconds, and this page moves the map there by itself. A world nobody has joined yet has nothing to draw."
              : "BlueMap draws only while the server runs. Start the server and join it: the area around you appears here within a few seconds."}
          </p>
        </div>
      ) : null}
      {session.isPending ? (
        <LoadingBlock label="Opening the map…" />
      ) : session.isError ? (
        <ErrorBlock error={session.error} onRetry={() => void session.refetch()} />
      ) : (
        <div ref={frame} className="overflow-hidden rounded-lg border bg-black [&:fullscreen>iframe]:h-screen">
          {/* The map's files live in the server folder, so the page is kept away from the panel's login: no same-origin access. */}
          <iframe
            key={session.dataUpdatedAt}
            src={session.data.url}
            title={`Live map of ${server.name}`}
            sandbox="allow-scripts allow-pointer-lock"
            referrerPolicy="no-referrer"
            className="block h-[70dvh] min-h-[420px] w-full border-0"
          />
        </div>
      )}
    </Section>
  );
}
