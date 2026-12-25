import type { ReactNode } from "react";
import type { SolarIcon } from "@/components/icons";
import { Loader2 } from "@/components/icons";

import { Tip } from "@/components/tip";
import { cn } from "@/lib/utils";
import type { ServerStatus } from "@/lib/api/types";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="enter mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

const STATUS: Record<ServerStatus, { label: string; dot: string; text: string; pulse: boolean; hint: string }> = {
  running: { label: "Running", dot: "bg-success", text: "text-success", pulse: false, hint: "Online and accepting players" },
  starting: { label: "Starting", dot: "bg-warning", text: "text-warning", pulse: true, hint: "Booting up; ready in a moment" },
  installing: { label: "Installing", dot: "bg-info", text: "text-info", pulse: true, hint: "Downloading the server files and Java" },
  stopping: { label: "Stopping", dot: "bg-warning", text: "text-warning", pulse: true, hint: "Saving the world and shutting down" },
  stopped: { label: "Stopped", dot: "bg-muted-foreground/60", text: "text-muted-foreground", pulse: false, hint: "Switched off; press Start to run it" },
  crashed: { label: "Crashed", dot: "bg-destructive", text: "text-destructive", pulse: false, hint: "Stopped unexpectedly; check the console" },
  unknown: { label: "Unreachable", dot: "bg-muted-foreground/60", text: "text-muted-foreground", pulse: false, hint: "The node running this server is not responding" },
};

export function StatusBadge({ status, className }: { status: ServerStatus; className?: string }) {
  const s = STATUS[status];
  return (
    <Tip label={s.hint}>
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border bg-surface gloss-edge px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-colors duration-300",
        s.text,
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", s.dot, s.text, (s.pulse || status === "running") && "ping-ring")} />
      {s.label}
    </span>
    </Tip>
  );
}

export function OnlineDot({ online }: { online: boolean }) {
  return (
    <Tip label={online ? "Online" : "Offline"}>
    <span
      className={cn("inline-block size-2 shrink-0 rounded-full", online ? "ping-ring bg-success text-success" : "bg-destructive")}
      aria-label={online ? "Online" : "Offline"}
    />
    </Tip>
  );
}

export function Meter({ value, className }: { value: number; className?: string }) {
  const tone = value > 90 ? "bg-destructive" : value > 75 ? "bg-warning" : "bg-primary";
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}>
      <div
        className={cn("grow-x h-full rounded-full transition-[width,background-color] duration-700 ease-soft", tone)}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

export function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  meter,
}: {
  icon: SolarIcon;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  meter?: number;
}) {
  return (
    <div className="panel lift group p-4">
      <div className="flex items-center justify-between gap-2 text-muted-foreground">
        <span className="text-xs font-medium tracking-wide uppercase">{label}</span>
        <span className="flex size-7 items-center justify-center rounded-md border bg-surface gloss-edge transition-colors duration-200 group-hover:border-primary/40 group-hover:text-primary"><Icon className="size-3.5" /></span>
      </div>
      <div className="tabular mt-2 text-2xl font-semibold tracking-tight">{value}</div>
      {meter !== undefined ? <Meter value={meter} className="mt-3" /> : null}
      {hint ? <div className="mt-2 text-xs text-muted-foreground">{hint}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: SolarIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="enter flex flex-col items-center justify-center rounded-xl border border-dashed bg-surface px-6 py-14 text-center">
      <div className="flex size-11 items-center justify-center rounded-lg border bg-surface gloss-edge text-muted-foreground">
        <Icon className="size-5" />
      </div>
      <h3 className="mt-4 text-sm font-medium">{title}</h3>
      {description ? (
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function LoadingBlock({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="enter-fade flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground [animation-delay:150ms]">
      <Loader2 className="size-4 animate-spin" />
      {label}
    </div>
  );
}

export function ErrorBlock({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="enter rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-6 text-center text-sm">
      <p className="text-destructive">
        {error instanceof Error ? error.message : "Something went wrong"}
      </p>
      {onRetry ? (
        <button onClick={onRetry} className="mt-2 text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function Section({
  title,
  description,
  actions,
  children,
  className,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("panel enter", className)}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">{title}</h2>
          {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

/** Placeholder shapes shown while a page's first data arrives. */
export function StatGridSkeleton({ count = 8, className }: { count?: number; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3 lg:grid-cols-4", className)} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="panel p-4">
          <div className="shimmer h-3 w-20" />
          <div className="shimmer mt-3 h-7 w-24" />
          <div className="shimmer mt-3 h-1.5 w-full" />
        </div>
      ))}
    </div>
  );
}

export function RowsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b px-5 py-3.5 last:border-0">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="shimmer h-3.5 w-40 max-w-full" />
            <div className="shimmer h-3 w-56 max-w-full" />
          </div>
          <div className="shimmer hidden h-5 w-20 rounded-full sm:block" />
          <div className="shimmer hidden h-3 w-28 md:block" />
          <div className="shimmer h-7 w-24" />
        </div>
      ))}
    </div>
  );
}

export function PageSkeleton({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="enter-fade">
      <div className="mb-6">
        <div className="shimmer h-7 w-44" />
        <div className="shimmer mt-2.5 h-4 w-72 max-w-full" />
      </div>
      <StatGridSkeleton />
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="panel p-5">
          <div className="shimmer h-4 w-32" />
          <div className="shimmer mt-5 h-40 w-full" />
        </div>
        <div className="panel p-5">
          <div className="shimmer h-4 w-32" />
          <div className="shimmer mt-5 h-40 w-full" />
        </div>
      </div>
      <div className="panel mt-4">
        <RowsSkeleton />
      </div>
    </div>
  );
}
