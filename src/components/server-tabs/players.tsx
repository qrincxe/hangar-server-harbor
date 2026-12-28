import { PlayerHead } from "@/components/pixel-art";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Gamepad2, LogOut, ShieldCheck, ShieldOff, UserCheck, UserPlus, UserX, Users } from "@/components/icons";
import { toast } from "sonner";

import { EmptyState, ErrorBlock, LoadingBlock, Section } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api/client";
import type { PlayerLists, Server } from "@/lib/api/types";

type Action = "kick" | "ban" | "pardon" | "op" | "deop" | "whitelist-add" | "whitelist-remove";

function AddForm({ label, onAdd, disabled }: { label: string; onAdd: (name: string) => void; disabled: boolean }) {
  const [name, setName] = useState("");
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onAdd(name.trim());
        setName("");
      }}
    >
      <Input aria-label={label} placeholder="Player name" className="h-8" pattern="[A-Za-z0-9_.]{2,32}" value={name} onChange={(e) => setName(e.target.value)} />
      <Button type="submit" size="sm" variant="outline" disabled={disabled || !name.trim()}>
        <UserPlus /> Add
      </Button>
    </form>
  );
}

export function PlayersTab({ server }: { server: Server }) {
  const qc = useQueryClient();
  const path = `/servers/${server.id}/players`;
  const running = server.status === "running";
  const players = useQuery({ queryKey: ["players", server.id], queryFn: () => api.get<PlayerLists>(path), refetchInterval: 8000 });
  const act = useMutation({
    mutationFn: (v: { action: Action; player: string }) => api.post(`${path}?name=${encodeURIComponent(v.player)}&do=${v.action}`, v),
    onSuccess: () => {
      toast.success("Done");
      void qc.invalidateQueries({ queryKey: ["players", server.id] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (players.isPending) return <LoadingBlock />;
  if (players.isError) return <ErrorBlock error={players.error} onRetry={() => void players.refetch()} />;
  const p = players.data;
  const isOp = (name: string) => p.ops.some((o) => o.name === name);
  const uuidOf = (name: string) => p.known.find((k) => k.name === name)?.uuid ?? null;
  const row = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b py-2.5 last:border-0";

  return (
    <div className="space-y-4">
      {!running ? (
        <p className="rounded-xl border bg-surface px-4 py-3 text-sm text-muted-foreground">
          The server is not running. Player actions are sent through the server, so start it to make changes.
        </p>
      ) : null}
      <Section
        title={`Online · ${p.online.length} / ${p.max}`}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/players" search={{ server: server.id }}><Gamepad2 /> Player Management</Link>
          </Button>
        }
      >
        {p.online.length === 0 ? (
          <EmptyState icon={Users} title="Nobody is online" />
        ) : (
          <ul>
            {p.online.map((name) => (
              <li key={name} className={row}>
                <div className="flex min-w-0 items-center gap-3">
                  <PlayerHead name={name} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{name}</p>
                    <p className="truncate font-mono text-xs text-muted-foreground">{uuidOf(name) ?? "UUID not recorded yet"}</p>
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button variant="ghost" size="sm" onClick={() => act.mutate({ action: isOp(name) ? "deop" : "op", player: name })}>
                    {isOp(name) ? <ShieldOff /> : <ShieldCheck />} {isOp(name) ? "Remove op" : "Make op"}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => act.mutate({ action: "kick", player: name })}>
                    <LogOut /> Kick
                  </Button>
                  <Button variant="ghost" size="sm" className="text-destructive" onClick={() => act.mutate({ action: "ban", player: name })}>
                    <Ban /> Ban
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Operators">
          <AddForm label="Add operator" disabled={!running} onAdd={(player) => act.mutate({ action: "op", player })} />
          <ul className="mt-3">
            {p.ops.map((o) => (
              <li key={o.uuid + o.name} className={row}>
                <span className="flex min-w-0 items-center gap-2.5"><PlayerHead name={o.name} className="size-6" /><span className="truncate text-sm">{o.name}</span></span>
                <Button variant="ghost" size="icon-sm" aria-label={`Remove operator ${o.name}`} disabled={!running} onClick={() => act.mutate({ action: "deop", player: o.name })}>
                  <ShieldOff />
                </Button>
              </li>
            ))}
            {p.ops.length === 0 ? <li className="py-2 text-sm text-muted-foreground">No operators.</li> : null}
          </ul>
        </Section>
        <Section title="Whitelist">
          <AddForm label="Add to whitelist" disabled={!running} onAdd={(player) => act.mutate({ action: "whitelist-add", player })} />
          <ul className="mt-3">
            {p.whitelist.map((o) => (
              <li key={o.uuid + o.name} className={row}>
                <span className="flex min-w-0 items-center gap-2.5"><PlayerHead name={o.name} className="size-6" /><span className="truncate text-sm">{o.name}</span></span>
                <Button variant="ghost" size="icon-sm" aria-label={`Remove ${o.name} from whitelist`} disabled={!running} onClick={() => act.mutate({ action: "whitelist-remove", player: o.name })}>
                  <UserX />
                </Button>
              </li>
            ))}
            {p.whitelist.length === 0 ? <li className="py-2 text-sm text-muted-foreground">Whitelist is empty.</li> : null}
          </ul>
        </Section>
        <Section title="Banned">
          <AddForm label="Ban a player" disabled={!running} onAdd={(player) => act.mutate({ action: "ban", player })} />
          <ul className="mt-3">
            {p.banned.map((o) => (
              <li key={o.uuid + o.name} className={row}>
                <div className="min-w-0">
                  <p className="truncate text-sm">{o.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{o.reason}</p>
                </div>
                <Button variant="ghost" size="icon-sm" aria-label={`Unban ${o.name}`} disabled={!running} onClick={() => act.mutate({ action: "pardon", player: o.name })}>
                  <UserCheck />
                </Button>
              </li>
            ))}
            {p.banned.length === 0 ? <li className="py-2 text-sm text-muted-foreground">Nobody is banned.</li> : null}
          </ul>
        </Section>
      </div>

      <Section title="Player history" description="Everyone who has joined this server">
        {p.known.length === 0 ? (
          <p className="text-sm text-muted-foreground">No players have joined yet.</p>
        ) : (
          <ul className="grid gap-x-8 sm:grid-cols-2">
            {p.known.map((k) => (
              <li key={k.uuid} className="flex items-baseline justify-between gap-3 border-b py-2 text-sm">
                <span className="truncate">{k.name}</span>
                <span className="truncate font-mono text-xs text-muted-foreground">{k.uuid}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
