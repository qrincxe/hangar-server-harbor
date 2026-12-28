import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import { EmptyState, ErrorBlock, Section, StatCard } from "@/components/common";
import type { SolarIcon } from "@/components/icons";
import {
  Backpack, BarChart, Clock, Copy, Drumstick, Gamepad2, Heart, History, LogOut, MapPin, Route, ShieldCheck,
  Skull, Star, Target, UserCheck, Wand, Wrench, Zap,
} from "@/components/icons";
import { AnimatedNumber } from "@/components/motion";
import { ItemIcon } from "@/components/players/item-icon";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";
import type { PlayerDetail, PlayerEvent, PlayerEventKind } from "@/lib/api/types";
import { writeClipboard } from "@/lib/clipboard";
import { formatDateTime, timeAgo } from "@/lib/format";
import { HISTORY_TEXT, dimensionLabel, formatBlocks, formatCount, formatPlaytime, gamemodeLabel, itemLabel, titleCase } from "@/lib/players";
import { cn } from "@/lib/utils";

function Vital({ icon: Icon, label, value, max, tone, text }: { icon: SolarIcon; label: string; value: number | null; max: number; tone: string; text: string }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="flex items-center gap-2 text-muted-foreground"><Icon className="size-4" /> {label}</span>
        <span className="tabular font-medium">{text}</span>
      </div>
      <div className="xp-bar mt-2 h-2.5 w-full overflow-hidden" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value ?? 0}>
        <div className={cn("grow-x xp-fill h-full transition-[width] duration-700 ease-soft", tone)} style={{ width: `${value === null ? 0 : Math.min(100, Math.max(0, (value / max) * 100))}%` }} />
      </div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 border-b py-3 last:border-0 sm:[&:nth-last-child(2)]:border-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 min-w-0 text-sm font-medium">{children}</dd>
    </div>
  );
}

const half = (n: number) => (Math.round(n * 2) / 2).toString();

export function OverviewSection({ player }: { player: PlayerDetail }) {
  const never = player.health === null;
  const pos = player.pos;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Section title="Vitals" description={player.online ? "As of the server's last save" : "As saved when they last left"}>
        {never ? (
          <p className="text-sm text-muted-foreground">{player.name} joined for the first time moments ago; the server hasn't saved them yet. Press Refresh.</p>
        ) : (
          <div className="space-y-5">
            <Vital icon={Heart} label="Health" value={player.health} max={player.maxHealth ?? 20} tone="bg-destructive" text={`${half(player.health ?? 0)} / ${half(player.maxHealth ?? 20)}`} />
            <Vital icon={Drumstick} label="Hunger" value={player.hunger} max={20} tone="bg-warning" text={`${player.hunger ?? 0} / 20`} />
            <Vital icon={Star} label="Experience" value={(player.xpProgress ?? 0) * 100} max={100} tone="bg-primary" text={`Level ${player.xpLevel ?? 0}`} />
            <div className="flex flex-wrap gap-2 pt-1">
              {player.frozen ? <span className="rounded-full border border-info/30 bg-info/10 px-2.5 py-0.5 text-xs font-medium text-info">Frozen</span> : null}
              {player.god ? <span className="rounded-full border border-warning/30 bg-warning/10 px-2.5 py-0.5 text-xs font-medium text-warning">God mode</span> : null}
              {player.fly ? <span className="rounded-full border bg-surface px-2.5 py-0.5 text-xs font-medium">Can fly</span> : null}
              {!player.frozen && !player.god && !player.fly ? <span className="text-xs text-muted-foreground">No special abilities switched on.</span> : null}
            </div>
          </div>
        )}
      </Section>
      <Section title="Details">
        <dl className="grid gap-x-8 sm:grid-cols-2">
          <Fact label="Status">{player.online ? <span className="text-success">Online now</span> : "Offline"}</Fact>
          <Fact label="Game mode">{gamemodeLabel(player.gamemode)}</Fact>
          <Fact label="Current world">{dimensionLabel(player.dimension)}</Fact>
          <Fact label="Coordinates">
            {pos ? <span className="tabular font-mono text-[13px]">X {Math.floor(pos[0] ?? 0)} · Y {Math.floor(pos[1] ?? 0)} · Z {Math.floor(pos[2] ?? 0)}</span> : "—"}
          </Fact>
          <Fact label="Ping">
            <Tip label="Minecraft doesn't report a player's ping to the panel."><span tabIndex={0} className="text-muted-foreground">Not available</span></Tip>
          </Fact>
          <Fact label="Playtime">{formatPlaytime(player.playtime)}</Fact>
          <Fact label="First joined">{player.firstJoined ? formatDateTime(player.firstJoined) : <span className="text-muted-foreground">Not recorded by this server</span>}</Fact>
          <Fact label="Last seen">{player.online ? "Online now" : player.lastSeen ? `${formatDateTime(player.lastSeen)} (${timeAgo(player.lastSeen)})` : "—"}</Fact>
          <Fact label="UUID">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-mono text-[13px]">{player.uuid}</span>
              <Button variant="ghost" size="icon-xs" aria-label="Copy UUID" onClick={() => void writeClipboard(player.uuid).then(() => toast.success("UUID copied"), () => toast.error("Couldn't copy the UUID"))}>
                <Copy />
              </Button>
            </span>
          </Fact>
        </dl>
      </Section>
    </div>
  );
}

const TRAVEL: Record<string, string> = {
  walk: "Walking", sprint: "Sprinting", crouch: "Sneaking", swim: "Swimming", walk_on_water: "Wading", walk_under_water: "Walking underwater",
  fall: "Falling", climb: "Climbing", fly: "Flying", aviate: "Elytra", boat: "Boat", horse: "Horse", minecart: "Minecart", pig: "Pig", strider: "Strider",
};

