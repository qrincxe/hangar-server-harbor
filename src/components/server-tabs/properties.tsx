import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Save } from "@/components/icons";
import { toast } from "sonner";

import { ErrorBlock, LoadingBlock } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/api/client";
import type { Server } from "@/lib/api/types";

const ENUMS: Record<string, string[]> = {
  gamemode: ["survival", "creative", "adventure", "spectator"],
  difficulty: ["peaceful", "easy", "normal", "hard"],
};
// Managed by MinePanel itself; editing them by hand would break the console or the address.
const LOCKED = new Set(["server-port", "query.port", "rcon.port", "rcon.password", "enable-rcon", "server-ip"]);
const label = (key: string) => key.replace(/[-.]/g, " ").replace(/^./, (c) => c.toUpperCase());

export function PropertiesTab({ server }: { server: Server }) {
  const qc = useQueryClient();
  const path = `/servers/${server.id}/properties`;
  const props = useQuery({ queryKey: ["properties", server.id], queryFn: () => api.get<Record<string, string>>(path) });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("");
  useEffect(() => {
    if (props.data) setDraft(props.data);
  }, [props.data]);

  const save = useMutation({
    mutationFn: () => api.put(path, draft),
    onSuccess: () => {
      toast.success("Properties saved. Restart the server to apply them.");
      void qc.invalidateQueries({ queryKey: ["properties", server.id] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (props.isPending) return <LoadingBlock />;
  if (props.isError) return <ErrorBlock error={props.error} onRetry={() => void props.refetch()} />;
  const keys = Object.keys(draft)
    .filter((k) => !LOCKED.has(k) && k.toLowerCase().includes(filter.toLowerCase()))
    .sort();
  const dirty = JSON.stringify(draft) !== JSON.stringify(props.data);

  if (Object.keys(draft).length === 0)
    return (
      <p className="rounded-xl border bg-surface px-4 py-8 text-center text-sm text-muted-foreground">
        server.properties doesn't exist yet. It is created the first time the server starts.
      </p>
    );

  return (
    <div className="panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <Input aria-label="Filter properties" placeholder="Filter properties…" className="h-8 max-w-xs" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <Button size="sm" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? <Loader2 className="animate-spin" /> : <Save />} Save changes
        </Button>
      </div>
      <div className="grid gap-x-10 px-5 md:grid-cols-2">
        {keys.map((key) => {
          const value = draft[key] ?? "";
          const set = (v: string) => setDraft((d) => ({ ...d, [key]: v }));
          const options = ENUMS[key];
          return (
            <div key={key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b py-3">
              <div className="min-w-0">
                <p className="truncate text-sm">{label(key)}</p>
                <p className="truncate font-mono text-[11px] text-muted-foreground">{key}</p>
              </div>
              {value === "true" || value === "false" ? (
                <Switch aria-label={label(key)} checked={value === "true"} onCheckedChange={(c) => set(String(c))} />
              ) : options ? (
                <Select value={value} onValueChange={set}>
                  <SelectTrigger className="h-8 w-36" aria-label={label(key)}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {options.map((o) => (
                      <SelectItem key={o} value={o} className="capitalize">{o}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input aria-label={label(key)} className="h-8 w-44" value={value} onChange={(e) => set(e.target.value)} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
