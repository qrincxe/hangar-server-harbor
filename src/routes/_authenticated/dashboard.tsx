import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Cpu, HardDrive, MemoryStick, Network, Plus, Server as ServerIcon, Users, Database, FolderInput } from "@/components/icons";

import { EmptyState, ErrorBlock, Meter, OnlineDot, PageSkeleton, RowsSkeleton, Section, StatCard } from "@/components/common";
import { GettingStarted } from "@/components/getting-started";
import { AnimatedNumber } from "@/components/motion";
import { PixelAvatar } from "@/components/pixel-art";
import { WorldBackdrop } from "@/components/world-backdrop";
import { MetricChart } from "@/components/metric-chart";
import { ServerTable } from "@/components/server-list";
import { Button } from "@/components/ui/button";
import { useServers, useStatus } from "@/hooks/use-panel";
import { api } from "@/lib/api/client";
import type { Dashboard, NodeInfo } from "@/lib/api/types";
import { formatBytes, formatPercent, formatRate, ratio, timeAgo } from "@/lib/format";
import { PLAYER_ACTION_LABELS } from "@/lib/players";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — MinePanel" },
      { name: "description", content: "Overview of your Minecraft servers, nodes and resource usage." },
      { property: "og:title", content: "Dashboard — MinePanel" },
      { property: "og:description", content: "Overview of your Minecraft servers, nodes and resource usage." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DashboardPage,
});

export const ACTION_LABELS: Record<string, string> = {
  "server.create": "Created server",
  "server.delete": "Deleted server",
  "server.update": "Changed settings of",
  "server.start": "Started",
  "server.stop": "Stopped",
  "server.restart": "Restarted",
  "server.kill": "Force stopped",
  "plugin.install": "Installed plugin on",
  "plugin.remove": "Removed plugin from",
  "mod.install": "Installed mod on",
  "mod.remove": "Removed mod from",
  "backup.create": "Backed up",
  "backup.restore": "Restored backup of",
  "backup.delete": "Deleted backup of",
  "node.add": "Added node",
  "node.remove": "Removed node",
  "node.register": "Node connected",
  "auth.login": "Signed in",
  "auth.failed": "Failed sign-in",
  "user.create": "Created user",
  "user.update": "Updated user",
  "user.delete": "Deleted user",
  "properties.update": "Edited properties of",
  "files.write": "Edited a file on",
  "files.delete": "Deleted files on",
  "files.upload": "Uploaded files to",
  "console.command": "Ran a command on",
  ...PLAYER_ACTION_LABELS,
  "schedule.run": "Ran scheduled task on",
};

