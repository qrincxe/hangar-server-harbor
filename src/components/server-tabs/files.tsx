import { lazy, Suspense, useRef, useState } from "react";
import { ClientOnly } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Download, File as FileIcon, FilePlus, Folder, FolderPlus, Loader2, MoreHorizontal, PackageOpen, Pencil, Search, Trash2, Upload, X } from "@/components/icons";
import { toast } from "sonner";

import { ErrorBlock, LoadingBlock } from "@/components/common";
import { Tip } from "@/components/tip";
import { ServerIcon } from "@/components/server-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { FileImagePreview } from "@/components/file-image-preview";
import { imageType } from "@/lib/file-preview";
import { api, errorMessage } from "@/lib/api/client";
import type { FileEntry, Server } from "@/lib/api/types";
import { formatBytes, timeAgo } from "@/lib/format";

const TEXT = /\.(txt|properties|json|ya?ml|toml|cfg|conf|ini|log|md|sh|xml|csv|mcmeta|lang|js|secret)$/i;
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const FileCodeEditor = lazy(() => import("@/components/file-code-editor"));

type Prompt = { kind: "file" | "folder" } | { kind: "rename"; entry: FileEntry } | null;

export function FilesTab({ server }: { server: Server }) {
  const qc = useQueryClient();
  const base = `/servers/${server.id}/files`;
  const [dir, setDir] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ path: string; content: string } | null>(null);
  const [preview, setPreview] = useState<FileEntry | null>(null);
  const upload = useRef<HTMLInputElement>(null);

  const list = useQuery({
    queryKey: ["files", server.id, dir, query],
    queryFn: () =>
      api.get<FileEntry[]>(query ? `${base}/search?q=${encodeURIComponent(query)}` : `${base}?path=${encodeURIComponent(dir)}`),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["map-status", server.id] });
    return qc.invalidateQueries({ queryKey: ["files", server.id] });
  };
  const run = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => void refresh(),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const open = async (entry: FileEntry) => {
    if (entry.dir) {
      setQuery("");
      setSearch("");
      setDir(entry.path);
      return;
    }
    if (imageType(entry.name)) {
      if (entry.size > 10 * 1024 * 1024) { toast.info("Image previews are limited to 10 MB. Download this image instead."); return; }
      setPreview(entry);
      return;
    }
    if (!TEXT.test(entry.name) || entry.size > 1024 * 1024) {
      toast.info("This file can't be edited here. Download it instead.");
      return;
    }
    try {
      const res = await api.get<{ content: string }>(`${base}/content?path=${encodeURIComponent(entry.path)}`);
      setEditing({ path: entry.path, content: res.content });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const download = (entry: FileEntry) => {
    const url = api.downloadUrl(`${base}/download?path=${encodeURIComponent(entry.path)}`);
    if (!url) toast.info("Downloads work once MinePanel is installed on your VPS.");
    else window.location.assign(url);
  };

  const submitPrompt = () => {
    const value = name.trim();
    if (!value || !prompt) return;
    if (prompt.kind === "folder") run.mutate(() => api.post(`${base}/mkdir`, { path: join(dir, value) }));
    if (prompt.kind === "file") run.mutate(() => api.put(`${base}/content`, { path: join(dir, value), content: "" }));
    if (prompt.kind === "rename") {
      const parent = prompt.entry.path.split("/").slice(0, -1).join("/");
      run.mutate(() => api.post(`${base}/rename`, { from: prompt.entry.path, to: join(parent, value) }));
    }
    setPrompt(null);
    setName("");
  };

  const crumbs = dir ? dir.split("/") : [];
  const saveFile = (content?: string) => {
    if (!editing || run.isPending) return;
    run.mutate(async () => {
      await api.put(`${base}/content`, { ...editing, content: content ?? editing.content });
      toast.success("File saved");
      setEditing(null);
    });
  };

  return (
    <div className="panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <nav className="flex min-w-0 items-center gap-1 text-sm" aria-label="Folder path">
          <button className="rounded px-1.5 py-0.5 font-medium hover:bg-accent" onClick={() => setDir("")}>
            server
          </button>
          {crumbs.map((c, i) => (
            <span key={i} className="flex min-w-0 items-center gap-1">
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
              <button className="truncate rounded px-1.5 py-0.5 hover:bg-accent" onClick={() => setDir(crumbs.slice(0, i + 1).join("/"))}>
                {c}
              </button>
            </span>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          <form
            className="relative"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(search.trim());
            }}
          >
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Search files" placeholder="Search files…" className="h-8 w-44 pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
            {query ? (
              <Tip label="Clear search"><button type="button" aria-label="Clear search" className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground" onClick={() => { setQuery(""); setSearch(""); }}>
                <X className="size-3.5" />
              </button></Tip>
            ) : null}
          </form>
          <Button variant="outline" size="sm" onClick={() => setPrompt({ kind: "file" })}>
            <FilePlus /> New file
          </Button>
          <Button variant="outline" size="sm" onClick={() => setPrompt({ kind: "folder" })}>
            <FolderPlus /> New folder
          </Button>
          <Button size="sm" onClick={() => upload.current?.click()} disabled={run.isPending}>
            {run.isPending ? <Loader2 className="animate-spin" /> : <Upload />} Upload
          </Button>
          <input
            ref={upload}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (picked.length === 0) return;
              const data = new FormData();
              for (const f of picked) data.append("files", f);
              run.mutate(async () => {
                await api.post(`${base}/upload?path=${encodeURIComponent(dir)}`, data);
                toast.success(`Uploaded ${picked.length} file${picked.length === 1 ? "" : "s"}`);
              });
            }}
          />
        </div>
      </div>

      {list.isPending ? (
        <LoadingBlock />
      ) : list.isError ? (
        <div className="p-4"><ErrorBlock error={list.error} onRetry={() => void list.refetch()} /></div>
      ) : list.data.length === 0 ? (
        <p className="p-10 text-center text-sm text-muted-foreground">{query ? `Nothing matches "${query}".` : "This folder is empty."}</p>
      ) : (
        <ul>
          {list.data.map((entry) => (
            <li key={entry.path} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b px-4 py-2 last:border-0 hover:bg-accent/40">
              <button aria-label={query ? entry.path : entry.name} className="flex min-w-0 items-center gap-3 text-left text-sm" onClick={() => void open(entry)}>
                {entry.path === "server-icon.png" && !entry.dir ? <ServerIcon server={server} className="size-6" /> : entry.dir ? <Folder className="size-4 shrink-0 text-primary" /> : <FileIcon className="size-4 shrink-0 text-muted-foreground" />}
                <span className="truncate">{query ? entry.path : entry.name}</span>
              </button>
              <div className="flex shrink-0 items-center gap-4 text-xs text-muted-foreground">
                <span className="tabular hidden w-20 text-right sm:block">{entry.dir ? "—" : formatBytes(entry.size)}</span>
                <span className="hidden w-20 text-right md:block">{timeAgo(entry.modifiedAt)}</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${entry.name}`}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => { setName(entry.name); setPrompt({ kind: "rename", entry }); }}>
                      <Pencil /> Rename
                    </DropdownMenuItem>
                    {!entry.dir ? (
                      <DropdownMenuItem onSelect={() => download(entry)}>
                        <Download /> Download
                      </DropdownMenuItem>
                    ) : null}
                    {/\.zip$/i.test(entry.name) ? (
                      <DropdownMenuItem onSelect={() => run.mutate(async () => { await api.post(`${base}/unzip`, { path: entry.path }); toast.success("Archive extracted"); })}>
                        <PackageOpen /> Extract here
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => {
                        if (window.confirm(`Delete ${entry.name}? This can't be undone.`)) run.mutate(() => api.post(`${base}/delete`, { paths: [entry.path] }));
                      }}
                    >
                      <Trash2 /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={prompt !== null} onOpenChange={(o) => { if (!o) { setPrompt(null); setName(""); } }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{prompt?.kind === "rename" ? "Rename" : prompt?.kind === "folder" ? "New folder" : "New file"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); submitPrompt(); }}>
            <Input autoFocus aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder={prompt?.kind === "folder" ? "folder-name" : "file.txt"} />
            <DialogFooter className="mt-4">
              <Button type="submit" disabled={!name.trim() || name.includes("/")}>Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={editing !== null} onOpenChange={(o) => { if (!o) setEditing(null); }}>
        <DialogContent className="w-[calc(100%_-_2rem)] max-w-5xl sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle className="truncate font-mono text-sm">{editing?.path}</DialogTitle>
            <DialogDescription>Syntax highlighting, line numbers and find. Press Ctrl/⌘+S to save.</DialogDescription>
          </DialogHeader>
          <div className="min-w-0 overflow-hidden rounded-lg border bg-background">
            <ClientOnly fallback={<LoadingBlock label="Loading editor…" />}>
              <Suspense fallback={<LoadingBlock label="Loading editor…" />}>
                {editing ? <FileCodeEditor path={editing.path} value={editing.content} onChange={(content) => setEditing((prev) => prev ? { ...prev, content } : prev)} onSave={saveFile} readOnly={run.isPending} /> : null}
              </Suspense>
            </ClientOnly>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
            <Button
              disabled={run.isPending}
              onClick={() => saveFile()}
            >
              Save file
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={preview !== null} onOpenChange={(o) => { if (!o) setPreview(null); }}>
        <DialogContent className="w-[calc(100%_-_2rem)] max-w-4xl sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle className="truncate pr-6 font-mono text-sm">{preview?.name}</DialogTitle>
            <DialogDescription className="truncate">{preview?.path} · {formatBytes(preview?.size ?? 0)}</DialogDescription>
          </DialogHeader>
          {preview ? <FileImagePreview key={preview.path} serverId={server.id} path={preview.path} /> : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPreview(null)}>Close preview</Button>
            <Button onClick={() => { if (preview) download(preview); }}><Download /> Download</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
