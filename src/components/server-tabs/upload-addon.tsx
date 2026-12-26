import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Package, Upload } from "@/components/icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { uploadAddon, validateAddonFile } from "@/lib/addon-upload";
import { errorMessage } from "@/lib/api/client";
import type { AddonKind, InstalledAddon, Server } from "@/lib/api/types";
import { formatBytes } from "@/lib/format";

export function UploadAddon({ server, kind }: { server: Server; kind: AddonKind }) {
  const qc = useQueryClient();
  const picker = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const noun = kind === "plugin" ? "plugin" : "mod";
  const mutation = useMutation({
    mutationFn: ({ file, overwrite }: { file: File; overwrite: boolean }) => uploadAddon(server.id, kind, file, overwrite),
    onSuccess: (result) => {
      toast.success(`Uploaded ${result.uploaded.join(", ")}. Restart the server to load it.`);
      void qc.invalidateQueries({ queryKey: ["addons", server.id, kind] });
      void qc.invalidateQueries({ queryKey: ["addon-updates", server.id, kind] });
      void qc.invalidateQueries({ queryKey: ["files", server.id] });
      void qc.invalidateQueries({ queryKey: ["map-status", server.id] });
      setOpen(false); setFile(null); setError("");
    },
    onError: (e) => { setError(errorMessage(e)); void qc.invalidateQueries({ queryKey: ["addons", server.id, kind] }); },
  });
  return <>
    <Button size="sm" variant="outline" onClick={() => { setOpen(true); setError(""); }}> <Upload /> Upload {noun}</Button>
    <Dialog open={open} onOpenChange={(value) => { if (!mutation.isPending) { setOpen(value); if (!value) { setFile(null); setError(""); } } }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Upload {noun}</DialogTitle><DialogDescription>Choose a JAR file to place directly in this server’s {noun}s folder. Only upload files from authors you trust. Restart the server after uploading.</DialogDescription></DialogHeader>
        <input ref={picker} type="file" accept=".jar" aria-label={`Choose ${noun} JAR`} className="hidden" disabled={mutation.isPending} onChange={(e) => {
          const next = e.target.files?.[0]; e.target.value = "";
          if (!next) return;
          try { validateAddonFile(next); setFile(next); setError(""); } catch (err) { setFile(null); setError(errorMessage(err)); }
        }} />
        <div className="rounded-lg border border-dashed bg-surface p-5 text-center">
          <Package className="mx-auto mb-3 size-8 text-primary" />
          {file ? <><p className="break-all text-sm font-medium">{file.name}</p><p className="mt-1 text-xs text-muted-foreground">{formatBytes(file.size)}</p></> : <p className="text-sm text-muted-foreground">JAR files only · up to 256 MB</p>}
          <Button className="mt-4" variant="outline" size="sm" disabled={mutation.isPending} onClick={() => picker.current?.click()}>{file ? "Change file" : "Choose JAR"}</Button>
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter>
          <Button variant="ghost" disabled={mutation.isPending} onClick={() => { setOpen(false); setFile(null); setError(""); }}>Cancel</Button>
          <Button disabled={!file || mutation.isPending} onClick={() => {
            if (!file) return;
            const installed = qc.getQueryData<InstalledAddon[]>(["addons", server.id, kind]) ?? [];
            const exists = installed.some((item) => item.file === file.name);
            if (exists && !window.confirm(`Replace ${file.name}? The existing JAR will be replaced. Its settings are kept.`)) return;
            mutation.mutate({ file, overwrite: exists });
          }}>{mutation.isPending ? <Loader2 className="animate-spin" /> : <Upload />}{mutation.isPending ? "Uploading…" : "Upload JAR"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
