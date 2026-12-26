import { ServerIcon } from "@/components/server-icon";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowLeft } from "@/components/icons";
import { z } from "zod";

import { ErrorBlock, PageSkeleton, StatusBadge } from "@/components/common";
import { useSlidingIndicator } from "@/components/motion";
import { AddonsTab } from "@/components/server-tabs/addons";
import { BackupsTab } from "@/components/server-tabs/backups";
import { ConsoleTab } from "@/components/server-tabs/console";
import { FilesTab } from "@/components/server-tabs/files";
import { MapTab } from "@/components/server-tabs/map";
import { OverviewTab } from "@/components/server-tabs/overview";
import { PlayersTab } from "@/components/server-tabs/players";
import { PropertiesTab } from "@/components/server-tabs/properties";
import { SchedulesTab } from "@/components/server-tabs/schedules";
import { SettingsTab } from "@/components/server-tabs/settings";
import { WorldsTab } from "@/components/server-tabs/worlds";
import { useServer } from "@/hooks/use-panel";
import type { Permission, Server } from "@/lib/api/types";
import { SOFTWARE_INFO } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/servers/$serverId")({
  validateSearch: z.object({ tab: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Server — MinePanel" },
      { name: "description", content: "Manage a Minecraft server: console, files, players, plugins, worlds, live map, backups and settings." },
      { property: "og:title", content: "Server — MinePanel" },
      { property: "og:description", content: "Manage a Minecraft server: console, files, players, plugins, worlds, live map, backups and settings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ServerPage,
});

interface TabDef {
  id: string;
  label: string;
  permission: Permission | null;
}

function tabsFor(server: Server): TabDef[] {
  const kind = SOFTWARE_INFO[server.software]?.kind ?? "none";
  const tabs: TabDef[] = [
    { id: "overview", label: "Overview", permission: null },
    { id: "console", label: "Console", permission: "console" },
    { id: "files", label: "Files", permission: "files" },
    { id: "players", label: "Players", permission: "players" },
    { id: "properties", label: "Properties", permission: "settings" },
  ];
  if (kind === "plugins") tabs.push({ id: "plugins", label: "Plugins", permission: "plugins" });
  if (kind === "mods") tabs.push({ id: "mods", label: "Mods", permission: "mods" });
  tabs.push(
    { id: "worlds", label: "Worlds", permission: "worlds" },
    { id: "map", label: "Map", permission: "worlds" },
    { id: "backups", label: "Backups", permission: "backups" },
    { id: "schedules", label: "Schedules", permission: "schedules" },
    { id: "settings", label: "Settings", permission: "settings" },
  );
  return tabs.filter((t) => t.permission === null || server.permissions.includes(t.permission));
}

function ServerPage() {
  const { serverId } = Route.useParams();
  const { tab } = Route.useSearch();
  const server = useServer(serverId);

  if (server.isPending) return <PageSkeleton label="Loading server" />;
  if (server.isError) return <ErrorBlock error={server.error} onRetry={() => void server.refetch()} />;
  return <ServerView server={server.data} tab={tab} />;
}

function ServerView({ server: s, tab }: { server: Server; tab: string | undefined }) {
  const serverId = s.id;
  const tabs = tabsFor(s);
  const active = tabs.find((t) => t.id === tab)?.id ?? "overview";
  const [navRef, indicator] = useSlidingIndicator<HTMLElement>(`${active}:${tabs.length}`);

  return (
    <div>
      <Link to="/servers" className="group mb-4 inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft className="size-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" /> All servers
      </Link>
      <div className="enter mb-5 flex flex-wrap items-center gap-3">
        <ServerIcon server={s} className="size-9" />
        <h1 className="min-w-0 truncate font-pixel text-[28px] leading-tight font-semibold">{s.name}</h1>
        <StatusBadge status={s.status} />
        <span className="text-sm text-muted-foreground">
          {SOFTWARE_INFO[s.software]?.label ?? s.software} {s.version} · {s.nodeName}
        </span>
      </div>

      <nav ref={navRef} className="relative mb-5 flex gap-1 overflow-x-auto border-b" aria-label="Server sections">
        {tabs.map((t) => (
          <Link
            key={t.id}
            to="/servers/$serverId"
            params={{ serverId }}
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

      <div>
      {active === "overview" ? <OverviewTab server={s} /> : null}
      {active === "console" ? <ConsoleTab server={s} /> : null}
      {active === "files" ? <FilesTab server={s} /> : null}
      {active === "players" ? <PlayersTab server={s} /> : null}
      {active === "properties" ? <PropertiesTab server={s} /> : null}
      {active === "plugins" ? <AddonsTab server={s} kind="plugin" /> : null}
      {active === "mods" ? <AddonsTab server={s} kind="mod" /> : null}
      {active === "worlds" ? <WorldsTab server={s} /> : null}
      {active === "map" ? <MapTab server={s} /> : null}
      {active === "backups" ? <BackupsTab server={s} /> : null}
      {active === "schedules" ? <SchedulesTab server={s} /> : null}
      {active === "settings" ? <SettingsTab key={s.id} server={s} /> : null}
      </div>
    </div>
  );
}
