import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "@/components/icons";

import { AuthFrame } from "@/components/auth-frame";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/password-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api/client";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Sign in — MinePanel" },
      { name: "description", content: "Sign in to your MinePanel dashboard." },
      { property: "og:title", content: "Sign in — MinePanel" },
      { property: "og:description", content: "Sign in to your MinePanel dashboard." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const signIn = useMutation({
    mutationFn: () => api.post("/auth/login", { login, password }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["status"] });
      await navigate({ to: "/dashboard" });
    },
  });

  return (
    <AuthFrame title="Sign in" subtitle="Use your panel account to continue.">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          signIn.mutate();
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="login">Username or email</Label>
          <Input id="login" autoComplete="username" autoFocus required value={login} onChange={(e) => setLogin(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <PasswordInput id="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {signIn.isError ? (
          <p role="alert" className="enter rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {errorMessage(signIn.error)}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={signIn.isPending}>
          {signIn.isPending ? <Loader2 className="animate-spin" /> : null} Sign in
        </Button>
        <p className="text-xs text-muted-foreground">
          Forgot your password? An administrator can reset it from Users, or run{" "}
          <code className="font-mono text-foreground">minepanel reset-password</code> on the VPS.
        </p>
      </form>
    </AuthFrame>
  );
}
