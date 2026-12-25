import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Plus, Trash2 } from "@/components/icons";
import { toast } from "sonner";

import { EmptyState, ErrorBlock, LoadingBlock, Section } from "@/components/common";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/api/client";
import type { Schedule, ScheduleAction, Server } from "@/lib/api/types";
import { buildCron, describeCron, isValidCron, type Frequency } from "@/lib/cron";
import { timeAgo } from "@/lib/format";

const ACTIONS: Record<ScheduleAction, string> = {
  restart: "Restart the server",
  backup: "Create a backup",
  command: "Run a console command",
  start: "Start the server",
  stop: "Stop the server",
};
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function SchedulesTab({ server }: { server: Server }) {
  const qc = useQueryClient();
  const path = `/servers/${server.id}/schedules`;
  const schedules = useQuery({ queryKey: ["schedules", server.id], queryFn: () => api.get<Schedule[]>(path) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["schedules", server.id] });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [action, setAction] = useState<ScheduleAction>("restart");
  const [payload, setPayload] = useState("");
  const [frequency, setFrequency] = useState<Frequency>("daily");
  const [time, setTime] = useState("04:00");
  const [weekday, setWeekday] = useState(0);
  const [custom, setCustom] = useState("*/30 * * * *");
  const [keep, setKeep] = useState(7);
  const cron = buildCron(frequency, time, weekday, custom);

  const change = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => void refresh(),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const valid = name.trim() !== "" && isValidCron(cron) && (action !== "command" || payload.trim() !== "");

  return (
    <Section
      title="Schedules"
      description="Automatic restarts, backups and commands. Times use the panel server's clock."
      actions={
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus /> New schedule
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>New schedule</DialogTitle>
              <DialogDescription>Choose what should happen and when.</DialogDescription>
            </DialogHeader>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                change.mutate(async () => {
                  await api.post(path, { name: name.trim(), action, payload: action === "command" ? payload.trim() : "", cron, keep: action === "backup" ? keep : 0, enabled: true });
                  toast.success("Schedule added");
                  setOpen(false);
                  setName("");
                  setPayload("");
                });
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="sc-name">Name</Label>
                <Input id="sc-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nightly backup" />
              </div>
              <div className="space-y-1.5">
                <Label>What to do</Label>
                <Select value={action} onValueChange={(v) => setAction(v as ScheduleAction)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(ACTIONS).map(([k, v]) => (
                      <SelectItem key={k} value={k}>{v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {action === "command" ? (
                <div className="space-y-1.5">
                  <Label htmlFor="sc-cmd">Command</Label>
                  <Input id="sc-cmd" className="font-mono" value={payload} onChange={(e) => setPayload(e.target.value)} placeholder="say Restarting in 5 minutes" />
                </div>
              ) : null}
              {action === "backup" ? (
                <div className="space-y-1.5">
                  <Label htmlFor="sc-keep">Backups to keep</Label>
                  <Input id="sc-keep" type="number" min={1} max={100} value={keep} onChange={(e) => setKeep(Math.max(1, Number(e.target.value) || 1))} />
                  <p className="text-xs text-muted-foreground">Older backups are deleted automatically.</p>
                </div>
              ) : null}
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 space-y-1.5">
                  <Label>How often</Label>
                  <Select value={frequency} onValueChange={(v) => setFrequency(v as Frequency)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="hourly">Every hour</SelectItem>
                      <SelectItem value="every6">Every 6 hours</SelectItem>
                      <SelectItem value="daily">Every day</SelectItem>
                      <SelectItem value="weekly">Every week</SelectItem>
                      <SelectItem value="custom">Custom (cron)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {frequency === "weekly" ? (
                  <div className="space-y-1.5">
                    <Label>Day</Label>
                    <Select value={String(weekday)} onValueChange={(v) => setWeekday(Number(v))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {DAYS.map((d, i) => (
                          <SelectItem key={d} value={String(i)}>{d}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
                {frequency === "daily" || frequency === "weekly" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="sc-time">Time</Label>
                    <Input id="sc-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
                  </div>
                ) : null}
                {frequency === "custom" ? (
                  <div className="col-span-2 space-y-1.5">
                    <Label htmlFor="sc-cron">Cron expression</Label>
                    <Input id="sc-cron" className="font-mono" value={custom} onChange={(e) => setCustom(e.target.value)} aria-invalid={!isValidCron(custom)} />
                    <p className="text-xs text-muted-foreground">minute hour day-of-month month day-of-week</p>
                  </div>
                ) : null}
              </div>
              <DialogFooter>
                <Button type="submit" disabled={!valid || change.isPending}>Add schedule</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      }
    >
      {schedules.isPending ? (
        <LoadingBlock />
      ) : schedules.isError ? (
        <ErrorBlock error={schedules.error} onRetry={() => void schedules.refetch()} />
      ) : schedules.data.length === 0 ? (
        <EmptyState icon={CalendarClock} title="No schedules" description="Add a nightly backup or a daily restart to keep the server healthy." />
      ) : (
        <ul>
          {schedules.data.map((s) => (
            <li key={s.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b py-3 last:border-0">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{s.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {ACTIONS[s.action]}
                  {s.action === "command" ? `: ${s.payload}` : ""}
                  {s.action === "backup" && s.keep > 0 ? `, keep ${s.keep}` : ""} · {describeCron(s.cron)} · last run {timeAgo(s.lastRun)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Tip label={s.enabled ? "On: click to pause this schedule" : "Paused: click to turn it on"}><Switch aria-label={`Enable ${s.name}`} checked={s.enabled} onCheckedChange={(enabled) => change.mutate(() => api.patch(`${path}/${s.id}`, { enabled }))} /></Tip>
                <Button variant="ghost" size="icon-sm" className="text-destructive" aria-label={`Delete ${s.name}`} onClick={() => change.mutate(() => api.delete(`${path}/${s.id}`))}>
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