function DashboardPage() {
  const status = useStatus();
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => api.get<Dashboard>("/dashboard"), refetchInterval: 10000 });
  const servers = useServers();
  const isAdmin = status.data?.user?.role === "admin";
  const nodes = useQuery({ queryKey: ["nodes"], queryFn: () => api.get<NodeInfo[]>("/nodes"), refetchInterval: 10000, enabled: isAdmin });

  if (dash.isPending) return <PageSkeleton label="Loading dashboard" />;
  if (dash.isError) return <ErrorBlock error={dash.error} onRetry={() => void dash.refetch()} />;
  const d = dash.data;
  const history = d.history.map((p) => ({ t: p.t, cpu: p.cpu, mem: p.mem, rx: p.rx, tx: p.tx }));
  const recent = (servers.data ?? []).slice(0, 6);
  const me = status.data?.user;

  return (
    <div>
      <div className="panel relative mb-5 overflow-hidden">
        <WorldBackdrop welcome />
        <div className="relative grid gap-5 px-5 py-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end sm:px-7 sm:py-9">
          <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
            {me ? <PixelAvatar name={me.username} className="size-14 sm:size-16" /> : null}
            <div className="min-w-0">
              <p className="mb-1 font-mono text-[10px] font-medium tracking-[0.18em] text-primary uppercase">Dashboard</p>
              <h1 className="truncate font-pixel text-[26px] leading-tight font-semibold sm:text-[32px]">
                {me ? `Welcome back, ${me.username}` : "Dashboard"}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {d.servers.running} of {d.servers.total} servers running · {d.players} {d.players === 1 ? "player" : "players"} online
              </p>
            </div>
          </div>
          {me && me.role !== "user" ? (
            <Button asChild size="lg" data-tour="create" className="justify-self-start">
              <Link to="/servers/new">
                <Plus /> Create server
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      {status.data?.user ? (
        <div className="mb-4 empty:hidden">
          <GettingStarted role={status.data.user.role} dismissible />
        </div>
      ) : null}

      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4" data-tour="stats">
        <StatCard icon={ServerIcon} label="Servers" value={<AnimatedNumber value={d.servers.total} />} hint={<><span className="text-success">{d.servers.running} running</span> · {d.servers.stopped} stopped</>} />
        <StatCard icon={HardDrive} label="Nodes" value={<><AnimatedNumber value={d.nodes.online} />/{d.nodes.total}</>} hint={d.nodes.offline > 0 ? <span className="text-destructive">{d.nodes.offline} offline</span> : "All online"} />
        <StatCard icon={Users} label="Players online" value={<AnimatedNumber value={d.players} />} hint="Across all running servers" />
        <StatCard icon={Network} label="Network" value={<AnimatedNumber value={d.net.rx + d.net.tx} format={formatRate} />} hint={`↓ ${formatRate(d.net.rx)} · ↑ ${formatRate(d.net.tx)}`} />
        <StatCard icon={Cpu} label="CPU usage" value={<AnimatedNumber value={d.cpuPercent} format={formatPercent} />} meter={d.cpuPercent} />
        <StatCard icon={MemoryStick} label="Memory in use" value={<AnimatedNumber value={d.ram.used} format={formatBytes} />} meter={ratio(d.ram.used, d.ram.total)} hint={`of ${formatBytes(d.ram.total)} total`} />
        <StatCard icon={Database} label="Memory allocated" value={<AnimatedNumber value={d.ram.allocated} format={formatBytes} />} meter={ratio(d.ram.allocated, d.ram.total)} hint={`${formatBytes(Math.max(0, d.ram.total - d.ram.allocated))} free to allocate`} />
        <StatCard icon={HardDrive} label="Storage" value={<AnimatedNumber value={d.disk.used} format={formatBytes} />} meter={ratio(d.disk.used, d.disk.total)} hint={`of ${formatBytes(d.disk.total)} total`} />
      </div>

      <div className="stagger mt-4 grid gap-4 lg:grid-cols-2" data-tour="charts">
        <Section title="CPU and memory" description="Average across online nodes">
          {history.length > 1 ? (
            <MetricChart
              data={history}
              max={100}
              format={(v) => `${Math.round(v)}%`}
              series={[
                { key: "cpu", label: "CPU", color: "var(--chart-1)" },
                { key: "mem", label: "Memory", color: "var(--chart-2)" },
              ]}
            />
          ) : (
            <p className="py-12 text-center text-sm text-muted-foreground">Collecting measurements…</p>
          )}
        </Section>
        <Section title="Network traffic" description="Total across online nodes">
          {history.length > 1 ? (
            <MetricChart
              data={history}
              format={(v) => `${formatBytes(v)}/s`}
              series={[
                { key: "rx", label: "Download", color: "var(--chart-2)" },
                { key: "tx", label: "Upload", color: "var(--chart-3)" },
              ]}
            />
          ) : (
            <p className="py-12 text-center text-sm text-muted-foreground">Collecting measurements…</p>
          )}
        </Section>
      </div>

      <section className="panel enter mt-4 [animation-delay:160ms]" data-tour="servers">
        <header className="flex items-center justify-between border-b px-5 py-3.5">
          <h2 className="text-sm font-medium">Recent servers</h2>
          <Link to="/servers" className="group inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground">
            View all <ArrowRight className="size-3 transition-transform duration-200 group-hover:translate-x-0.5" />
          </Link>
        </header>
        {servers.isPending ? (
          <RowsSkeleton />
        ) : recent.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={ServerIcon}
              title="No servers yet"
              description="Create your first Minecraft server. MinePanel downloads the files and sets up Java for you."
              action={
                <Button asChild>
                  <Link to="/servers/new">
                    <Plus /> Create server
                  </Link>
                </Button>
              }
            />
          </div>
        ) : (
          <ServerTable servers={recent} />
        )}
      </section>

      <div className="stagger mt-4 grid gap-4 lg:grid-cols-3">
        <Section title="Recent activity" className="lg:col-span-2">
          {d.activity.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing has happened yet.</p>
          ) : (
            <ul className="space-y-3">
              {d.activity.map((a) => (
                <li key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 text-sm">
                  <span className="min-w-0 truncate">
                    <PixelAvatar name={a.username} className="mr-2 inline-block size-5 align-[-5px]" />
                    <span className="font-medium">{a.username}</span>{" "}
                    <span className="text-muted-foreground">{(ACTION_LABELS[a.action] ?? a.action).toLowerCase()}</span>{" "}
                    {a.target}
                    {a.detail ? <span className="text-muted-foreground"> · {a.detail}</span> : null}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(a.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <div className="space-y-4">
          {isAdmin ? (
            <Section title="Node health">
              <ul className="space-y-4">
                {(nodes.data ?? []).map((n) => (
                  <li key={n.id}>
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="flex min-w-0 items-center gap-2">
                        <OnlineDot online={n.online} />
                        <span className="truncate font-medium">{n.name}</span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {n.online ? `${formatPercent(n.cpuPercent)} CPU` : `Seen ${timeAgo(n.lastSeen)}`}
                      </span>
                    </div>
                    <Meter className="mt-2" value={ratio(n.memUsed, n.memTotal)} />
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
          <Section title="Quick actions">
            <div className="grid gap-2">
              <Button asChild variant="outline" className="justify-start">
                <Link to="/servers/new">
                  <Plus /> Create a server
                </Link>
              </Button>
              {isAdmin ? (
                <Button asChild variant="outline" className="justify-start">
                  <Link to="/nodes">
                    <FolderInput /> Connect another VPS
                  </Link>
                </Button>
              ) : null}
              <Button asChild variant="outline" className="justify-start">
                <Link to="/servers">
                  <ServerIcon /> Manage servers
                </Link>
              </Button>
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
