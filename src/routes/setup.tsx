import { useState } from "react";
import { Link, Navigate, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Loader2, ShieldCheck, Terminal } from "@/components/icons";

import { AuthFrame } from "@/components/auth-frame";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useStatus } from "@/hooks/use-panel";
import { ApiError, api, errorMessage } from "@/lib/api/client";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/setup")({
  head: () => ({
    meta: [
      { title: "First-time setup — MinePanel" },
      { name: "description", content: "Create the first administrator account for your MinePanel installation." },
      { property: "og:title", content: "First-time setup — MinePanel" },
      { property: "og:description", content: "Create the first administrator account for your MinePanel installation." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SetupPage,
});

const STEPS = ["Setup code", "Your account", "Ready"] as const;

function Stepper({ step }: { step: number }) {
  return (
    <ol className="mb-6 flex items-center gap-2" aria-label="Setup progress">
      {STEPS.map((label, i) => (
        <li key={label} className="flex min-w-0 flex-1 flex-col gap-2" aria-current={i === step ? "step" : undefined}>
          <span className="h-1 overflow-hidden rounded-full bg-muted">
            <span className={cn("block h-full rounded-full bg-primary transition-[width] duration-500 ease-soft", i <= step ? "w-full" : "w-0")} />
          </span>
          <span className={cn("truncate text-xs transition-colors duration-300", i === step ? "font-medium text-foreground" : "text-muted-foreground")}>
            {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

const TITLES = [
  { title: "Welcome to MinePanel", subtitle: "First, prove this is your machine with the setup code." },
  { title: "Create your administrator", subtitle: "This account can manage everything on the panel." },
  { title: "Your panel is ready", subtitle: "The administrator account was created and you're signed in." },
] as const;

function SetupPage() {
  const status = useStatus();
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({ setupToken: "", username: "", email: "", password: "", confirm: "" });
  const mismatch = form.confirm !== "" && form.password !== form.confirm;
  const create = useMutation({
    mutationFn: () => api.post("/setup", form),
    onSuccess: async () => {
      setStep(2);
      await qc.invalidateQueries({ queryKey: ["status"] });
    },
    // A rejected setup code sends the person back to the step where they can fix it.
    onError: (e) => {
      if (e instanceof ApiError && e.status === 403) setStep(0);
    },
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  if (step < 2 && status.data && !status.data.setupRequired) return <Navigate to="/login" />;
  const text = TITLES[step] ?? TITLES[0];
  const codeRejected = create.isError && create.error instanceof ApiError && create.error.status === 403;

  return (
    <AuthFrame wide title={text.title} subtitle={text.subtitle} header={<Stepper step={step} />}>
      {step === 0 ? (
        <form
          key="code"
          className="enter-slide space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.reset();
            setStep(1);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="token">Setup code</Label>
            <Input id="token" required autoFocus autoComplete="off" spellCheck={false} className="font-mono" value={form.setupToken} onChange={set("setupToken")} />
          </div>
          {codeRejected ? (
            <p role="alert" className="enter rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {errorMessage(create.error)}
            </p>
          ) : null}
          <div className="space-y-3 rounded-lg border bg-surface p-3.5 text-xs text-muted-foreground">
            <p className="flex gap-2">
              <ShieldCheck className="mt-px size-3.5 shrink-0 text-primary" />
              <span>The installer printed this code when it finished. It works once and proves you own this machine.</span>
            </p>
            <p className="flex gap-2">
              <Terminal className="mt-px size-3.5 shrink-0 text-primary" />
              <span>
                Lost it? On the VPS, inside the MinePanel folder, run{" "}
                <code className="font-mono text-foreground">grep SETUP_TOKEN .env</code>
              </span>
            </p>
          </div>
          <Button type="submit" className="w-full" disabled={form.setupToken.trim() === ""}>
            Continue <ArrowRight />
          </Button>
        </form>
      ) : null}

      {step === 1 ? (
        <form
          key="account"
          className="enter-slide space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!mismatch) create.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="username">Username</Label>
            <Input id="username" required autoFocus minLength={3} maxLength={32} pattern="[A-Za-z0-9_.\-]+" title="Letters, numbers, dots, dashes or underscores" autoComplete="username" value={form.username} onChange={set("username")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" required autoComplete="email" value={form.email} onChange={set("email")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Password</Label>
            <PasswordInput id="password" required minLength={10} autoComplete="new-password" value={form.password} onChange={set("password")} />
            <div className="flex items-center gap-2">
              <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                <span
                  className={cn("block h-full rounded-full transition-[width,background-color] duration-300 ease-soft", form.password.length >= 10 ? "bg-primary" : "bg-warning")}
                  style={{ width: `${Math.min(100, (form.password.length / 10) * 100)}%` }}
                />
              </span>
              <span className="tabular text-xs text-muted-foreground">
                {form.password.length >= 10 ? "Long enough" : `${form.password.length} of 10 characters`}
              </span>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirm">Confirm password</Label>
            <PasswordInput id="confirm" required autoComplete="new-password" value={form.confirm} onChange={set("confirm")} />
            {mismatch ? <p className="enter text-xs text-destructive">Passwords don't match.</p> : null}
          </div>
          {create.isError && !codeRejected ? (
            <p role="alert" className="enter rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {errorMessage(create.error)}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={() => setStep(0)} disabled={create.isPending}>
              <ArrowLeft /> Back
            </Button>
            <Button type="submit" className="flex-1" disabled={create.isPending || mismatch}>
              {create.isPending ? <Loader2 className="animate-spin" /> : null} Create administrator
            </Button>
          </div>
        </form>
      ) : null}

      {step === 2 ? (
        <div key="done" className="enter-slide text-center">
          <div className="enter-pop mx-auto flex size-14 items-center justify-center rounded-full bg-primary/15 text-primary">
            <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12.5 10 17.5 19 7" className="draw-check" />
            </svg>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Next you'll get a one-minute tour of the dashboard, then you can create your first Minecraft server.
          </p>
          <Button asChild className="mt-6 w-full">
            <Link to="/dashboard">
              Open the dashboard <ArrowRight />
            </Link>
          </Button>
        </div>
      ) : null}
    </AuthFrame>
  );
}
