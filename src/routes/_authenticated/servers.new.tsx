import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, Loader2, Rocket } from "@/components/icons";
import { toast } from "sonner";

import { ErrorBlock, LoadingBlock, PageHeader } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api/client";
import { SOFTWARE, type CreateServerInput, type NodeInfo, type Server, type Software, type VersionList } from "@/lib/api/types";
import { SOFTWARE_INFO, formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ServerIconPicker, type SelectedIcon } from "@/components/server-icon-picker";
import { uploadServerIcon } from "@/lib/server-icon";
import { randomSeed, seedError } from "@/lib/worlds";

export const Route = createFileRoute("/_authenticated/servers/new")({
  head: () => ({
    meta: [
      { title: "Create server — MinePanel" },
      { name: "description", content: "Create a new Minecraft server in a few guided steps." },
      { property: "og:title", content: "Create server — MinePanel" },
      { property: "og:description", content: "Create a new Minecraft server in a few guided steps." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NewServerPage,
});

const STEPS = ["General", "Software", "Version", "Resources", "Game settings", "Review"] as const;

interface Form {
  name: string;
  description: string;
  nodeId: string;
  software: Software;
  version: string;
  ramMb: number;
  cpuLimit: number;
  diskGb: number;
  autoPort: boolean;
  port: string;
  maxPlayers: number;
  motd: string;
  seed: string;
  gamemode: string;
  difficulty: string;
  pvp: boolean;
  onlineMode: boolean;
  viewDistance: number;
  simulationDistance: number;
  whitelist: boolean;
  acceptEula: boolean;
}

function Field({ label, hint, children }: { label: string; hint?: string | undefined; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border bg-surface px-4 py-3">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function NewServerPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [icon, setIcon] = useState<SelectedIcon | null>(null);
  const [form, setForm] = useState<Form>({
    name: "",
    description: "",
    nodeId: "",
    software: "paper",
    version: "",
    ramMb: 2048,
    cpuLimit: 200,
    diskGb: 10,
    autoPort: true,
    port: "25565",
    maxPlayers: 20,
    motd: "A Minecraft Server",
    seed: "",
    gamemode: "survival",
    difficulty: "normal",
    pvp: true,
    onlineMode: true,
    viewDistance: 10,
    simulationDistance: 10,
    whitelist: false,
    acceptEula: false,
  });
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  const nodes = useQuery({ queryKey: ["nodes"], queryFn: () => api.get<NodeInfo[]>("/nodes") });
  const versions = useQuery({
    queryKey: ["versions", form.software],
    queryFn: () => api.get<VersionList>(`/versions?software=${form.software}`),
    staleTime: 600000,
  });

  const usable = (nodes.data ?? []).filter((n) => n.online && !n.maintenance);
  const node = usable.find((n) => n.id === form.nodeId) ?? usable[0];
  const version = form.version || versions.data?.recommended || "";
  const java = versions.data?.versions.find((v) => v.id === version)?.java ?? "";
  const maxRam = node ? Math.max(1024, Math.floor(node.memTotal / 1024 / 1024 / 512) * 512) : 16384;
  const portNumber = Number.parseInt(form.port, 10);
  const portValid = form.autoPort || (portNumber >= 1024 && portNumber <= 65535);
  const seedProblem = seedError(form.seed);

  const create = useMutation({
    mutationFn: () => {
      if (seedProblem) throw new Error(seedProblem);
      const input: CreateServerInput = {
        name: form.name.trim(),
        description: form.description.trim(),
        nodeId: node?.id ?? "",
        software: form.software,
        version,
        ramMb: form.ramMb,
        cpuLimit: form.cpuLimit,
        diskMb: form.diskGb * 1024,
        port: form.autoPort ? null : portNumber,
        maxPlayers: form.maxPlayers,
        acceptEula: form.acceptEula,
        properties: {
          motd: form.motd,
          "level-seed": form.seed,
          gamemode: form.gamemode,
          difficulty: form.difficulty,
          pvp: String(form.pvp),
          "online-mode": String(form.onlineMode),
          "view-distance": String(form.viewDistance),
          "simulation-distance": String(form.simulationDistance),
          "white-list": String(form.whitelist),
          "max-players": String(form.maxPlayers),
        },
      };
      return api.post<Server>("/servers", input);
    },
    onSuccess: async (server) => {
      toast.success("Server created. Installation has started.");
      if (icon) {
        try {
          await uploadServerIcon(server.id, icon.file);
          toast.success("Server icon saved as server-icon.png.");
        } catch (error) {
          toast.error(`Server created, but its icon wasn't saved: ${errorMessage(error)}. Upload it from Overview; don't create the server again.`);
        }
      }
      await qc.invalidateQueries({ queryKey: ["servers"] });
      await navigate({ to: "/servers/$serverId", params: { serverId: server.id } });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const stepValid = [
    form.name.trim().length >= 2 && !!node,
    true,
    version !== "",
    portValid && form.ramMb >= 1024,
    !seedProblem,
    form.acceptEula && !seedProblem,
  ];

  if (nodes.isPending) return <LoadingBlock />;
  if (nodes.isError) return <ErrorBlock error={nodes.error} onRetry={() => void nodes.refetch()} />;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Create server" description="MinePanel downloads the server files and the right Java version for you." />

      <ol className="mb-6 grid grid-cols-6 gap-2">
        {STEPS.map((label, i) => (
          <li key={label}>
            <button
              type="button"
              disabled={i > step}
              onClick={() => setStep(i)}
              className="w-full text-left disabled:cursor-default"
              aria-current={i === step ? "step" : undefined}
            >
              <span className={cn("block h-1 rounded-full transition-colors duration-500", i <= step ? "bg-primary" : "bg-muted")} />
              <span className={cn("mt-2 hidden text-xs sm:block", i === step ? "font-medium text-foreground" : "text-muted-foreground")}>
                {i + 1}. {label}
              </span>
            </button>
          </li>
        ))}
      </ol>

      <div className="panel enter p-6 [animation-delay:80ms]">
        <h2 className="mb-5 text-base font-medium">
          Step {step + 1} of {STEPS.length} · {STEPS[step]}
        </h2>

        {step === 0 ? (
          <div className="enter-slide space-y-5">
            <ServerIconPicker value={icon} onChange={setIcon} software={form.software} />
            <Field label="Server name">
              <Input autoFocus maxLength={48} placeholder="Survival SMP" value={form.name} onChange={(e) => set("name", e.target.value)} />
            </Field>
            <Field label="Description" hint="Optional. Only shown inside the panel.">
              <Textarea rows={2} maxLength={200} value={form.description} onChange={(e) => set("description", e.target.value)} />
            </Field>
            <Field label="Node" hint="The machine this server will run on.">
              {usable.length === 0 ? (
                <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  No node is online right now. Check the Nodes page.
                </p>
              ) : (
                <Select value={node?.id ?? ""} onValueChange={(v) => set("nodeId", v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {usable.map((n) => (
                      <SelectItem key={n.id} value={n.id}>
                        {n.name} · {formatBytes(Math.max(0, n.memTotal - n.memUsed), 0)} memory free
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="enter-slide grid gap-3 sm:grid-cols-2">
            {SOFTWARE.map((s) => {
              const info = SOFTWARE_INFO[s];
              const selected = form.software === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, software: s, version: "" }))}
                  className={cn(
                    "rounded-lg border bg-surface p-4 text-left transition-colors hover:border-primary/50",
                    selected && "border-primary bg-primary/5",
                  )}
                  aria-pressed={selected}
                >
                  <span className="flex items-center justify-between">
                    <span className="text-sm font-medium">{info?.label}</span>
                    <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">
                      {info?.kind === "none" ? "No add-ons" : info?.kind === "mods" ? "Mods" : "Plugins"}
                    </span>
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">{info?.blurb}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {step === 2 ? (
          versions.isPending ? (
            <LoadingBlock label="Fetching available versions…" />
          ) : versions.isError ? (
            <ErrorBlock error={versions.error} onRetry={() => void versions.refetch()} />
          ) : (
            <div className="space-y-5">
              <Field label="Minecraft version" hint={`Versions available for ${SOFTWARE_INFO[form.software]?.label}.`}>
                <Select value={version} onValueChange={(v) => set("version", v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    {versions.data.versions.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {v.id}
                        {v.id === versions.data.recommended ? " · Recommended" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <div className="flex items-center gap-2 rounded-lg border bg-surface px-4 py-3 text-sm">
                <Check className="size-4 text-primary" />
                Runs on Java {java}. MinePanel installs it automatically inside the server's container.
              </div>
            </div>
          )
        ) : null}

        {step === 3 ? (
          <div className="enter-slide space-y-6">
            <Field label={`Memory · ${formatBytes(form.ramMb * 1024 * 1024, 1)}`} hint={node ? `${node.name} has ${formatBytes(node.memTotal, 0)} in total.` : undefined}>
              <Slider min={1024} max={maxRam} step={512} value={[Math.min(form.ramMb, maxRam)]} onValueChange={(v) => set("ramMb", v[0] ?? 1024)} />
            </Field>
            <Field label={`CPU limit · ${(form.cpuLimit / 100).toFixed(1)} cores`} hint="The most processor time this server may use.">
              <Slider min={50} max={Math.max(100, (node?.cpuCores ?? 4) * 100)} step={50} value={[form.cpuLimit]} onValueChange={(v) => set("cpuLimit", v[0] ?? 100)} />
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Disk allowance (GB)" hint="You'll be warned when the server grows past this.">
                <Input type="number" min={1} max={2000} value={form.diskGb} onChange={(e) => set("diskGb", Math.max(1, Number(e.target.value) || 1))} />
              </Field>
              <Field label="Maximum players">
                <Input type="number" min={1} max={1000} value={form.maxPlayers} onChange={(e) => set("maxPlayers", Math.max(1, Number(e.target.value) || 1))} />
              </Field>
            </div>
            <Toggle label="Pick a port automatically" hint="Uses the first free port starting at 25565." checked={form.autoPort} onChange={(v) => set("autoPort", v)} />
            {!form.autoPort ? (
              <Field label="Port" hint="Between 1024 and 65535.">
                <Input type="number" value={form.port} onChange={(e) => set("port", e.target.value)} aria-invalid={!portValid} />
              </Field>
            ) : null}
          </div>
        ) : null}

        {step === 4 ? (
          <div className="enter-slide space-y-5">
            <Field label="World seed" hint="Optional. Enter a number or text seed, or leave it blank for a random world. Used when the world first generates.">
              <div className="flex gap-2">
                <Input aria-label="World seed" aria-invalid={!!seedProblem} aria-describedby={seedProblem ? "seed-error" : undefined} maxLength={64} placeholder="Random if left blank" value={form.seed} onChange={(e) => set("seed", e.target.value)} />
                <Button type="button" variant="outline" className="shrink-0" onClick={() => set("seed", randomSeed())}>Random seed</Button>
              </div>
              {seedProblem ? <p id="seed-error" role="alert" className="text-xs text-destructive">{seedProblem}</p> : null}
            </Field>
            <Field label="Message of the day" hint="Shown in the multiplayer server list.">
              <Input maxLength={59} value={form.motd} onChange={(e) => set("motd", e.target.value)} />
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Game mode">
                <Select value={form.gamemode} onValueChange={(v) => set("gamemode", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {["survival", "creative", "adventure", "spectator"].map((m) => (
                      <SelectItem key={m} value={m} className="capitalize">{m}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Difficulty">
                <Select value={form.difficulty} onValueChange={(v) => set("difficulty", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {["peaceful", "easy", "normal", "hard"].map((m) => (
                      <SelectItem key={m} value={m} className="capitalize">{m}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label={`View distance · ${form.viewDistance} chunks`}>
                <Slider min={3} max={32} step={1} value={[form.viewDistance]} onValueChange={(v) => set("viewDistance", v[0] ?? 10)} />
              </Field>
              <Field label={`Simulation distance · ${form.simulationDistance} chunks`}>
                <Slider min={3} max={32} step={1} value={[form.simulationDistance]} onValueChange={(v) => set("simulationDistance", v[0] ?? 10)} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Toggle label="PvP" hint="Players can damage each other." checked={form.pvp} onChange={(v) => set("pvp", v)} />
              <Toggle label="Online mode" hint="Only allow genuine Minecraft accounts." checked={form.onlineMode} onChange={(v) => set("onlineMode", v)} />
              <Toggle label="Whitelist" hint="Only listed players can join." checked={form.whitelist} onChange={(v) => set("whitelist", v)} />
            </div>
          </div>
        ) : null}

        {step === 5 ? (
          <div className="enter-slide space-y-5">
            <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
              {[
                ["Name", form.name],
                ["Server icon", icon ? "Custom · 64 × 64 PNG" : "Minecraft default"],
                ["Node", node?.name ?? "—"],
                ["Software", `${SOFTWARE_INFO[form.software]?.label} ${version}`],
                ["Java", java],
                ["Memory", formatBytes(form.ramMb * 1024 * 1024, 1)],
                ["CPU limit", `${(form.cpuLimit / 100).toFixed(1)} cores`],
                ["Disk allowance", `${form.diskGb} GB`],
                ["Port", form.autoPort ? "Automatic" : form.port],
                ["Players", String(form.maxPlayers)],
                ["Game mode", `${form.gamemode}, ${form.difficulty}`],
                ["World seed", form.seed || "Random"],
                ["Online mode", form.onlineMode ? "On" : "Off"],
                ["Whitelist", form.whitelist ? "On" : "Off"],
              ].map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-4 border-b pb-2">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="truncate font-medium capitalize">{v}</dd>
                </div>
              ))}
            </dl>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border bg-surface px-4 py-3 text-sm">
              <Checkbox className="mt-0.5" checked={form.acceptEula} onCheckedChange={(v) => set("acceptEula", v === true)} />
              <span>
                I accept the{" "}
                <a href="https://www.minecraft.net/eula" target="_blank" rel="noreferrer" className="text-primary underline underline-offset-4">
                  Minecraft End User License Agreement
                </a>
                . A server can't start without it.
              </span>
            </label>
          </div>
        ) : null}

        <div className="mt-8 flex items-center justify-between">
          <Button variant="ghost" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
            <ArrowLeft /> Back
          </Button>
          {step < STEPS.length - 1 ? (
            <Button disabled={!stepValid[step]} onClick={() => setStep((s) => s + 1)}>
              Continue <ArrowRight />
            </Button>
          ) : (
            <Button disabled={!form.acceptEula || !!seedProblem || create.isPending} onClick={() => create.mutate()}>
              {create.isPending ? <Loader2 className="animate-spin" /> : <Rocket />} Create server
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
