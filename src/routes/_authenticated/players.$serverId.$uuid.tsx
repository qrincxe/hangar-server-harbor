import { Link, createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { ErrorBlock, PageSkeleton } from "@/components/common";
import { ArrowLeft, FlaskConical, RefreshCw } from "@/components/icons";
import { useSlidingIndicator } from "@/components/motion";
import { PlayerHead } from "@/components/pixel-art";
import { ActionsSection } from "@/components/players/actions";
import { EffectsSection } from "@/components/players/effects";
import { InventoryView } from "@/components/players/inventory";
import { HistorySection, OverviewSection, StatsSection } from "@/components/players/sections";
import { usePlayerAct, usePlayerDetail } from "@/components/players/use-player";
import { Button } from "@/components/ui/button";
import { useServer } from "@/hooks/use-panel";
import { ApiError, LIVE } from "@/lib/api/client";
import type { PlayerDetail, Server } from "@/lib/api/types";
import { dimensionLabel, gamemodeLabel } from "@/lib/players";
import { cn } from "@/lib/utils";

const DESCRIPTION = "One Minecraft player's profile, inventory, Ender Chest, statistics, effects, actions and history.";

export const Route = createFileRoute("/_authenticated/players/$serverId/$uuid")({
  validateSearch: z.object({ tab: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Player — MinePanel" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Player — MinePanel" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PlayerPage,
});

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "inventory", label: "Inventory" },
  { id: "enderchest", label: "Ender Chest" },
  { id: "stats", label: "Statistics" },
  { id: "actions", label: "Actions" },
  { id: "effects", label: "Effects" },
  { id: "history", label: "History" },
] as const;

function BackLink({ serverId }: { serverId: string }) {
  return (
    <Link to="/players" search={{ server: serverId }} className="group mb-4 inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
      <ArrowLeft className="size-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" /> All players
    </Link>
  );
}

function PlayerPage() {
  const { serverId, uuid } = Route.useParams();
  const { tab } = Route.useSearch();
  const server = useServer(serverId);
  const { query, refresh } = usePlayerDetail(serverId, uuid);

  if (server.isPending || query.isPending) return <PageSkeleton label="Loading player" />;
  if (server.isError) return <div><BackLink serverId={serverId} /><ErrorBlock error={server.error} onRetry={() => void server.refetch()} /></div>;
  if (!server.data.permissions.includes("players")) {
    return <div><BackLink serverId={serverId} /><ErrorBlock error={new Error("You don't have permission to manage players on this server.")} /></div>;
  }
  if (query.isError) {
    const missing = query.error instanceof ApiError && query.error.status === 404;
    return (
      <div>
        <BackLink serverId={serverId} />
        <ErrorBlock error={missing ? new Error("This player hasn't joined this server's world, so there is nothing saved about them.") : query.error} onRetry={() => void refresh()} />
      </div>
    );
  }
  return <PlayerView server={server.data} player={query.data} tab={tab} refresh={() => void refresh()} refreshing={query.isFetching} />;
}

function PlayerView({ server, player, tab, refresh, refreshing }: { server: Server; player: PlayerDetail; tab: string | undefined; refresh: () => void; refreshing: boolean }) {
  const active = TABS.find((t) => t.id === tab)?.id ?? "overview";
  const [navRef, indicator] = useSlidingIndicator<HTMLElement>(active);
  const act = usePlayerAct(server.id, player, refresh);

  return (
    <div>
      <BackLink serverId={server.id} />
      <div className="enter mb-5 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 sm:flex sm:flex-wrap">
        <PlayerHead name={player.name} className="size-14" />
        <div className="min-w-0 sm:flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <h1 className="min-w-0 truncate font-pixel text-[28px] leading-tight font-semibold">{player.name}</h1>
            <span className={cn("inline-flex items-center gap-1.5 rounded-full border bg-surface px-2 py-0.5 text-xs font-medium whitespace-nowrap", player.online ? "text-success" : "text-muted-foreground")}>
              <span className={cn("size-1.5 rounded-full", player.online ? "ping-ring bg-success text-success" : "bg-muted-foreground/60")} />
              {player.online ? "Online" : "Offline"}
            </span>
          </div>
          <p className="mt-1 truncate text-sm text-muted-foreground">
            {server.name} · {gamemodeLabel(player.gamemode)} · {dimensionLabel(player.dimension)}
          </p>
        </div>
        <Button variant="outline" className="col-span-2 sm:col-span-1" onClick={refresh} disabled={refreshing}>
          <RefreshCw className={cn(refreshing && "animate-spin")} /> Refresh
        </Button>
      </div>
      {!LIVE ? (
        <p className="enter mb-4 flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/5 px-4 py-2.5 text-sm text-warning">
          <FlaskConical className="size-4 shrink-0" /> Sample player for the preview. Changes here stay in this preview only.
        </p>
      ) : null}

      <nav ref={navRef} className="relative mb-5 flex gap-1 overflow-x-auto border-b" aria-label="Player sections">
        {TABS.map((t) => (
          <Link
            key={t.id}
            to="/players/$serverId/$uuid"
            params={{ serverId: server.id, uuid: player.uuid }}
            search={{ tab: t.id }}
            className={cn(
              "shrink-0 rounded-t-md px-3 py-2 text-sm transition-colors duration-200",
              active === t.id ? "font-medium text-foreground" : "text-muted-foreground hover:bg-accent/40 hover:text-foreground",
            )}
            data-active={active === t.id}
            aria-current={active === t.id ? "page" : undefined}
          >
            {t.label}
          </Link>
        ))}
        <span aria-hidden="true" className="absolute bottom-0 left-0 h-0.5 rounded-full bg-primary transition-[transform,width,opacity] duration-300 ease-soft" style={indicator} />
      </nav>

      {active === "overview" ? <OverviewSection player={player} /> : null}
      {active === "inventory" ? <InventoryView player={player} kind="inventory" act={act} refresh={refresh} refreshing={refreshing} /> : null}
      {active === "enderchest" ? <InventoryView player={player} kind="ender" act={act} refresh={refresh} refreshing={refreshing} /> : null}
      {active === "stats" ? <StatsSection player={player} /> : null}
      {active === "actions" ? <ActionsSection serverId={server.id} player={player} act={act} /> : null}
      {active === "effects" ? <EffectsSection player={player} act={act} /> : null}
      {active === "history" ? <HistorySection serverId={server.id} player={player} /> : null}
    </div>
  );
}
