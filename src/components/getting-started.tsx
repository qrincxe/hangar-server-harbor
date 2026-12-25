import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronDown, Copy, X } from "@/components/icons";

import { copyText } from "@/components/server-list";
import { useTour } from "@/components/tour";
import { Button } from "@/components/ui/button";
import { can, useServers } from "@/hooks/use-panel";
import { api } from "@/lib/api/client";
import type { Backup, Role } from "@/lib/api/types";
import { PREF_GUIDE_HIDDEN, PREF_TOUR_DONE, usePref } from "@/lib/prefs";
import { Tip } from "@/components/tip";
import { cn } from "@/lib/utils";

interface Step {
  id: string;
  title: string;
  description: string;
  done: boolean;
  action?: ReactNode;
}

/** Steps derived from what really exists on this panel; nothing here is ticked by hand. */
function useSteps(role: Role): { steps: Step[]; ready: boolean } {
  const servers = useServers();
  const tour = useTour();
  const [tourDone] = usePref(PREF_TOUR_DONE);
  const list = servers.data ?? [];
  const first = list[0];
  const canCreate = role !== "user";
  const backupServer = list.find((s) => can(s, "backups"));
  const backups = useQuery({
    queryKey: ["backups", backupServer?.id],
    queryFn: () => api.get<Backup[]>(`/servers/${backupServer?.id}/backups`),
    enabled: Boolean(backupServer),
  });
  const running = list.find((s) => s.status === "running");
  const joined = list.some((s) => (s.stats?.playersOnline ?? 0) > 0);

  const steps: Step[] = [
    {
      id: "account",
      title: "Sign in to your panel",
      description: "Your account is ready and you're signed in.",
      done: true,
    },
    {
      id: "server",
      title: canCreate ? "Create your first server" : "Get access to a server",
      description: canCreate
        ? "Choose the software and version, set the memory, and accept the Minecraft EULA. MinePanel downloads everything for you."
        : "Ask an administrator to give you access to a server. It then appears under Servers.",
      done: list.length > 0,
      action: canCreate ? (
        <Button asChild size="sm">
          <Link to="/servers/new">
            Create server <ArrowRight />
          </Link>
        </Button>
      ) : undefined,
    },
    {
      id: "start",
      title: "Start it and watch the console",
      description: "The first start takes a few minutes while the server files download. The console shows every line as it happens.",
      done: Boolean(running),
      action: first ? (
        <Button asChild size="sm">
          <Link to="/servers/$serverId" params={{ serverId: first.id }} search={{ tab: "console" }}>
            Open console <ArrowRight />
          </Link>
        </Button>
      ) : undefined,
    },
    {
      id: "join",
      title: "Join from Minecraft",
      description: "In Minecraft choose Multiplayer, then Add Server, and paste your server's address. This step completes when a player is online.",
      done: joined,
      action: (running ?? first) ? (
        <Button size="sm" variant="outline" onClick={() => copyText((running ?? first)?.address ?? "", "Server address copied")}>
          <Copy /> Copy {(running ?? first)?.address}
        </Button>
      ) : undefined,
    },
    {
      id: "backup",
      title: "Take a backup",
      description: "Save a copy of the world before you change things. You can also schedule backups to run on their own.",
      done: (backups.data?.length ?? 0) > 0,
      action: backupServer ? (
        <Button asChild size="sm">
          <Link to="/servers/$serverId" params={{ serverId: backupServer.id }} search={{ tab: "backups" }}>
            Open backups <ArrowRight />
          </Link>
        </Button>
      ) : undefined,
    },
    {
      id: "tour",
      title: "Take the quick tour",
      description: "A one-minute walk through the dashboard.",
      done: tourDone === "1",
      action: (
        <Button size="sm" variant="outline" onClick={tour.start}>
          Start the tour
        </Button>
      ),
    },
  ];
  return { steps, ready: !servers.isPending && tourDone !== undefined && (!backupServer || !backups.isPending) };
}

function StepMark({ done, number }: { done: boolean; number: number }) {
  return (
    <span
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium transition-colors duration-300",
        done ? "border-primary bg-primary text-primary-foreground" : "border-input text-muted-foreground",
      )}
    >
      {done ? (
        <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12.5 10 17.5 19 7" className="draw-check" />
        </svg>
      ) : (
        number
      )}
    </span>
  );
}

/**
 * Checklist of first steps. On the dashboard it can be hidden and disappears once complete; the
 * Guide page shows it permanently.
 */
export function GettingStarted({ role, dismissible = false }: { role: Role; dismissible?: boolean }) {
  const { steps, ready } = useSteps(role);
  const [hidden, setHidden] = usePref(PREF_GUIDE_HIDDEN);
  const firstOpen = steps.find((s) => !s.done)?.id ?? null;
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => setOpen(firstOpen), [firstOpen]);

  const done = steps.filter((s) => s.done).length;
  const complete = done === steps.length;
  if (!ready) return null;
  if (dismissible && (hidden === "1" || complete)) return null;

  return (
    <section className="panel enter overflow-hidden" aria-label="Getting started">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-medium">{complete ? "You're all set" : "Getting started"}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {complete ? "Every first step is done." : `${done} of ${steps.length} steps done`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-muted sm:w-40" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} aria-label="Getting started progress">
            <div className="h-full rounded-full bg-primary transition-[width] duration-700 ease-soft" style={{ width: `${(done / steps.length) * 100}%` }} />
          </div>
          {dismissible ? (
            <Tip label="Hide this checklist">
            <button
              type="button"
              onClick={() => setHidden("1")}
              aria-label="Hide getting started"
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="size-4" />
            </button>
            </Tip>
          ) : null}
        </div>
      </header>
      <ol className="border-t">
        {steps.map((step, i) => {
          const expanded = open === step.id;
          return (
            <li key={step.id} className="border-b last:border-0">
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : step.id)}
                aria-expanded={expanded}
                className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-accent/40"
              >
                <StepMark done={step.done} number={i + 1} />
                <span className={cn("min-w-0 flex-1 truncate text-sm", step.done ? "text-muted-foreground line-through decoration-muted-foreground/40" : "font-medium")}>
                  {step.title}
                </span>
                <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200", expanded && "rotate-180")} />
              </button>
              <div className={cn("grid transition-[grid-template-rows] duration-300 ease-soft", expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
                <div className="overflow-hidden" inert={!expanded}>
                  <div className="pr-5 pb-4 pl-14">
                    <p className="max-w-xl text-sm text-muted-foreground">{step.description}</p>
                    {step.action && !step.done ? <div className="mt-3">{step.action}</div> : null}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
