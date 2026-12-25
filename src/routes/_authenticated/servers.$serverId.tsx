import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";

import { ErrorBlock, LoadingBlock, StatusBadge } from "@/components/common";
import { AddonsTab } from "@/components/server-tabs/addons";
import { BackupsTab } from "@/components/server-tabs/backups";
import { ConsoleTab } from "@/components/server-tabs/console";
import { FilesTab } from "@/components/server-tabs/files";
import { OverviewTab } from "@/components/server-tabs/overview";
import { PlayersTab } from "@/components/server-tabs/players";
import { PropertiesTab } from "@/components/server-tabs/properties";
import { SchedulesTab } from "@/components/server-tabs/schedules";
import { SettingsTab } from "@/components/server-tabs/settings";
import { useServer } from "@/hooks/use-panel";
import type { Permission, Server } from "@/lib/api/types";
import { SOFTWARE_INFO } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/servers/$serverId")({
  validateSearch: z.object({ tab: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Server — MinePanel" },
      { name: "description", content: "Manage a Minecraft server: console, files, players, plugins, backups and settings." },
      { property: "og:title", content: "Server — MinePanel" },
      { property: "og:description", content: "Manage a Minecraft server: console, files, players, plugins, backups and settings." },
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

  if (server.isPending) return <LoadingBlock />;
  if (server.isError) return <ErrorBlock error={server.error} onRetry={() => void server.refetch()} />;
  const s = server.data;
  const tabs = tabsFor(s);
  const active = tabs.find((t) => t.id === tab)?.id ?? "overview";

  return (
    <div>
      <Link to="/servers" className="mb-4 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> All servers
      </Link>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 truncate text-2xl font-semibold tracking-tight">{s.name}</h1>
        <StatusBadge status={s.status} />
        <span className="text-sm text-muted-foreground">
          {SOFTWARE_INFO[s.software]?.label ?? s.software} {s.version} · {s.nodeName}
        </span>
      </div>

      <nav className="mb-5 flex gap-1 overflow-x-auto border-b" aria-label="Server sections">
        {tabs.map((t) => (
          <Link
            key={t.id}
            to="/servers/$serverId"
            params={{ serverId }}
            search={{ tab: t.id }}
            className={cn(
              "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm transition-colors",
              active === t.id ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
            aria-current={active === t.id ? "page" : undefined}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {active === "overview" ? <OverviewTab server={s} /> : null}
      {active === "console" ? <ConsoleTab server={s} /> : null}
      {active === "files" ? <FilesTab server={s} /> : null}
      {active === "players" ? <PlayersTab server={s} /> : null}
      {active === "properties" ? <PropertiesTab server={s} /> : null}
      {active === "plugins" ? <AddonsTab server={s} kind="plugin" /> : null}
      {active === "mods" ? <AddonsTab server={s} kind="mod" /> : null}
      {active === "backups" ? <BackupsTab server={s} /> : null}
      {active === "schedules" ? <SchedulesTab server={s} /> : null}
      {active === "settings" ? <SettingsTab key={s.id} server={s} /> : null}
    </div>
  );
}
