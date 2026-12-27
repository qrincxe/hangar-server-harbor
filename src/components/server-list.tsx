import type { CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { Copy, Play, RotateCw, Square } from "@/components/icons";
import { toast } from "sonner";

import { Meter, StatusBadge } from "@/components/common";
import { Button } from "@/components/ui/button";
import { ServerIcon } from "@/components/server-icon";
import { Tip } from "@/components/tip";
import { can, usePower } from "@/hooks/use-panel";
import type { Server } from "@/lib/api/types";
import { SOFTWARE_INFO, formatBytes, formatPercent, ratio } from "@/lib/format";
import { writeClipboard } from "@/lib/clipboard";

export function copyText(text: string, label = "Copied") {
  void writeClipboard(text).then(
    () => toast.success(label),
    () => toast.error("Your browser blocked copying. Select the text and copy it manually."),
  );
}

export function PowerButtons({ server, size = "icon-sm" }: { server: Server; size?: "icon-sm" | "sm" }) {
  const power = usePower();
  if (!can(server, "power")) return null;
  const busy = power.isPending || server.status === "installing";
  const active = server.status === "running" || server.status === "starting";
  const items = [
    { action: "start" as const, label: "Start", icon: Play, disabled: active },
    { action: "restart" as const, label: "Restart", icon: RotateCw, disabled: !active },
    { action: "stop" as const, label: "Stop", icon: Square, disabled: !active },
  ];
  return (
      <div className="flex items-center gap-1">
        {items.map((item) =>
          size === "sm" ? (
            <Button key={item.action} variant={`power-${item.action}`} size="sm" disabled={busy || item.disabled} onClick={() => power.mutate({ id: server.id, action: item.action })}>
              <item.icon /> {item.label}
            </Button>
          ) : (
                <Button key={item.action} tip={item.label} variant={`power-${item.action}`} size="icon-sm" aria-label={`${item.label} ${server.name}`} disabled={busy || item.disabled} onClick={() => power.mutate({ id: server.id, action: item.action })}>
                  <item.icon />
                </Button>
          ),
        )}
      </div>
  );
}

export function ServerTable({ servers }: { servers: Server[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="px-5 py-2.5 font-medium">Server</th>
            <th className="px-3 py-2.5 font-medium">Status</th>
            <th className="px-3 py-2.5 font-medium">Memory</th>
            <th className="px-3 py-2.5 font-medium">CPU</th>
            <th className="px-3 py-2.5 font-medium">Players</th>
            <th className="px-3 py-2.5 font-medium">Address</th>
            <th className="px-5 py-2.5 text-right font-medium">Actions</th>
          </tr>
        </thead>
        <tbody>
          {servers.map((s, i) => (
            <tr key={s.id} className="enter-fade border-b transition-colors duration-200 last:border-0 hover:bg-accent/40" style={{ "--i": Math.min(i, 10) } as CSSProperties}>
              <td className="px-5 py-3">
                <Link to="/servers/$serverId" params={{ serverId: s.id }} className="group/row flex min-w-0 items-center gap-3">
                  <ServerIcon server={s} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium transition-colors group-hover/row:text-primary">{s.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {SOFTWARE_INFO[s.software]?.label ?? s.software} {s.version} · {s.nodeName}
                    </span>
                  </span>
                </Link>
              </td>
              <td className="px-3 py-3">
                <StatusBadge status={s.status} />
              </td>
              <td className="px-3 py-3">
                <div className="tabular w-32 text-xs text-muted-foreground">
                  {formatBytes(s.stats?.memUsed ?? 0)} / {formatBytes(s.ramMb * 1024 * 1024, 0)}
                  <Meter className="mt-1.5" value={ratio(s.stats?.memUsed ?? 0, s.ramMb * 1024 * 1024)} />
                </div>
              </td>
              <td className="tabular px-3 py-3 text-xs text-muted-foreground">{formatPercent(s.stats?.cpuPercent ?? 0)}</td>
              <td className="tabular px-3 py-3 text-xs text-muted-foreground">
                {s.stats?.playersOnline ?? 0} / {s.maxPlayers}
              </td>
              <td className="px-3 py-3">
                <Tip label="Copy address">
                <button onClick={() => copyText(s.address, "Server address copied")} className="group inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground transition-colors hover:text-foreground">
                  {s.address}
                  <Copy className="size-3 opacity-0 transition-opacity group-hover:opacity-100" />
                </button>
                </Tip>
              </td>
              <td className="px-5 py-3">
                <div className="flex justify-end">
                  <PowerButtons server={s} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
