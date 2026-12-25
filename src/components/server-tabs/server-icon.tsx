import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ServerIconPicker, type SelectedIcon } from "@/components/server-icon-picker";
import { Button } from "@/components/ui/button";
import { api, errorMessage, LIVE } from "@/lib/api/client";
import type { FileEntry, Server } from "@/lib/api/types";
import { uploadServerIcon } from "@/lib/server-icon";

export function ServerIconUpload({ server }: { server: Server }) {
  const [icon, setIcon] = useState<SelectedIcon | null>(null);
  const qc = useQueryClient();
  const files = useQuery({ queryKey: ["files", server.id, "", ""], queryFn: () => api.get<FileEntry[]>(`/servers/${server.id}/files?path=`) });
  const saved = files.data?.some((f) => f.name === "server-icon.png" && !f.dir);
  const upload = useMutation({
    mutationFn: (selected: SelectedIcon) => uploadServerIcon(server.id, selected.file),
    onSuccess: async () => {
      toast.success(LIVE ? "Server icon saved. Restart the Minecraft server to apply it." : "Icon saved in this demo session only. Restart your real server after uploading.");
      setIcon(null);
      await qc.invalidateQueries({ queryKey: ["files", server.id] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return <section className="panel space-y-4 p-5" aria-label="Minecraft server icon">
    <div><h2 className="text-sm font-medium">Minecraft server icon</h2><p className="mt-1 text-xs text-muted-foreground">Shown in Minecraft’s multiplayer list. Saved as server-icon.png in your server’s main folder.</p></div>
    {saved ? <p className="text-xs text-primary">server-icon.png is already in your server folder. Uploading replaces it.</p> : null}
    <ServerIconPicker value={icon} onChange={setIcon} software={server.software} disabled={upload.isPending} />
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">Restart the server after changing its icon.</p><Button disabled={!icon || upload.isPending} onClick={() => { if (icon) upload.mutate(icon); }}>{upload.isPending ? "Uploading…" : "Save server icon"}</Button></div>
  </section>;
}