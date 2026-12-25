import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, HardDrive, KeyRound, Loader2, MoreHorizontal, Plus, Trash2, Wrench } from "@/components/icons";
import { toast } from "sonner";

import { ErrorBlock, LoadingBlock, Meter, OnlineDot, PageHeader } from "@/components/common";
import { copyText } from "@/components/server-list";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api/client";
import type { NodeEnrollment, NodeInfo } from "@/lib/api/types";
import { formatBytes, formatPercent, formatRate, ratio, timeAgo } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/nodes")({
  head: () => ({
    meta: [
      { title: "Nodes — MinePanel" },
      { name: "description", content: "The machines that run your Minecraft servers." },
      { property: "og:title", content: "Nodes — MinePanel" },
      { property: "og:description", content: "The machines that run your Minecraft servers." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NodesPage,
});

function NodesPage() {
  const qc = useQueryClient();
  const nodes = useQuery({ queryKey: ["nodes"], queryFn: () => api.get<NodeInfo[]>("/nodes"), refetchInterval: 10000 });
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [enrollment, setEnrollment] = useState<NodeEnrollment | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["nodes"] });

  const add = useMutation({
    mutationFn: () => api.post<NodeEnrollment>("/nodes", { name: name.trim(), location: location.trim() }),
    onSuccess: (e) => {
      setEnrollment(e);
      setName("");
      setLocation("");
      void refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const change = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => void refresh(),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const close = () => {
    setAdding(false);
    setEnrollment(null);
  };

  return (
    <div>
      <PageHeader
        title="Nodes"
        description="Each node is a VPS or dedicated machine that runs Minecraft servers."
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus /> Add node
          </Button>
        }
      />
      {nodes.isPending ? (
        <LoadingBlock />
      ) : nodes.isError ? (
        <ErrorBlock error={nodes.error} onRetry={() => void nodes.refetch()} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {nodes.data.map((n) => (
            <article key={n.id} className="panel p-5">
              <header className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-surface">
                    <HardDrive className="size-4 text-muted-foreground" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-2 truncate text-sm font-medium">
                      {n.name}
                      {n.isLocal ? <span className="rounded-full border px-1.5 py-px text-[10px] text-muted-foreground">This machine</span> : null}
                      {n.maintenance ? <span className="rounded-full border border-warning/40 px-1.5 py-px text-[10px] text-warning">Maintenance</span> : null}
                    </h2>
                    <p className="truncate text-xs text-muted-foreground">
                      <span className="font-mono">{n.host || "Waiting for agent"}</span>
                      {n.location ? ` · ${n.location}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <OnlineDot online={n.online} /> {n.online ? "Online" : n.lastSeen ? `Offline · ${timeAgo(n.lastSeen)}` : "Not connected"}
                  </span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${n.name}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => change.mutate(() => api.patch(`/nodes/${n.id}`, { maintenance: !n.maintenance }))}>
                        <Wrench /> {n.maintenance ? "End maintenance" : "Maintenance mode"}
                      </DropdownMenuItem>
                      {!n.isLocal ? (
                        <DropdownMenuItem
                          onSelect={() =>
                            change.mutate(async () => {
                              setEnrollment(await api.post<NodeEnrollment>(`/nodes/${n.id}/token`));
                              setAdding(true);
                            })
                          }
                        >
                          <KeyRound /> Reconnect agent
                        </DropdownMenuItem>
                      ) : null}
                      {!n.isLocal ? (
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onSelect={() => {
                            if (window.confirm(`Remove ${n.name} from this panel?`)) change.mutate(() => api.delete(`/nodes/${n.id}`));
                          }}
                        >
                          <Trash2 /> Remove node
                        </DropdownMenuItem>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </header>

              <div className="mt-5 grid grid-cols-3 gap-4 text-xs">
                <div>
                  <p className="text-muted-foreground">CPU · {n.cpuCores} cores</p>
                  <p className="tabular mt-1 text-sm font-medium">{formatPercent(n.cpuPercent)}</p>
                  <Meter className="mt-2" value={n.cpuPercent} />
                </div>
                <div>
                  <p className="text-muted-foreground">Memory</p>
                  <p className="tabular mt-1 text-sm font-medium">
                    {formatBytes(n.memUsed)} <span className="font-normal text-muted-foreground">/ {formatBytes(n.memTotal, 0)}</span>
                  </p>
                  <Meter className="mt-2" value={ratio(n.memUsed, n.memTotal)} />
                </div>
                <div>
                  <p className="text-muted-foreground">Disk</p>
                  <p className="tabular mt-1 text-sm font-medium">
                    {formatBytes(n.diskUsed)} <span className="font-normal text-muted-foreground">/ {formatBytes(n.diskTotal, 0)}</span>
                  </p>
                  <Meter className="mt-2" value={ratio(n.diskUsed, n.diskTotal)} />
                </div>
              </div>
              <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-2 border-t pt-4 text-xs sm:grid-cols-4">
                <div><dt className="text-muted-foreground">Servers</dt><dd className="mt-0.5 font-medium">{n.serversRunning} running / {n.serversTotal}</dd></div>
                <div><dt className="text-muted-foreground">Network</dt><dd className="mt-0.5 font-medium">↓ {formatRate(n.netRx)} ↑ {formatRate(n.netTx)}</dd></div>
                <div><dt className="text-muted-foreground">System</dt><dd className="mt-0.5 truncate font-medium">{n.os || "—"}</dd></div>
                <div><dt className="text-muted-foreground">Agent</dt><dd className="mt-0.5 font-medium">{n.agentVersion || "—"}</dd></div>
              </dl>
            </article>
          ))}
        </div>
      )}

      <Dialog open={adding} onOpenChange={(o) => { if (!o) close(); }}>
        <DialogContent className="sm:max-w-xl">
          {enrollment ? (
            <>
              <DialogHeader>
                <DialogTitle>Connect {enrollment.node.name}</DialogTitle>
                <DialogDescription>
                  Sign in to that VPS as root and run this command. It installs the MinePanel agent and links the machine to this panel.
                </DialogDescription>
              </DialogHeader>
              <div className="rounded-lg border bg-background p-3">
                <code className="block font-mono text-xs leading-relaxed break-all">{enrollment.command}</code>
              </div>
              <p className="text-xs text-muted-foreground">
                The code in this command works once and expires {timeAgo(enrollment.expiresAt) === "just now" ? "soon" : `at ${new Date(enrollment.expiresAt).toLocaleTimeString()}`}. The node shows as online here when it connects.
              </p>
              <DialogFooter>
                <Button variant="outline" onClick={() => copyText(enrollment.command, "Command copied")}>
                  <Copy /> Copy command
                </Button>
                <Button onClick={close}>Done</Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Add a node</DialogTitle>
                <DialogDescription>Give the machine a name. You'll get a command to run on it next.</DialogDescription>
              </DialogHeader>
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  add.mutate();
                }}
              >
                <div className="space-y-1.5">
                  <Label htmlFor="node-name">Name</Label>
                  <Input id="node-name" required autoFocus maxLength={48} placeholder="Games Node 2" value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="node-location">Location</Label>
                  <Input id="node-location" maxLength={48} placeholder="Mumbai" value={location} onChange={(e) => setLocation(e.target.value)} />
                </div>
                <DialogFooter>
                  <Button type="submit" disabled={add.isPending || name.trim().length < 2}>
                    {add.isPending ? <Loader2 className="animate-spin" /> : null} Continue
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
