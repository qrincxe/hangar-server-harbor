import { useState } from "react";
import { Navigate, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, ShieldCheck } from "lucide-react";

import { AuthFrame } from "@/components/auth-frame";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useStatus } from "@/hooks/use-panel";
import { api, errorMessage } from "@/lib/api/client";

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

function SetupPage() {
  const status = useStatus();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [form, setForm] = useState({ setupToken: "", username: "", email: "", password: "", confirm: "" });
  const mismatch = form.confirm !== "" && form.password !== form.confirm;
  const create = useMutation({
    mutationFn: () => api.post("/setup", form),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["status"] });
      await navigate({ to: "/dashboard" });
    },
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  if (status.data && !status.data.setupRequired) return <Navigate to="/login" />;

  return (
    <AuthFrame title="Welcome to MinePanel" subtitle="Create the administrator account for this installation.">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!mismatch) create.mutate();
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="token">Setup code</Label>
          <Input id="token" required autoComplete="off" className="font-mono" value={form.setupToken} onChange={set("setupToken")} />
          <p className="flex gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="mt-px size-3.5 shrink-0 text-primary" />
            Printed by the installer on your VPS. It proves you own this machine.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="username">Username</Label>
          <Input id="username" required minLength={3} autoComplete="username" value={form.username} onChange={set("username")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" required autoComplete="email" value={form.email} onChange={set("email")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <Input id="password" type="password" required minLength={10} autoComplete="new-password" value={form.password} onChange={set("password")} />
          <p className="text-xs text-muted-foreground">At least 10 characters.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="confirm">Confirm password</Label>
          <Input id="confirm" type="password" required autoComplete="new-password" value={form.confirm} onChange={set("confirm")} />
          {mismatch ? <p className="text-xs text-destructive">Passwords don't match.</p> : null}
        </div>
        {create.isError ? <p className="text-sm text-destructive">{errorMessage(create.error)}</p> : null}
        <Button type="submit" className="w-full" disabled={create.isPending || mismatch}>
          {create.isPending ? <Loader2 className="animate-spin" /> : null} Create administrator
        </Button>
      </form>
    </AuthFrame>
  );
}
