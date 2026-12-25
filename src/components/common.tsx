import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Loader2 } from "lucide-react";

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
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

const STATUS: Record<ServerStatus, { label: string; dot: string; text: string; pulse: boolean }> = {
  running: { label: "Running", dot: "bg-success", text: "text-success", pulse: false },
  starting: { label: "Starting", dot: "bg-warning", text: "text-warning", pulse: true },
  installing: { label: "Installing", dot: "bg-info", text: "text-info", pulse: true },
  stopping: { label: "Stopping", dot: "bg-warning", text: "text-warning", pulse: true },
  stopped: { label: "Stopped", dot: "bg-muted-foreground/60", text: "text-muted-foreground", pulse: false },
  crashed: { label: "Crashed", dot: "bg-destructive", text: "text-destructive", pulse: false },
  unknown: { label: "Unreachable", dot: "bg-muted-foreground/60", text: "text-muted-foreground", pulse: false },
};

export function StatusBadge({ status, className }: { status: ServerStatus; className?: string }) {
  const s = STATUS[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border bg-surface px-2 py-0.5 text-xs font-medium",
        s.text,
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", s.dot, s.pulse && "animate-pulse")} />
      {s.label}
    </span>
  );
}

export function OnlineDot({ online }: { online: boolean }) {
  return (
    <span
      className={cn("inline-block size-2 rounded-full", online ? "bg-success" : "bg-destructive")}
      aria-label={online ? "Online" : "Offline"}
    />
  );
}

export function Meter({ value, className }: { value: number; className?: string }) {
  const tone = value > 90 ? "bg-destructive" : value > 75 ? "bg-warning" : "bg-primary";
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}>
      <div
        className={cn("h-full rounded-full transition-[width] duration-500", tone)}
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
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  meter?: number;
}) {
  return (
    <div className="panel p-4">
      <div className="flex items-center justify-between gap-2 text-muted-foreground">
        <span className="text-xs font-medium tracking-wide uppercase">{label}</span>
        <Icon className="size-4" />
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
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-14 text-center">
      <div className="flex size-11 items-center justify-center rounded-lg border bg-surface text-muted-foreground">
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
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" />
      {label}
    </div>
  );
}

export function ErrorBlock({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-6 text-center text-sm">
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
    <section className={cn("panel", className)}>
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
