import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

import { EmptyState, ErrorBlock, PageHeader, StatCard, StatGridSkeleton, StatusBadge } from "@/components/common";
import { ChevronRight, Clock, FlaskConical, Gamepad2, Heart, RefreshCw, Search, Server as ServerIcon, Users, UsersGroup } from "@/components/icons";
import { PlayerHead } from "@/components/pixel-art";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useServers } from "@/hooks/use-panel";
import { LIVE, api } from "@/lib/api/client";
import type { Roster, RosterPlayer, Server } from "@/lib/api/types";
import { timeAgo } from "@/lib/format";
import { dimensionLabel, formatPlaytime, gamemodeLabel } from "@/lib/players";
import { cn } from "@/lib/utils";

const DESCRIPTION = "See everyone who plays on your Minecraft servers and manage their profile, inventory, effects and in-game actions.";

export const Route = createFileRoute("/_authenticated/players/")({
  validateSearch: z.object({ server: z.string().optional(), q: z.string().optional(), show: z.string().optional(), sort: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Player Management — MinePanel" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Player Management — MinePanel" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PlayersPage,
});

const SHOW = [
  { id: "all", label: "All" },
  { id: "online", label: "Online" },
  { id: "offline", label: "Offline" },
] as const;
const SORT = [
  { id: "name", label: "Username" },
  { id: "playtime", label: "Playtime" },
  { id: "recent", label: "Most recently joined" },
] as const;

function PlayersPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const servers = useServers();

  if (servers.isPending) return <ListSkeleton />;
  if (servers.isError) return <ErrorBlock error={servers.error} onRetry={() => void servers.refetch()} />;
  const allowed = servers.data.filter((s) => s.permissions.includes("players"));
  const server = allowed.find((s) => s.id === search.server) ?? allowed.find((s) => s.status === "running") ?? allowed[0];
  if (!server) {
    return (
      <div>
        <PageHeader title="Player Management" description={DESCRIPTION} />
        <EmptyState icon={UsersGroup} title="No servers to manage players on" description="Create a server first, or ask an administrator for the Players permission on one." />
      </div>
    );
  }
  return (
    <div>
      <PageHeader
        title="Player Management"
        description="Pick a player to open their control center."
        actions={
          <Select value={server.id} onValueChange={(id) => void navigate({ to: ".", search: (prev) => ({ ...prev, server: id }) })}>
            <SelectTrigger aria-label="Server" className="w-56 max-w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{allowed.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select>
        }
      />
      <PlayerList key={server.id} server={server} />
    </div>
  );
}

function ListSkeleton() {
  return (
    <div role="status" aria-label="Loading players" className="enter-fade">
      <div className="mb-6"><div className="shimmer h-7 w-56" /><div className="shimmer mt-2.5 h-4 w-72 max-w-full" /></div>
      <StatGridSkeleton count={3} className="lg:grid-cols-3" />
      <CardsSkeleton />
    </div>
  );
}

function CardsSkeleton() {
  return (
    <div aria-hidden="true" className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="panel p-4">
          <div className="flex items-center gap-3"><div className="shimmer size-11" /><div className="flex-1 space-y-2"><div className="shimmer h-4 w-32" /><div className="shimmer h-3 w-48 max-w-full" /></div></div>
          <div className="shimmer mt-4 h-2 w-full" />
          <div className="mt-4 grid grid-cols-2 gap-3"><div className="shimmer h-8" /><div className="shimmer h-8" /></div>
        </div>
      ))}
    </div>
  );
}

