import { useEffect, useState } from "react";
import { Clock, Copy, Cpu, HardDrive, Loader2, MemoryStick, Network, Users, Zap } from "@/components/icons";

import { Section, StatCard } from "@/components/common";
import { Confirm } from "@/components/confirm";
import { MetricChart } from "@/components/metric-chart";
import { PowerButtons, copyText } from "@/components/server-list";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { can, usePower } from "@/hooks/use-panel";
import { ServerIconUpload } from "@/components/server-tabs/server-icon";
import type { Server } from "@/lib/api/types";
import { formatBytes, formatPercent, formatRate, formatUptime, ratio } from "@/lib/format";

export function OverviewTab({ server }: { server: Server }) {
  const power = usePower();
  const stats = server.stats;
  // Chart of the measurements received while this page is open.
  const [points, setPoints] = useState<{ t: number; cpu: number; mem: number }[]>([]);
  useEffect(() => {
    if (!stats) return;
    setPoints((p) => [...p.slice(-89), { t: Date.now(), cpu: stats.cpuPercent, mem: ratio(stats.memUsed, stats.memLimit) }]);
  }, [stats]);

  const diskLimit = server.diskMb * 1024 * 1024;
  const overDisk = stats ? stats.diskUsed > diskLimit : false;

  return (
    <div className="space-y-4">
      {server.status === "installing" ? (
        <div className="flex items-center gap-3 rounded-xl border border-info/30 bg-info/5 px-4 py-3 text-sm">
          <Loader2 className="size-4 shrink-0 animate-spin text-info" />
          <div className="min-w-0">
            <p className="font-medium">Installing your server</p>
            <p className="truncate text-xs text-muted-foreground">{stats?.installMessage ?? "Preparing…"}</p>
          </div>
        </div>
      ) : null}
      {server.status === "crashed" ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          The server stopped unexpectedly. Open the Console tab to see why.
        </div>
      ) : null}

      <div className="panel flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Server address</p>
          <Tip label="Copy address" side="right">
          <button onClick={() => copyText(server.address, "Server address copied")} className="group mt-1 flex items-center gap-2 font-mono text-lg">
            <span className="truncate">{server.address}</span>
            <Copy className="size-4 text-muted-foreground group-hover:text-foreground" />
          </button>
          </Tip>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PowerButtons server={server} size="sm" />
          {can(server, "power") ? (
            <Confirm
              destructive
              title="Force stop this server?"
              description="The server is killed immediately without saving. Recent world changes may be lost."
              confirmLabel="Force stop"
              onConfirm={() => power.mutate({ id: server.id, action: "kill" })}
              trigger={
                <Button tip="Kill the server without saving" variant="power-kill" size="sm" disabled={server.status === "stopped" || server.status === "installing"}>
                  <Zap /> Force stop
                </Button>
              }
            />
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard icon={Cpu} label="CPU" value={formatPercent(stats?.cpuPercent ?? 0)} meter={ratio(stats?.cpuPercent ?? 0, server.cpuLimit)} hint={`Limit ${(server.cpuLimit / 100).toFixed(1)} cores`} />
        <StatCard icon={MemoryStick} label="Memory" value={formatBytes(stats?.memUsed ?? 0)} meter={ratio(stats?.memUsed ?? 0, stats?.memLimit ?? 1)} hint={`of ${formatBytes(server.ramMb * 1024 * 1024, 1)}`} />
        <StatCard icon={HardDrive} label="Disk" value={formatBytes(stats?.diskUsed ?? 0)} meter={ratio(stats?.diskUsed ?? 0, diskLimit)} hint={overDisk ? <span className="text-destructive">Over the {formatBytes(diskLimit, 0)} allowance</span> : `of ${formatBytes(diskLimit, 0)} allowance`} />
        <StatCard icon={Network} label="Network" value={formatRate((stats?.netRx ?? 0) + (stats?.netTx ?? 0))} hint={`↓ ${formatRate(stats?.netRx ?? 0)} · ↑ ${formatRate(stats?.netTx ?? 0)}`} />
        <StatCard icon={Users} label="Players" value={`${stats?.playersOnline ?? 0} / ${server.maxPlayers}`} hint={stats && stats.players.length > 0 ? stats.players.slice(0, 4).join(", ") : "Nobody online"} />
        <StatCard icon={Clock} label="Uptime" value={formatUptime(stats?.uptime ?? 0)} hint={`${server.nodeName} · Java ${server.java}`} />
      </div>

      {can(server, "files") ? <ServerIconUpload server={server} /> : null}

      <Section title="Usage" description="Measurements since you opened this page">
        {points.length > 1 ? (
          <MetricChart
            data={points}
            format={(v) => `${Math.round(v)}%`}
            series={[
              { key: "cpu", label: "CPU", color: "var(--chart-1)" },
              { key: "mem", label: "Memory", color: "var(--chart-2)" },
            ]}
          />
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">Collecting measurements…</p>
        )}
      </Section>
    </div>
  );
}