function Bars({ rows }: { rows: { key: string; label: string; value: number; text: string; icon?: ReactNode }[] }) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-sm">
          <span className="flex min-w-0 items-center gap-2">{r.icon}<span className="truncate">{r.label}</span></span>
          <span className="tabular text-muted-foreground">{r.text}</span>
          <div className="xp-bar col-span-2 h-2 overflow-hidden"><div className="grow-x xp-fill h-full bg-primary" style={{ width: `${(r.value / top) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

export function StatsSection({ player }: { player: PlayerDetail }) {
  const s = player.stats;
  if (!s) {
    return <EmptyState icon={BarChart} title="No statistics yet" description="Minecraft writes a player's statistics when the world saves or they leave. Check back after they have played for a while." />;
  }
  const count = (n: number) => <AnimatedNumber value={n} format={formatCount} />;
  return (
    <div className="space-y-4">
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4">
        <StatCard icon={Clock} label="Total playtime" value={formatPlaytime(s.playtime)} />
        <StatCard icon={Target} label="Player kills" value={count(s.playerKills)} />
        <StatCard icon={Skull} label="Deaths" value={count(s.deaths)} />
        <StatCard icon={Zap} label="Mob kills" value={count(s.mobKills)} />
        <StatCard icon={Wrench} label="Blocks mined" value={count(s.mined)} />
        <StatCard icon={Backpack} label="Blocks placed and items used" value={count(s.used)} hint="Minecraft counts placing a block as using its item, so both are in this number." />
        <StatCard icon={Route} label="Distance traveled" value={formatBlocks(s.distance)} />
        <StatCard icon={Star} label="Current XP" value={<>Level {player.xpLevel ?? 0}</>} hint={`${formatCount(player.xpTotal ?? 0)} XP earned in total`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="How they get around" description="Distance by way of travel">
          {s.distanceBy.length === 0 ? <p className="text-sm text-muted-foreground">No travel recorded yet.</p> : (
            <Bars rows={s.distanceBy.map((d) => ({ key: d.id, label: TRAVEL[d.id] ?? titleCase(d.id), value: d.count, text: formatBlocks(d.count) }))} />
          )}
        </Section>
        <Section title="Most mined blocks">
          {s.topMined.length === 0 ? <p className="text-sm text-muted-foreground">Nothing mined yet.</p> : (
            <Bars rows={s.topMined.map((d) => ({ key: d.id, label: itemLabel(d.id), value: d.count, text: formatCount(d.count), icon: <ItemIcon id={d.id} className="size-5" /> }))} />
          )}
        </Section>
      </div>
    </div>
  );
}

const KINDS: Record<PlayerEventKind, { icon: SolarIcon; tone: string; label: string }> = {
  join: { icon: UserCheck, tone: "text-success", label: "Joined" },
  leave: { icon: LogOut, tone: "text-muted-foreground", label: "Left" },
  death: { icon: Skull, tone: "text-destructive", label: "Death" },
  gamemode: { icon: Gamepad2, tone: "text-info", label: "Game mode" },
  teleport: { icon: MapPin, tone: "text-info", label: "Teleport" },
  moderation: { icon: ShieldCheck, tone: "text-warning", label: "Moderation" },
  inventory: { icon: Backpack, tone: "text-primary", label: "Inventory" },
  admin: { icon: Wand, tone: "text-primary", label: "Admin action" },
};

export function HistorySection({ serverId, player }: { serverId: string; player: PlayerDetail }) {
  const history = useQuery({
    queryKey: ["player-history", serverId, player.uuid],
    queryFn: () => api.get<PlayerEvent[]>(`/servers/${serverId}/roster/history?uuid=${encodeURIComponent(player.uuid)}`),
    refetchInterval: 30000,
  });
  return (
    <Section title="History" description="Newest first. From the server's recent logs and this panel's record of who did what.">
      {history.isPending ? (
        <div aria-hidden="true" className="space-y-4">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex gap-3"><div className="shimmer size-8 shrink-0" /><div className="flex-1 space-y-2"><div className="shimmer h-3.5 w-48 max-w-full" /><div className="shimmer h-3 w-32" /></div></div>
          ))}
        </div>
      ) : history.isError ? (
        <ErrorBlock error={history.error} onRetry={() => void history.refetch()} />
      ) : history.data.length === 0 ? (
        <EmptyState icon={History} title="Nothing recorded yet" description="Joins, deaths, teleports and anything an administrator does to this player will be listed here." />
      ) : (
        <ol className="relative space-y-1 before:absolute before:top-2 before:bottom-2 before:left-4 before:w-px before:bg-border">
          {history.data.map((e, i) => {
            const kind = KINDS[e.kind] ?? KINDS.admin;
            return (
              <li key={`${e.at}-${i}`} className="relative grid grid-cols-[auto_minmax(0,1fr)] gap-3 py-2">
                <span className={cn("z-10 flex size-8 items-center justify-center rounded-lg border bg-popover", kind.tone)}><kind.icon className="size-4" /></span>
                <div className="min-w-0">
                  <p className="text-sm">{HISTORY_TEXT[e.text] ?? e.text}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {kind.label} · <Tip label={formatDateTime(e.at)}><span tabIndex={0}>{timeAgo(e.at)}</span></Tip>
                    {e.by ? <> · by <span className="font-medium text-foreground">{e.by}</span></> : null}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Section>
  );
}
