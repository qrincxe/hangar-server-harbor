import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Save, Trash2 } from "@/components/icons";
import { toast } from "sonner";

import { Section } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api/client";
import type { Server, VersionList } from "@/lib/api/types";

const envToText = (env: Record<string, string>) => Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n");
function textToEnv(text: string): Record<string, string> | null {
  const env: Record<string, string> = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const i = line.indexOf("=");
    if (i <= 0 || !/^[A-Z_][A-Z0-9_]*$/.test(line.slice(0, i))) return null;
    env[line.slice(0, i)] = line.slice(i + 1);
  }
  return env;
}

export function SettingsTab({ server }: { server: Server }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [f, setF] = useState({
    name: server.name,
    description: server.description,
    version: server.version,
    java: server.java,
    ramMb: server.ramMb,
    cpuLimit: server.cpuLimit,
    diskGb: Math.round(server.diskMb / 1024),
    port: server.port,
    autoRestart: server.autoRestart,
    startOnBoot: server.startOnBoot,
    env: envToText(server.env),
  });
  const [confirmName, setConfirmName] = useState("");
  const versions = useQuery({ queryKey: ["versions", server.software], queryFn: () => api.get<VersionList>(`/versions?software=${server.software}`), staleTime: 600000 });
  const env = textToEnv(f.env);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  const save = useMutation({
    mutationFn: () =>
      api.patch(`/servers/${server.id}`, {
        name: f.name.trim(), description: f.description.trim(), version: f.version, java: f.java, ramMb: f.ramMb,
        cpuLimit: f.cpuLimit, diskMb: f.diskGb * 1024, port: f.port, autoRestart: f.autoRestart, startOnBoot: f.startOnBoot, env: env ?? {},
      }),
    onSuccess: () => {
      toast.success("Settings saved. Changes to resources, version or Java apply on the next restart.");
      void qc.invalidateQueries({ queryKey: ["servers"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/servers/${server.id}`),
    onSuccess: async () => {
      toast.success("Server deleted");
      await qc.invalidateQueries({ queryKey: ["servers"] });
      await navigate({ to: "/servers" });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const versionIds = versions.data?.versions.map((v) => v.id) ?? [];
  const options = versionIds.includes(f.version) ? versionIds : [f.version, ...versionIds];

  return (
    <div className="space-y-4">
      <Section title="General">
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="st-name">Name</Label>
            <Input id="st-name" maxLength={48} value={f.name} onChange={(e) => set("name", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="st-desc">Description</Label>
            <Input id="st-desc" maxLength={200} value={f.description} onChange={(e) => set("description", e.target.value)} />
          </div>
        </div>
      </Section>

      <Section title="Startup" description="Applied the next time the server restarts.">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1.5">
            <Label>Minecraft version</Label>
            <Select value={f.version} onValueChange={(v) => set("version", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-72">
                {options.map((v) => (
                  <SelectItem key={v} value={v}>{v}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Java version</Label>
            <Select value={f.java} onValueChange={(v) => set("java", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {["8", "11", "17", "21", "25"].map((v) => (
                  <SelectItem key={v} value={v}>Java {v}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="st-port">Port</Label>
            <Input id="st-port" type="number" min={1024} max={65535} value={f.port} onChange={(e) => set("port", Number(e.target.value) || 25565)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="st-ram">Memory (MB)</Label>
            <Input id="st-ram" type="number" min={1024} step={256} value={f.ramMb} onChange={(e) => set("ramMb", Number(e.target.value) || 1024)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="st-cpu">CPU limit (%)</Label>
            <Input id="st-cpu" type="number" min={25} step={25} value={f.cpuLimit} onChange={(e) => set("cpuLimit", Number(e.target.value) || 100)} />
            <p className="text-xs text-muted-foreground">100% equals one core.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="st-disk">Disk allowance (GB)</Label>
            <Input id="st-disk" type="number" min={1} value={f.diskGb} onChange={(e) => set("diskGb", Number(e.target.value) || 1)} />
          </div>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border bg-surface px-4 py-3">
            <span>
              <span className="block text-sm font-medium">Restart after a crash</span>
              <span className="block text-xs text-muted-foreground">Bring the server back automatically if it stops unexpectedly.</span>
            </span>
            <Switch checked={f.autoRestart} onCheckedChange={(v) => set("autoRestart", v)} />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border bg-surface px-4 py-3">
            <span>
              <span className="block text-sm font-medium">Start when the machine boots</span>
              <span className="block text-xs text-muted-foreground">Come back online after the VPS reboots.</span>
            </span>
            <Switch checked={f.startOnBoot} onCheckedChange={(v) => set("startOnBoot", v)} />
          </label>
        </div>
        <div className="mt-5 space-y-1.5">
          <Label htmlFor="st-env">Environment variables</Label>
          <Textarea id="st-env" rows={4} spellCheck={false} className="font-mono text-xs" placeholder={"JVM_OPTS=-XX:+UseG1GC\nTZ=Europe/Berlin"} value={f.env} onChange={(e) => set("env", e.target.value)} aria-invalid={env === null} />
          <p className={env === null ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>One NAME=value per line, names in capitals.</p>
        </div>
        <div className="mt-5 flex justify-end">
          <Button disabled={save.isPending || env === null || f.name.trim().length < 2} onClick={() => save.mutate()}>
            {save.isPending ? <Loader2 className="animate-spin" /> : <Save />} Save settings
          </Button>
        </div>
      </Section>

      <section className="rounded-xl border border-destructive/30 p-5">
        <h2 className="text-sm font-medium text-destructive">Delete server</h2>
        <p className="mt-1 text-sm text-muted-foreground">Removes the server and its world files from the node. Existing backups are kept on the node.</p>
        <Dialog onOpenChange={() => setConfirmName("")}>
          <DialogTrigger asChild>
            <Button variant="destructive" size="sm" className="mt-4">
              <Trash2 /> Delete this server
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Delete {server.name}?</DialogTitle>
              <DialogDescription>This can't be undone. Type the server name to confirm.</DialogDescription>
            </DialogHeader>
            <Input aria-label="Server name" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={server.name} />
            <DialogFooter>
              <Button variant="destructive" disabled={confirmName !== server.name || remove.isPending} onClick={() => remove.mutate()}>
                {remove.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete permanently
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </section>
    </div>
  );
}