function PlayerList({ server }: { server: Server }) {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const roster = useQuery({ queryKey: ["roster", server.id], queryFn: () => api.get<Roster>(`/servers/${server.id}/roster`), refetchInterval: 10000 });
  const q = (search.q ?? "").trim().toLowerCase();
  const show = SHOW.find((s) => s.id === search.show)?.id ?? "all";
  const sort = SORT.find((s) => s.id === search.sort)?.id ?? "name";
  const set = (patch: { q?: string; show?: string; sort?: string }) => void navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true });

  const all = roster.data?.players ?? [];
  const online = all.filter((p) => p.online).length;
  const shown = all
    .filter((p) => (show === "all" ? true : show === "online" ? p.online : !p.online))
    .filter((p) => !q || p.name.toLowerCase().includes(q) || p.uuid.includes(q) || p.uuid.replaceAll("-", "").includes(q.replaceAll("-", "")))
    .sort((a, b) => {
      if (sort === "playtime") return (b.playtime ?? -1) - (a.playtime ?? -1) || a.name.localeCompare(b.name);
      if (sort === "recent") return Number(b.online) - Number(a.online) || (b.lastSeen ?? "").localeCompare(a.lastSeen ?? "") || a.name.localeCompare(b.name);
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });

  return (
    <div>
      {!LIVE ? (
        <p className="enter mb-4 flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/5 px-4 py-2.5 text-sm text-warning">
          <FlaskConical className="size-4 shrink-0" /> Sample players for the preview. On your own panel this page shows the real players of your server.
        </p>
      ) : null}
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard icon={Users} label="Online now" value={roster.data ? <>{online}<span className="text-base font-normal text-muted-foreground"> / {roster.data.max || server.maxPlayers}</span></> : "—"} />
        <StatCard icon={UsersGroup} label="Players known" value={roster.data ? all.length : "—"} hint="Everyone who has joined this world" />
        <div className="panel lift col-span-2 p-4 lg:col-span-1">
          <div className="flex items-center justify-between gap-2 text-muted-foreground">
            <span className="text-xs font-medium">Server</span>
            <span className="flex size-8 items-center justify-center rounded-md bg-primary/12 text-primary"><ServerIcon className="size-4" /></span>
          </div>
          <div className="mt-1.5 flex min-w-0 items-center gap-2.5">
            <Link to="/servers/$serverId" params={{ serverId: server.id }} search={{ tab: "players" }} className="min-w-0 truncate text-lg font-semibold hover:underline">{server.name}</Link>
            <StatusBadge status={server.status} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{server.status === "running" ? "Online players can be changed live." : "Stopped: you can view saved players, not change them."}</p>
        </div>
      </div>

      <div className="enter mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto] sm:items-center">
        <div className="relative min-w-0">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search players" placeholder="Search by username or UUID" className="pl-9" value={search.q ?? ""} onChange={(e) => set({ q: e.target.value })} />
        </div>
        <div className="flex rounded-xl border bg-surface p-0.5" role="group" aria-label="Show players">
          {SHOW.map((s) => (
            <button
              key={s.id} type="button" aria-pressed={show === s.id} onClick={() => set({ show: s.id })}
              className={cn("flex-1 cursor-pointer rounded-[10px] px-3 py-1.5 text-sm transition-colors duration-200", show === s.id ? "bg-primary/14 font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {s.label}
            </button>
          ))}
        </div>
        <Select value={sort} onValueChange={(v) => set({ sort: v })}>
          <SelectTrigger aria-label="Sort players" className="sm:w-52"><SelectValue /></SelectTrigger>
          <SelectContent>{SORT.map((s) => <SelectItem key={s.id} value={s.id}>Sort: {s.label}</SelectItem>)}</SelectContent>
        </Select>
        <Button variant="outline" onClick={() => void roster.refetch()} disabled={roster.isFetching}>
          <RefreshCw className={cn(roster.isFetching && "animate-spin")} /> Refresh
        </Button>
      </div>

      {roster.isPending ? (
        <CardsSkeleton />
      ) : roster.isError ? (
        <div className="mt-4"><ErrorBlock error={roster.error} onRetry={() => void roster.refetch()} /></div>
      ) : all.length === 0 ? (
        <div className="mt-4"><EmptyState icon={UsersGroup} title="Nobody has joined yet" description="Players appear here the first time they join this server's world." /></div>
      ) : shown.length === 0 ? (
        <div className="mt-4">
          <EmptyState icon={Search} title="No players match" description="Try another name, or change the filter." action={<Button variant="outline" onClick={() => set({ q: "", show: "all" })}>Clear search</Button>} />
        </div>
      ) : (
        <>
          <p className="mt-4 mb-2 text-xs text-muted-foreground" role="status">{shown.length} of {all.length} players</p>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((p) => <li key={p.uuid}><PlayerCard serverId={server.id} player={p} /></li>)}
          </ul>
        </>
      )}
    </div>
  );
}

function PlayerCard({ serverId, player: p }: { serverId: string; player: RosterPlayer }) {
  const max = p.maxHealth ?? 20;
  return (
    <Link
      to="/players/$serverId/$uuid" params={{ serverId, uuid: p.uuid }} search={{}}
      className="panel lift group block p-4 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden"
      aria-label={`Open ${p.name}`}
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
        <PlayerHead name={p.name} className="size-11" />
        <div className="min-w-0">
          <p className="truncate font-medium">{p.name}</p>
          <p className="truncate font-mono text-[11px] text-muted-foreground">{p.uuid}</p>
        </div>
        <span className={cn("inline-flex items-center gap-1.5 rounded-full border bg-surface px-2 py-0.5 text-xs font-medium whitespace-nowrap", p.online ? "text-success" : "text-muted-foreground")}>
          <span className={cn("size-1.5 rounded-full", p.online ? "ping-ring bg-success text-success" : "bg-muted-foreground/60")} />
          {p.online ? "Online" : "Offline"}
        </span>
      </div>
      <div className="mt-3.5">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><Heart className="size-3.5" /> Health</span>
          <span className="tabular">{p.health === null ? "Not saved yet" : `${Math.round(p.health * 2) / 2} / ${max}`}</span>
        </div>
        <div className="xp-bar mt-1.5 h-2 overflow-hidden"><div className="xp-fill h-full bg-destructive" style={{ width: `${p.health === null ? 0 : Math.min(100, (p.health / max) * 100)}%` }} /></div>
      </div>
      <dl className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
        <div className="min-w-0"><dt className="flex items-center gap-1.5 text-muted-foreground"><Gamepad2 className="size-3.5" /> Game mode</dt><dd className="mt-0.5 truncate text-sm">{gamemodeLabel(p.gamemode)}</dd></div>
        <div className="min-w-0"><dt className="text-muted-foreground">World</dt><dd className="mt-0.5 truncate text-sm">{dimensionLabel(p.dimension)}</dd></div>
        <div className="min-w-0"><dt className="flex items-center gap-1.5 text-muted-foreground"><Clock className="size-3.5" /> Playtime</dt><dd className="mt-0.5 truncate text-sm">{formatPlaytime(p.playtime)}</dd></div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">{p.online ? "Ping" : "Last seen"}</dt>
          <dd className="mt-0.5 truncate text-sm">
            {p.online ? (p.ping !== null ? `${p.ping} ms` : <Tip label="Minecraft doesn't report ping to the panel."><span className="text-muted-foreground">Not available</span></Tip>) : p.lastSeen ? timeAgo(p.lastSeen) : "—"}
          </dd>
        </div>
      </dl>
      <p className="mt-3.5 flex items-center justify-end gap-1 text-xs text-muted-foreground transition-colors group-hover:text-primary">
        Open control center <ChevronRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
      </p>
    </Link>
  );
}
