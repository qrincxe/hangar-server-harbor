import { useState } from "react";
import type { ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { EmptyState, ErrorBlock, LoadingBlock, Section } from "@/components/common";
import { Confirm } from "@/components/confirm";
import { AlertTriangle, Copy, Globe, Loader2, Plus, RotateCw, Shuffle, Trash2 } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/api/client";
import { WORLD_TYPES, type Server, type World, type WorldList, type WorldType } from "@/lib/api/types";
import { formatBytes, formatDateTime } from "@/lib/format";
import { WORLD_TYPE_INFO, randomSeed, seedError, worldNameError, worldTypeLabel } from "@/lib/worlds";
import { writeClipboard } from "@/lib/clipboard";

const DIMENSION_LABELS: Record<string, string> = { overworld: "Overworld", nether: "Nether", end: "The End" };

interface Generation {
  seed: string;
  levelType: WorldType;
  structures: boolean;
}
const freshGeneration = (): Generation => ({ seed: "", levelType: "normal", structures: true });

export function WorldsTab({ server }: { server: Server }) {
  const qc = useQueryClient();
  const path = `/servers/${server.id}/worlds`;
  const worlds = useQuery({ queryKey: ["worlds", server.id], queryFn: () => api.get<WorldList>(path) });
  const stopped = server.status === "stopped" || server.status === "crashed";
  const [creating, setCreating] = useState(false);
  const [regenerating, setRegenerating] = useState<World | null>(null);

  const run = useMutation({
    mutationFn: (v: { fn: () => Promise<WorldList>; done: string }) => v.fn(),
    onSuccess: (list, v) => {
      toast.success(v.done);
      qc.setQueryData(["worlds", server.id], list);
      setCreating(false);
      setRegenerating(null);
      for (const key of ["files", "properties", "backups", "map-status", "map-session"]) void qc.invalidateQueries({ queryKey: [key, server.id] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <>
      <Section
        title="Worlds"
        description="Every world in this server's folder. The server loads one at a time; the others stay saved until you switch to them."
        actions={
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus /> New world
          </Button>
        }
      >
        {!stopped && worlds.isSuccess ? (
          <p role="status" className="mb-4 flex items-start gap-2 rounded-lg border bg-surface px-3 py-2.5 text-xs text-muted-foreground">
            <AlertTriangle className="mt-px size-4 shrink-0 text-warning" />
            Stop the server to switch, regenerate or delete a world. You can still add a new one for later.
          </p>
        ) : null}
        {worlds.isPending ? (
          <LoadingBlock />
        ) : worlds.isError ? (
          <ErrorBlock error={worlds.error} onRetry={() => void worlds.refetch()} />
        ) : worlds.data.worlds.length === 0 ? (
          <EmptyState icon={Globe} title="No worlds yet" description="Start the server once, or create a world from a seed." />
        ) : (
          <ul className="stagger">
            {worlds.data.worlds.map((w) => (
              <li key={w.name} aria-label={`World ${w.name}`} className="border-b py-4 first:pt-0 last:border-0 last:pb-0">
                <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
                  <span className="pixel-tile grid size-9 shrink-0 place-items-center text-primary">
                    <Globe className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="min-w-0 truncate font-mono text-sm font-medium">{w.name}</p>
                      {w.active ? <Badge>Active</Badge> : null}
                      {!w.generated ? <Badge variant="outline">{w.active ? "Generates on next start" : "Not generated yet"}</Badge> : null}
                    </div>
                    <dl className="mt-2 grid gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-2">
                      <Fact label="Seed">
                        {w.seed ? (
                          <span className="inline-flex min-w-0 items-center gap-1">
                            <span className="truncate font-mono text-foreground">{w.seed}</span>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="size-6 shrink-0"
                              aria-label={`Copy seed of ${w.name}`}
                              onClick={() => {
                                const seed = w.seed ?? "";
                                writeClipboard(seed).then(
                                  () => toast.success("Seed copied"),
                                  () => toast.error("Couldn't copy the seed"),
                                );
                              }}
                            >
                              <Copy className="size-3.5" />
                            </Button>
                          </span>
                        ) : (
                          "Unknown"
                        )}
                      </Fact>
                      {worldTypeLabel(w.levelType) ? <Fact label="Type">{worldTypeLabel(w.levelType)}</Fact> : null}
                      {w.generated ? (
                        <>
                          <Fact label="Dimensions">{w.dimensions.map((d) => DIMENSION_LABELS[d] ?? d).join(", ")}</Fact>
                          <Fact label="Size">{formatBytes(w.size)}</Fact>
                          {w.modifiedAt ? <Fact label="Last saved">{formatDateTime(w.modifiedAt)}</Fact> : null}
                        </>
                      ) : null}
                    </dl>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {!w.active ? (
                        <Confirm
                          title={`Switch the server to ${w.name}?`}
                          description="The server loads this world the next time it starts. The world it uses now stays saved, and you can switch back at any time."
                          confirmLabel="Switch world"
                          onConfirm={() => run.mutate({ fn: () => api.post<WorldList>(`${path}/activate`, { name: w.name }), done: `${w.name} is now the active world. Start the server to play on it.` })}
                          trigger={
                            <Button variant="outline" size="sm" disabled={!stopped || run.isPending} aria-label={`Use ${w.name}`}>
                              <Globe /> Use this world
                            </Button>
                          }
                        />
                      ) : null}
                      <Button variant="outline" size="sm" disabled={!stopped || run.isPending} aria-label={`Regenerate ${w.name}`} onClick={() => setRegenerating(w)}>
                        <RotateCw /> Regenerate
                      </Button>
                      {!w.active ? (
                        <Confirm
                          destructive
                          title={`Delete ${w.name}?`}
                          description="This world, including its Nether and End, is removed permanently. Backups you made earlier are kept."
                          confirmLabel="Delete world"
                          onConfirm={() => run.mutate({ fn: () => api.delete<WorldList>(`${path}?name=${encodeURIComponent(w.name)}`), done: `Deleted ${w.name}` })}
                          trigger={
                            <Button variant="ghost" size="sm" className="text-destructive" disabled={!stopped || run.isPending} aria-label={`Delete ${w.name}`}>
                              <Trash2 /> Delete
                            </Button>
                          }
                        />
                      ) : null}
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <CreateWorldDialog
        open={creating}
        onOpenChange={setCreating}
        stopped={stopped}
        busy={run.isPending}
        onCreate={(input, activate) =>
          run.mutate({
            fn: () => api.post<WorldList>(path, { ...input, activate }),
            done: activate ? `Created ${input.name}. Start the server to generate it.` : `Created ${input.name}. Switch to it when you want to play on it.`,
          })
        }
      />
      <RegenerateDialog
        world={regenerating}
        onClose={() => setRegenerating(null)}
        busy={run.isPending}
        onRegenerate={(world, generation, backup) =>
          run.mutate({
            fn: () => api.post<WorldList>(`${path}/regenerate`, { name: world.name, ...generation, backup }),
            done: world.active ? `${world.name} was reset. Start the server to generate the new world.` : `${world.name} was reset. It generates when the server starts with it selected.`,
          })
        }
      />
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <dt className="shrink-0">{label}</dt>
      <dd className="min-w-0 truncate text-foreground">{children}</dd>
    </div>
  );
}

function GenerationFields({ idPrefix, value, onChange }: { idPrefix: string; value: Generation; onChange: (next: Generation) => void }) {
  const problem = seedError(value.seed);
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-seed`}>Seed</Label>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <Input
            id={`${idPrefix}-seed`}
            className="font-mono"
            placeholder="Leave empty for a random seed"
            maxLength={64}
            autoComplete="off"
            spellCheck={false}
            value={value.seed}
            aria-invalid={problem !== null}
            onChange={(e) => onChange({ ...value, seed: e.target.value })}
          />
          <Button type="button" variant="outline" size="icon" aria-label="Pick a random seed" onClick={() => onChange({ ...value, seed: randomSeed() })}>
            <Shuffle />
          </Button>
        </div>
        <p className={problem ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {problem ?? "Numbers or words both work. The same seed always builds the same terrain."}
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-type`}>World type</Label>
        <Select value={value.levelType} onValueChange={(v) => onChange({ ...value, levelType: v as WorldType })}>
          <SelectTrigger id={`${idPrefix}-type`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {WORLD_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {WORLD_TYPE_INFO[t].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">{WORLD_TYPE_INFO[value.levelType].blurb}</p>
      </div>
      <SwitchRow
        id={`${idPrefix}-structures`}
        label="Generate structures"
        hint="Villages, strongholds, temples and other buildings."
        checked={value.structures}
        onChange={(structures) => onChange({ ...value, structures })}
      />
    </>
  );
}

function SwitchRow({ id, label, hint, checked, disabled, onChange }: { id: string; label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border bg-surface px-3 py-2.5">
      <div className="min-w-0">
        <Label htmlFor={id}>{label}</Label>
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch id={id} checked={checked} disabled={disabled ?? false} onCheckedChange={onChange} />
    </div>
  );
}

function CreateWorldDialog({
  open,
  onOpenChange,
  stopped,
  busy,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stopped: boolean;
  busy: boolean;
  onCreate: (input: { name: string } & Generation, activate: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [generation, setGeneration] = useState(freshGeneration);
  const [activate, setActivate] = useState(true);
  const nameProblem = name === "" ? null : worldNameError(name);
  const valid = name !== "" && nameProblem === null && seedError(generation.seed) === null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setName("");
          setGeneration(freshGeneration());
          setActivate(true);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New world</DialogTitle>
          <DialogDescription>Minecraft builds the world the first time the server starts with it selected.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !busy) onCreate({ name, ...generation }, stopped && activate);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="world-name">World name</Label>
            <Input id="world-name" className="font-mono" placeholder="survival2" maxLength={32} autoComplete="off" spellCheck={false} value={name} aria-invalid={nameProblem !== null} onChange={(e) => setName(e.target.value)} />
            <p className={nameProblem ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{nameProblem ?? "This is also the name of its folder."}</p>
          </div>
          <GenerationFields idPrefix="world-new" value={generation} onChange={setGeneration} />
          <SwitchRow
            id="world-activate"
            label="Switch the server to this world"
            hint={stopped ? "The world you play on now stays saved." : "Stop the server first to switch worlds."}
            checked={stopped && activate}
            disabled={!stopped}
            onChange={setActivate}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Plus />} Create world
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RegenerateDialog({
  world,
  onClose,
  busy,
  onRegenerate,
}: {
  world: World | null;
  onClose: () => void;
  busy: boolean;
  onRegenerate: (world: World, generation: Generation, backup: boolean) => void;
}) {
  const [shown, setShown] = useState<World | null>(null);
  const [generation, setGeneration] = useState(freshGeneration);
  const [backup, setBackup] = useState(true);
  const [typed, setTyped] = useState("");
  if (world && world !== shown) {
    setShown(world);
    setGeneration(freshGeneration());
    setBackup(true);
    setTyped("");
  }
  const target = world ?? shown;
  const valid = target !== null && typed === target.name && seedError(generation.seed) === null;

  return (
    <Dialog open={world !== null} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Regenerate {target?.name}</DialogTitle>
          <DialogDescription>
            Everything built in this world, including its Nether and End, is erased and a new world is generated from the seed below.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (target && valid && !busy) onRegenerate(target, generation, backup);
          }}
        >
          <GenerationFields idPrefix="world-regen" value={generation} onChange={setGeneration} />
          <SwitchRow id="world-backup" label="Back up the server first" hint="Saves the whole server folder under Backups, so you can undo this." checked={backup} onChange={setBackup} />
          <div className="space-y-1.5">
            <Label htmlFor="world-confirm">
              Type <span className="font-mono">{target?.name}</span> to confirm
            </Label>
            <Input id="world-confirm" className="font-mono" autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={!valid || busy}>
              {busy ? <Loader2 className="animate-spin" /> : <RotateCw />} Erase and regenerate
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
