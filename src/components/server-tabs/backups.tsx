import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Download, History, Loader2, Plus, Trash2 } from "@/components/icons";
import { toast } from "sonner";

import { EmptyState, ErrorBlock, LoadingBlock, Section } from "@/components/common";
import { Confirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api/client";
import type { Backup, Server } from "@/lib/api/types";
import { formatBytes, formatDateTime } from "@/lib/format";

export function BackupsTab({ server }: { server: Server }) {
  const qc = useQueryClient();
  const path = `/servers/${server.id}/backups`;
  const backups = useQuery({ queryKey: ["backups", server.id], queryFn: () => api.get<Backup[]>(path) });
  const run = useMutation({
    mutationFn: (v: { fn: () => Promise<unknown>; done: string }) => v.fn(),
    onSuccess: (_d, v) => {
      toast.success(v.done);
      void qc.invalidateQueries({ queryKey: ["backups", server.id] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Section
      title="Backups"
      description="Full copies of the server folder, stored on its node. Add a schedule in the Schedules tab to make them automatically."
      actions={
        <Button size="sm" disabled={run.isPending} onClick={() => run.mutate({ fn: () => api.post(path), done: "Backup created" })}>
          {run.isPending ? <Loader2 className="animate-spin" /> : <Plus />} Create backup
        </Button>
      }
    >
      {backups.isPending ? (
        <LoadingBlock />
      ) : backups.isError ? (
        <ErrorBlock error={backups.error} onRetry={() => void backups.refetch()} />
      ) : backups.data.length === 0 ? (
        <EmptyState icon={Archive} title="No backups yet" description="Create one before making big changes such as updating plugins." />
      ) : (
        <ul>
          {backups.data.map((b) => (
            <li key={b.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b py-3 last:border-0">
              <div className="min-w-0">
                <p className="truncate font-mono text-sm">{b.name}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(b.createdAt)} · {formatBytes(b.size)}
                </p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Confirm
                  title="Restore this backup?"
                  description="The server is stopped and its current files are replaced with this backup. Anything newer than the backup is lost."
                  confirmLabel="Restore"
                  onConfirm={() => run.mutate({ fn: () => api.post(`${path}/restore`, { name: b.name }), done: "Backup restored. Start the server when you're ready." })}
                  trigger={
                    <Button variant="ghost" size="sm">
                      <History /> Restore
                    </Button>
                  }
                />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Download ${b.name}`}
                  onClick={() => {
                    const url = api.downloadUrl(`${path}/download?name=${encodeURIComponent(b.name)}`);
                    if (!url) toast.info("Downloads work once MinePanel is installed on your VPS.");
                    else window.location.assign(url);
                  }}
                >
                  <Download />
                </Button>
                <Confirm
                  destructive
                  title="Delete this backup?"
                  description="The backup file is removed permanently."
                  confirmLabel="Delete"
                  onConfirm={() => run.mutate({ fn: () => api.delete(`${path}?name=${encodeURIComponent(b.name)}`), done: "Backup deleted" })}
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label={`Delete ${b.name}`} className="text-destructive">
                      <Trash2 />
                    </Button>
                  }
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
