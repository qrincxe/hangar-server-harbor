import { useState } from "react";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";

import { Section } from "@/components/common";
import { Confirm } from "@/components/confirm";
import type { SolarIcon } from "@/components/icons";
import { Drumstick, Feather, Heart, MapPin, ShieldStar, Skull, Snowflake, Star, Trash2 } from "@/components/icons";
import type { PlayerAct } from "@/components/players/use-player";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api/client";
import type { PlayerDetail, Roster } from "@/lib/api/types";
import { GAMEMODES, PREF_MY_PLAYER } from "@/lib/players";
import { usePref } from "@/lib/prefs";

function ToggleRow({ icon: Icon, title, description, on, disabled, label, onChange }: {
  icon: SolarIcon; title: string; description: ReactNode; on: boolean; disabled: boolean; label: string; onChange: (on: boolean) => void;
}) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b py-3 first:pt-0 last:border-0 last:pb-0">
      <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary"><Icon className="size-4" /></span>
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch aria-label={label} checked={on} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

/** Every in-game action for one player. All of them need the player to be online. */
export function ActionsSection({ serverId, player, act }: { serverId: string; player: PlayerDetail; act: PlayerAct }) {
  const roster = useQuery({ queryKey: ["roster", serverId], queryFn: () => api.get<Roster>(`/servers/${serverId}/roster`), refetchInterval: 10000 });
  const [saved, setSaved] = usePref(PREF_MY_PLAYER);
  const [health, setHealth] = useState("");
  const [xp, setXp] = useState("5");
  const [unit, setUnit] = useState<"levels" | "points">("levels");
  const others = (roster.data?.players ?? []).filter((p) => p.online && p.uuid !== player.uuid).map((p) => p.name);
  const me = saved && others.includes(saved) ? saved : "";
  const off = !player.online || act.isPending;
  const max = player.maxHealth ?? 20;
  const hp = Number(health);
  const amount = Number(xp);
  const name = player.name;

  return (
    <div className="space-y-4">
      {!player.online ? (
        <p className="rounded-xl border bg-surface px-4 py-3 text-sm text-muted-foreground">
          {name} is offline. These actions are carried out by the running game, so they work once {name} is on the server.
        </p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Teleport" description="Uses your own Minecraft player, so you need to be on the server too.">
          {others.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody else is online. Join the server with your Minecraft account, then pick yourself here.</p>
          ) : (
            <div className="space-y-3">
              <Select value={me} onValueChange={setSaved}>
                <SelectTrigger aria-label="Your Minecraft player"><SelectValue placeholder="Which online player is you?" /></SelectTrigger>
                <SelectContent>{others.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
              </Select>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" disabled={off || !me} onClick={() => act.mutate({ action: "tp-to", params: { admin: me }, done: `Teleported ${me} to ${name}` })}>
                  <MapPin /> Teleport me to {name}
                </Button>
                <Button variant="outline" disabled={off || !me} onClick={() => act.mutate({ action: "tp-here", params: { admin: me }, done: `Teleported ${name} to ${me}` })}>
                  <MapPin /> Bring {name} to me
                </Button>
              </div>
            </div>
          )}
        </Section>

        <Section title="Health and hunger">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={off} onClick={() => act.mutate({ action: "heal", done: `Healed ${name}` })}><Heart /> Heal</Button>
            <Button variant="outline" disabled={off} onClick={() => act.mutate({ action: "feed", done: `Fed ${name}` })}><Drumstick /> Feed</Button>
          </div>
          <form
            className="mt-4 flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              act.mutate({ action: "health", params: { value: hp }, done: `Set ${name}'s health to ${hp}` });
            }}
          >
            <label htmlFor="set-health" className="text-sm">Set health</label>
            <Input id="set-health" type="number" min={1} max={max} step={1} placeholder={`1 to ${max}`} className="h-9 w-28" value={health} onChange={(e) => setHealth(e.target.value)} disabled={off || !player.capabilities.health} />
            <Button type="submit" variant="outline" disabled={off || !player.capabilities.health || !Number.isInteger(hp) || hp < 1 || hp > max}>Set</Button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">
            {player.capabilities.health ? "2 health is one heart. Setting it takes about a second: the player is healed, then brought down to the number." : "Setting an exact health needs Minecraft 1.19.4 or newer."}
          </p>
          <p className="mt-3 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Set hunger:</span> Minecraft has no command for an exact hunger level, so the panel can only fill it with Feed.
          </p>
        </Section>

        <Section title="Abilities">
          <ToggleRow
            icon={Snowflake} title="Freeze" label="Freeze player" on={player.frozen} disabled={off}
            description="Stops the player walking and jumping until unfrozen."
            onChange={(on) => act.mutate({ action: on ? "freeze" : "unfreeze", done: on ? `Froze ${name}` : `Unfroze ${name}` })}
          />
          <ToggleRow
            icon={ShieldStar} title="God mode" label="God mode" on={player.god} disabled={off}
            description="Blocks all damage except the void, starving and the Kill action."
            onChange={(on) => act.mutate({ action: on ? "god-on" : "god-off", done: on ? `God mode on for ${name}` : `God mode off for ${name}` })}
          />
          <ToggleRow
            icon={Feather} title="Flight" label="Flight" on={player.fly} disabled={off || !player.capabilities.flight}
            description={player.capabilities.flight ? "Lets the player fly in survival, through EssentialsX." : "Minecraft has no command for this. Install the EssentialsX plugin and restart the server to switch flight from here."}
            onChange={(on) => act.mutate({ action: on ? "fly-on" : "fly-off", done: on ? `${name} can fly` : `${name} can no longer fly` })}
          />
        </Section>

        <Section title="Game mode">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Game mode">
            {GAMEMODES.map((g) => (
              <Button
                key={g.id} variant={player.gamemode === g.id ? "default" : "outline"} aria-pressed={player.gamemode === g.id}
                disabled={off || player.gamemode === g.id}
                onClick={() => act.mutate({ action: "gamemode", params: { mode: g.id }, done: `${name} is now in ${g.label}` })}
              >
                {g.label}
              </Button>
            ))}
          </div>
        </Section>

        <Section title="Give experience">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              act.mutate({ action: "xp", params: { value: amount, unit }, done: `Gave ${name} ${amount} ${unit === "levels" ? "levels" : "XP"}` });
            }}
          >
            <Input aria-label="Amount of experience" type="number" min={1} max={1000000} className="h-9 w-28" value={xp} onChange={(e) => setXp(e.target.value)} disabled={off} />
            <Select value={unit} onValueChange={(v) => setUnit(v === "points" ? "points" : "levels")}>
              <SelectTrigger aria-label="Experience unit" className="h-9 w-32"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="levels">Levels</SelectItem><SelectItem value="points">XP points</SelectItem></SelectContent>
            </Select>
            <Button type="submit" variant="outline" disabled={off || !Number.isInteger(amount) || amount < 1 || amount > 1000000}><Star /> Give</Button>
          </form>
        </Section>

        <Section title="Danger zone" description="These can't be undone, so each asks you to confirm.">
          <div className="flex flex-wrap gap-2">
            <Confirm
              trigger={<Button variant="outline" className="text-destructive" disabled={off}><Skull /> Kill player</Button>}
              title={`Kill ${name}?`}
              description="They die where they stand and drop their items, unless the world keeps inventories on death."
              confirmLabel="Kill player" destructive
              onConfirm={() => act.mutate({ action: "kill", done: `Killed ${name}` })}
            />
            <Confirm
              trigger={<Button variant="outline" className="text-destructive" disabled={off}><Trash2 /> Clear inventory</Button>}
              title={`Clear ${name}'s inventory?`}
              description="Every item they carry and wear is deleted, including armor and the offhand. Their Ender Chest is not touched. This can't be undone."
              confirmLabel="Clear inventory" destructive
              onConfirm={() => act.mutate({ action: "clear", done: `Cleared ${name}'s inventory` })}
            />
          </div>
        </Section>
      </div>
    </div>
  );
}
