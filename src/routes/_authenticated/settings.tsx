import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, Loader2 } from "@/components/icons";
import { toast } from "sonner";

import { PageHeader, Section } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useStatus } from "@/hooks/use-panel";
import { LIVE, api, errorMessage } from "@/lib/api/client";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Settings — MinePanel" },
      { name: "description", content: "Your account and this panel's configuration." },
      { property: "og:title", content: "Settings — MinePanel" },
      { property: "og:description", content: "Your account and this panel's configuration." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const status = useStatus().data;
  const user = status?.user;
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const change = useMutation({
    mutationFn: () => api.post("/auth/password", { current, next }),
    onSuccess: () => {
      toast.success("Password changed. Other devices have been signed out.");
      setCurrent("");
      setNext("");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Settings" description="Your account and this installation." />
      <Section title="Profile">
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-muted-foreground">Username</dt><dd className="mt-1 font-medium">{user?.username}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Email</dt><dd className="mt-1 truncate font-medium">{user?.email}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Role</dt><dd className="mt-1 font-medium capitalize">{user?.role}</dd></div>
        </dl>
      </Section>
      <Section title="Change password" description="Signs you out everywhere else.">
        <form
          className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            change.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="pw-current">Current password</Label>
            <Input id="pw-current" type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pw-next">New password</Label>
            <Input id="pw-next" type="password" required minLength={10} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          </div>
          <Button type="submit" disabled={change.isPending}>
            {change.isPending ? <Loader2 className="animate-spin" /> : null} Update
          </Button>
        </form>
      </Section>
      <Section title="Installation">
        <ul className="space-y-3 text-sm">
          <li className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground">MinePanel version</span>
            <span className="font-mono">{status?.version}</span>
          </li>
          <li className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground">Connection</span>
            <span>{LIVE ? "Connected to this panel's service" : "Demo preview (sample data)"}</span>
          </li>
          <li className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground">Modrinth plugins and mods</span>
            <span className="flex items-center gap-1.5"><CheckCircle2 className="size-4 text-success" /> Ready, no key needed</span>
          </li>
          <li className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground">Paper Hangar key</span>
            {status?.hangarConfigured ? (
              <span className="flex items-center gap-1.5"><CheckCircle2 className="size-4 text-success" /> Configured on the VPS</span>
            ) : (
              <span className="flex items-center gap-1.5 text-muted-foreground"><CircleAlert className="size-4 text-warning" /> Not set (HANGAR_API_TOKEN in .env)</span>
            )}
          </li>
          <li className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground">CurseForge key</span>
            {status?.curseforgeConfigured ? (
              <span className="flex items-center gap-1.5"><CheckCircle2 className="size-4 text-success" /> Configured on the VPS</span>
            ) : (
              <span className="flex items-center gap-1.5 text-muted-foreground"><CircleAlert className="size-4 text-warning" /> Not set (CURSEFORGE_API_KEY in .env)</span>
            )}
          </li>
        </ul>
      </Section>
    </div>
  );
}
