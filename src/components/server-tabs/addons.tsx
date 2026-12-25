import { useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpCircle, Download, ExternalLink, Loader2, Package, Search, Trash2 } from "@/components/icons";
import { toast } from "sonner";

import { EmptyState, ErrorBlock, LoadingBlock } from "@/components/common";
import { Confirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, errorMessage } from "@/lib/api/client";
import type { AddonKind, AddonUpdate, InstalledAddon, MarketProject, MarketSource, MarketVersion, Server } from "@/lib/api/types";
import { formatBytes, timeAgo } from "@/lib/format";

const sourceLabel = (source: MarketSource) => source === "spigot" ? "SpigotMC" : source === "hangar" ? "Hangar" : "Modrinth";
const compact = new Intl.NumberFormat("en", { notation: "compact" });

export function AddonsTab({ server, kind }: { server: Server; kind: AddonKind }) {
  const qc = useQueryClient();
  const base = `/servers/${server.id}`;
  const noun = kind === "plugin" ? "plugin" : "mod";
  const [source, setSource] = useState<MarketSource>("modrinth");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [project, setProject] = useState<MarketProject | null>(null);
  const [versionId, setVersionId] = useState("");

  const installed = useQuery({ queryKey: ["addons", server.id, kind], queryFn: () => api.get<InstalledAddon[]>(`${base}/addons?kind=${kind}`) });
  const updates = useQuery({ queryKey: ["addon-updates", server.id, kind], queryFn: () => api.get<AddonUpdate[]>(`${base}/addons/updates?kind=${kind}`), staleTime: 300000 });
  const results = useInfiniteQuery({
    queryKey: ["market", server.id, kind, source, q],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.get<MarketProject[]>(`${base}/marketplace/search?kind=${kind}&source=${source}&q=${encodeURIComponent(q)}&offset=${pageParam}`),
    getNextPageParam: (lastPage, _pages, offset) => lastPage.length === (source === "spigot" ? 20 : 24) && !(source === "spigot" && q) ? offset + (source === "spigot" ? 20 : 24) : undefined,
    staleTime: 60000,
  });
  const versions = useQuery({
    queryKey: ["market-versions", server.id, kind, project?.source, project?.id],
    queryFn: () => api.get<MarketVersion[]>(`${base}/marketplace/versions?kind=${kind}&source=${project?.source ?? ""}&projectId=${encodeURIComponent(project?.id ?? "")}`),
    enabled: project !== null,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["addons", server.id, kind] });
    void qc.invalidateQueries({ queryKey: ["addon-updates", server.id, kind] });
  };

  const install = useMutation({
    mutationFn: (v: { source: MarketSource; projectId: string; versionId: string; title: string; force: boolean }) =>
      api.post<{ installed: string[] }>(`${base}/addons`, { kind, ...v }),
    onSuccess: (res) => {
      toast.success(`Installed ${res.installed.join(", ")}. Restart the server to load it.`);
      setProject(null);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (file: string) => api.delete(`${base}/addons?kind=${kind}&file=${encodeURIComponent(file)}`),
    onSuccess: () => {
      toast.success(`Removed. Restart the server to unload it.`);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const projects = [...new Map((results.data?.pages.flat() ?? []).map((p) => [`${p.source}:${p.id}`, p])).values()];

  const selected = versions.data?.find((v) => v.id === versionId) ?? versions.data?.find((v) => v.compatible) ?? versions.data?.[0];

  return (
    <Tabs defaultValue="installed">
      <TabsList>
        <TabsTrigger value="installed">Installed{installed.data ? ` (${installed.data.length})` : ""}</TabsTrigger>
        <TabsTrigger value="browse">Browse</TabsTrigger>
        <TabsTrigger value="updates">Updates{updates.data && updates.data.length > 0 ? ` (${updates.data.length})` : ""}</TabsTrigger>
      </TabsList>

      <TabsContent value="installed" className="mt-4">
        {installed.isPending ? (
          <LoadingBlock />
        ) : installed.isError ? (
          <ErrorBlock error={installed.error} onRetry={() => void installed.refetch()} />
        ) : installed.data.length === 0 ? (
          <EmptyState icon={Package} title={`No ${noun}s installed`} description={`Find ${noun}s that match ${server.software} ${server.version} in the Browse tab.`} />
        ) : (
          <ul className="panel px-5">
            {installed.data.map((a) => (
              <li key={a.file} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b py-3 last:border-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {a.title ?? a.file}
                    {a.versionName ? <span className="ml-2 font-normal text-muted-foreground">{a.versionName}</span> : null}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    <span className="font-mono">{a.file}</span> · {formatBytes(a.size)} ·{" "}
                    {a.source === "manual" ? "added by hand" : `from ${sourceLabel(a.source)}, ${timeAgo(a.installedAt)}`}
                  </p>
                </div>
                <Confirm
                  destructive
                  title={`Remove ${a.title ?? a.file}?`}
                  description={`The file is deleted from the server's ${noun}s folder. Its saved settings are kept.`}
                  confirmLabel="Remove"
                  onConfirm={() => remove.mutate(a.file)}
                  trigger={
                    <Button variant="ghost" size="icon-sm" className="text-destructive" aria-label={`Remove ${a.title ?? a.file}`}>
                      <Trash2 />
                    </Button>
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </TabsContent>

      <TabsContent value="browse" className="mt-4 space-y-4">
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(text.trim());
          }}
        >
          <div className="relative min-w-52 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label={`Search ${noun}s`} placeholder={source === "spigot" ? "Resource ID (e.g. 28140), or empty to browse…" : `Search ${noun}s for ${server.software} ${server.version}…`} className="pl-8" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          {kind === "plugin" ? (
            <Select value={source} onValueChange={(v) => { setSource(v as MarketSource); setText(""); setQ(""); }}>
              <SelectTrigger className="w-40" aria-label="Source"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="modrinth">Modrinth</SelectItem>
                <SelectItem value="hangar">Paper Hangar</SelectItem>
                <SelectItem value="spigot">SpigotMC</SelectItem>
              </SelectContent>
            </Select>
          ) : null}
          <Button type="submit">Search</Button>
        </form>
        {source === "spigot" ? <p className="rounded-lg border bg-surface px-3 py-2 text-xs text-muted-foreground">Browse recently updated Spigot-category plugins, or enter a numeric resource ID. SpigotMC does not offer name search or automatic installation through this API. Check compatibility and download on SpigotMC, then upload the JAR to the plugins folder in Files.</p> : null}
        {results.isPending ? (
          <LoadingBlock label="Searching…" />
        ) : results.isError && !results.data ? (
          <ErrorBlock error={results.error} onRetry={() => void results.refetch()} />
        ) : projects.length === 0 ? (
          <EmptyState icon={Search} title="Nothing found" description={source === "spigot" ? "No resources were returned by SpigotMC." : `No ${noun}s match this search for ${server.software} ${server.version}.`} />
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {projects.map((p) => (
              <button
                key={`${p.source}:${p.id}`}
                onClick={() => {
                  setVersionId("");
                  setProject(p);
                }}
                className="panel flex gap-3 p-4 text-left transition-colors hover:border-primary/40"
              >
                {p.iconUrl ? (
                  <img src={p.iconUrl} alt="" loading="lazy" className="size-11 shrink-0 rounded-lg bg-muted object-cover" />
                ) : (
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <Package className="size-5" />
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{p.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    by {p.author} · {compact.format(p.downloads)} downloads
                  </span>
                  <span className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">{p.description}</span>
                </span>
              </button>
            ))}
          </div>
        )}
        {projects.length > 0 ? (
          <div className="flex flex-col items-center gap-2">
            <p className="text-xs text-muted-foreground" role="status">{projects.length} {noun}s shown</p>
            {results.isFetchNextPageError ? <p role="alert" className="text-sm text-destructive">{errorMessage(results.error)}</p> : null}
            {results.hasNextPage ? (
              <Button variant="outline" disabled={results.isFetching} onClick={() => void results.fetchNextPage()}>
                {results.isFetchingNextPage ? <Loader2 className="animate-spin" /> : null}
                {results.isFetchingNextPage ? "Loading more…" : results.isFetchNextPageError ? "Retry loading more" : "Load more"}
              </Button>
            ) : <p className="text-xs text-muted-foreground">All results loaded</p>}
          </div>
        ) : null}
      </TabsContent>

      <TabsContent value="updates" className="mt-4">
        {updates.isPending ? (
          <LoadingBlock label="Checking for updates…" />
        ) : updates.isError ? (
          <ErrorBlock error={updates.error} onRetry={() => void updates.refetch()} />
        ) : updates.data.length === 0 ? (
          <EmptyState icon={ArrowUpCircle} title="Everything is up to date" description={`Only ${noun}s installed through MinePanel can be checked.`} />
        ) : (
          <ul className="panel px-5">
            {updates.data.map((u) => (
              <li key={u.file} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b py-3 last:border-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{u.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {u.current} → <span className="text-primary">{u.latest}</span>
                  </p>
                </div>
                <Button size="sm" disabled={install.isPending} onClick={() => install.mutate({ source: u.source, projectId: u.projectId, versionId: u.latestVersionId, title: u.title, force: false })}>
                  <ArrowUpCircle /> Update
                </Button>
              </li>
            ))}
          </ul>
        )}
      </TabsContent>

      <Dialog open={project !== null} onOpenChange={(o) => { if (!o) setProject(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{project?.title}</DialogTitle>
            <DialogDescription>
              by {project?.author} ·{" "}
              <a href={project?.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
                View on {project ? sourceLabel(project.source) : "directory"} <ExternalLink className="size-3" />
              </a>
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{project?.description}</p>
          {project?.source === "spigot" ? (
            <div className="space-y-3">
              <p className="rounded-lg border bg-surface px-3 py-2 text-sm text-muted-foreground">Download this plugin on SpigotMC, then upload its JAR to the plugins folder in Files. Premium plugins may require a purchase or sign-in. Check the resource page for Minecraft compatibility; this API does not verify it per version.</p>
              {versions.isPending ? <LoadingBlock label="Loading versions…" /> : versions.isError ? <ErrorBlock error={versions.error} onRetry={() => void versions.refetch()} /> : versions.data.length > 0 ? (
                <div><p className="mb-2 text-xs text-muted-foreground">Recent versions (up to 20)</p><Select value={selected?.id ?? ""} onValueChange={setVersionId}><SelectTrigger aria-label="Version"><SelectValue /></SelectTrigger><SelectContent>{versions.data.map((v) => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}</SelectContent></Select></div>
              ) : <p className="text-xs text-muted-foreground">No version metadata returned. Check the resource page.</p>}
            </div>
          ) : versions.isPending ? (
            <LoadingBlock label="Loading versions…" />
          ) : versions.isError ? (
            <ErrorBlock error={versions.error} />
          ) : versions.data.length === 0 || !selected ? (
            <p className="text-sm text-muted-foreground">This project has no downloadable versions.</p>
          ) : (
            <div className="space-y-3">
              <Select value={selected.id} onValueChange={setVersionId}>
                <SelectTrigger aria-label="Version"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-64">
                  {versions.data.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.name}
                      {v.compatible ? "" : " · not for this server"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <dl className="space-y-1.5 text-xs text-muted-foreground">
                <div className="flex justify-between gap-4"><dt>File</dt><dd className="truncate font-mono">{selected.fileName} · {formatBytes(selected.size)}</dd></div>
                <div className="flex justify-between gap-4"><dt>Minecraft</dt><dd className="truncate">{selected.gameVersions.slice(-6).join(", ") || "—"}</dd></div>
                <div className="flex justify-between gap-4"><dt>Works with</dt><dd className="truncate capitalize">{selected.loaders.join(", ") || "—"}</dd></div>
              </dl>
              {!selected.compatible ? (
                <p className="flex gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
                  <AlertTriangle className="size-4 shrink-0" />
                  This version doesn't list support for {server.software} {server.version}. It may not load.
                </p>
              ) : null}
              {selected.externalUrl ? (
                <p className="rounded-lg border bg-surface px-3 py-2 text-xs text-muted-foreground">
                  The author hosts this file on another site, so MinePanel can't install it automatically.{" "}
                  <a href={selected.externalUrl} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-4">Open download page</a>
                </p>
              ) : null}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setProject(null)}>Cancel</Button>
            {project?.source === "spigot" ? <Button asChild><a href={project.url} target="_blank" rel="noreferrer">Open on SpigotMC <ExternalLink /></a></Button> : <Button
              disabled={!selected || !!selected.externalUrl || install.isPending || !project}
              variant={selected && !selected.compatible ? "destructive" : "default"}
              onClick={() => {
                if (!project || !selected) return;
                if (!selected.compatible && !window.confirm("This version isn't marked as compatible with your server. Install it anyway?")) return;
                install.mutate({ source: project.source, projectId: project.id, versionId: selected.id, title: project.title, force: !selected.compatible });
              }}
            >
              {install.isPending ? <Loader2 className="animate-spin" /> : <Download />}
              {selected && !selected.compatible ? "Install anyway" : "Install"}
            </Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Tabs>
  );
}
