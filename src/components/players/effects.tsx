import { useState } from "react";

import { EmptyState, Section } from "@/components/common";
import { Confirm } from "@/components/confirm";
import { Bottle, Plus, Trash2, X } from "@/components/icons";
import type { PlayerAct } from "@/components/players/use-player";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { PlayerDetail } from "@/lib/api/types";
import { EFFECTS, effectInfo, formatTicks, roman } from "@/lib/players";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Potion effects on one player: what is active, and adding or removing them. */
export function EffectsSection({ player, act }: { player: PlayerDetail; act: PlayerAct }) {
  const [effect, setEffect] = useState("speed");
  const [level, setLevel] = useState("1");
  const [seconds, setSeconds] = useState("60");
  const [forever, setForever] = useState(false);
  const off = !player.online || act.isPending;
  const lv = Number(level);
  const secs = Number(seconds);
  const valid = Number.isInteger(lv) && lv >= 1 && lv <= 256 && (forever || (Number.isInteger(secs) && secs >= 1 && secs <= 1000000));
  const name = player.name;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Section
        title="Active effects"
        description={player.savedAt ? `Time left as of the server's last save, ${timeAgo(player.savedAt)}` : "Not saved by the server yet"}
        actions={
          player.effects.length > 0 ? (
            <Confirm
              trigger={<Button variant="outline" size="sm" disabled={off}><Trash2 /> Remove all</Button>}
              title={`Remove every effect from ${name}?`}
              description="All active potion effects end now, including god mode if it is on."
              confirmLabel="Remove all"
              onConfirm={() => act.mutate({ action: "effect-clear", done: `Removed all effects from ${name}` })}
            />
          ) : null
        }
      >
        {player.effects.length === 0 ? (
          <EmptyState icon={Bottle} title="No active effects" description={player.online ? "Add one with the form beside this list." : `${name} had no effects when they last left.`} />
        ) : (
          <ul>
            {player.effects.map((e) => {
              const info = effectInfo(e.id);
              return (
                <li key={e.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b py-2.5 first:pt-0 last:border-0 last:pb-0">
                  <span className={cn("flex size-9 items-center justify-center rounded-lg", info.good ? "bg-primary/12 text-primary" : "bg-destructive/12 text-destructive")}><Bottle className="size-4" /></span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{info.label} {roman(e.amplifier + 1)}</p>
                    <p className="tabular text-xs text-muted-foreground">{e.duration < 0 ? "Never ends" : `${formatTicks(e.duration)} left`}</p>
                  </div>
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${info.label}`} disabled={off} onClick={() => act.mutate({ action: "effect-remove", params: { effect: e.id }, done: `Removed ${info.label} from ${name}` })}>
                    <X />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Add an effect">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const info = effectInfo(effect);
            act.mutate({
              action: "effect-add",
              params: forever ? { effect, amplifier: lv - 1, infinite: true } : { effect, amplifier: lv - 1, seconds: secs },
              done: `Gave ${name} ${info.label} ${roman(lv)}`,
            });
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor="effect-kind" className="text-sm font-medium">Effect</label>
            <Select value={effect} onValueChange={setEffect}>
              <SelectTrigger id="effect-kind"><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-72">{EFFECTS.map((e) => <SelectItem key={e.id} value={e.id}>{e.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="effect-level" className="text-sm font-medium">Level</label>
              <Input id="effect-level" type="number" min={1} max={256} value={level} onChange={(e) => setLevel(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="effect-seconds" className="text-sm font-medium">Seconds</label>
              <Input id="effect-seconds" type="number" min={1} max={1000000} value={forever ? "" : seconds} placeholder={forever ? "Never ends" : ""} disabled={forever} onChange={(e) => setSeconds(e.target.value)} />
            </div>
          </div>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>Lasts until removed</span>
            <Switch checked={forever} onCheckedChange={setForever} aria-label="Lasts until removed" />
          </label>
          <Button type="submit" className="w-full" disabled={off || !valid}><Plus /> Add effect</Button>
          {!player.online ? <p className="text-xs text-muted-foreground">{name} is offline. Effects can be added once they are on the server.</p> : null}
        </form>
      </Section>
    </div>
  );
}
