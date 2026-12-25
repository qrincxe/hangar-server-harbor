import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Loader2, Plus, Trash2 } from "@/components/icons";
import { toast } from "sonner";

import { ErrorBlock, LoadingBlock, PageHeader } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useServers, useStatus } from "@/hooks/use-panel";
import { api, errorMessage } from "@/lib/api/client";
import { PERMISSIONS, type Permission, type Role, type ServerAccess, type User } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/users")({
  head: () => ({
    meta: [
      { title: "Users — MinePanel" },
      { name: "description", content: "Manage who can sign in to this panel and what they can do." },
      { property: "og:title", content: "Users — MinePanel" },
      { property: "og:description", content: "Manage who can sign in to this panel and what they can do." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: UsersPage,
});

const ROLES: Record<Role, string> = {
  admin: "Administrator · full control",
  operator: "Operator · manages all servers",
  user: "Server user · only chosen servers",
};

function UsersPage() {
  const qc = useQueryClient();
  const me = useStatus().data?.user;
  const users = useQuery({ queryKey: ["users"], queryFn: () => api.get<User[]>("/users") });
  const servers = useServers();
  const refresh = () => qc.invalidateQueries({ queryKey: ["users"] });
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ username: "", email: "", password: "", role: "user" as Role });
  const [editing, setEditing] = useState<User | null>(null);
  const [role, setRole] = useState<Role>("user");
  const [access, setAccess] = useState<ServerAccess[]>([]);
  const [newPassword, setNewPassword] = useState("");

  const run = useMutation({
    mutationFn: (v: { fn: () => Promise<unknown>; done: string }) => v.fn(),
    onSuccess: (_d, v) => {
      toast.success(v.done);
      setCreating(false);
      setEditing(null);
      void refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const startEdit = (u: User) => {
    setEditing(u);
    setRole(u.role);
    setAccess(u.access);
    setNewPassword("");
  };
  const toggle = (serverId: string, permission: Permission, on: boolean) =>
    setAccess((prev) => {
      const current = prev.find((a) => a.serverId === serverId)?.permissions ?? [];
      const next = on ? [...new Set([...current, permission])] : current.filter((p) => p !== permission);
      const rest = prev.filter((a) => a.serverId !== serverId);
      return next.length > 0 ? [...rest, { serverId, permissions: next }] : rest;
    });

  return (
    <div>
      <PageHeader
        title="Users"
        description="Public sign-up is off. Only people you add here can sign in."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> Add user
          </Button>
        }
      />
      {users.isPending ? (
        <LoadingBlock />
      ) : users.isError ? (
        <ErrorBlock error={users.error} onRetry={() => void users.refetch()} />
      ) : (
        <ul className="panel px-5">
          {users.data.map((u) => (
            <li key={u.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b py-3.5 last:border-0">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/15 text-xs font-semibold text-primary uppercase">{u.username.slice(0, 2)}</span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {u.username} {u.id === me?.id ? <span className="font-normal text-muted-foreground">(you)</span> : null}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {u.email} · <span className="capitalize">{u.role}</span>
                    {u.role === "user" ? ` · ${u.access.length} server${u.access.length === 1 ? "" : "s"}` : ""} · added {formatDateTime(u.createdAt)}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button variant="outline" size="sm" onClick={() => startEdit(u)}>
                  <KeyRound /> Access
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-destructive"
                  aria-label={`Delete ${u.username}`}
                  disabled={u.id === me?.id}
                  onClick={() => {
                    if (window.confirm(`Delete ${u.username}? They will be signed out immediately.`)) run.mutate({ fn: () => api.delete(`/users/${u.id}`), done: "User deleted" });
                  }}
                >
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add user</DialogTitle>
            <DialogDescription>Share the password with them privately. They can change it after signing in.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              run.mutate({ fn: () => api.post("/users", form), done: "User added" });
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="u-name">Username</Label>
              <Input id="u-name" required minLength={3} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="u-email">Email</Label>
              <Input id="u-email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="u-pass">Password</Label>
              <Input id="u-pass" type="password" required minLength={10} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v as Role })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(ROLES).map(([k, v]) => (
                    <SelectItem key={k} value={k}>{v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="submit" disabled={run.isPending}>
                {run.isPending ? <Loader2 className="animate-spin" /> : null} Add user
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={editing !== null} onOpenChange={(o) => { if (!o) setEditing(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Access for {editing?.username}</DialogTitle>
            <DialogDescription>Choose a role, and for server users, exactly what they may do on each server.</DialogDescription>
          </DialogHeader>
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Role</Label>
                <Select value={role} onValueChange={(v) => setRole(v as Role)} disabled={editing?.id === me?.id}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(ROLES).map(([k, v]) => (
                      <SelectItem key={k} value={k}>{v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="u-reset">Set a new password</Label>
                <Input id="u-reset" type="password" minLength={10} autoComplete="new-password" placeholder="Leave empty to keep" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
              </div>
            </div>
            {role === "user" ? (
              <div className="space-y-3">
                {(servers.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">There are no servers to share yet.</p> : null}
                {(servers.data ?? []).map((s) => {
                  const granted = access.find((a) => a.serverId === s.id)?.permissions ?? [];
                  return (
                    <fieldset key={s.id} className="rounded-lg border bg-surface p-4">
                      <legend className="px-1 text-sm font-medium">{s.name}</legend>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {PERMISSIONS.map((p) => (
                          <label key={p} className="flex cursor-pointer items-center gap-2 text-sm capitalize">
                            <Checkbox checked={granted.includes(p)} onCheckedChange={(v) => toggle(s.id, p, v === true)} />
                            {p === "power" ? "Start / stop" : p}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-lg border bg-surface px-4 py-3 text-sm text-muted-foreground">
                {role === "admin" ? "Administrators can do everything, including managing nodes and users." : "Operators can create and manage every server, but not nodes or users."}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button
              disabled={run.isPending || (newPassword !== "" && newPassword.length < 10)}
              onClick={() => {
                if (!editing) return;
                const body: Record<string, unknown> = { role, access: role === "user" ? access : [] };
                if (newPassword) body["password"] = newPassword;
                run.mutate({ fn: () => api.patch(`/users/${editing.id}`, body), done: "Access updated" });
              }}
            >
              {run.isPending ? <Loader2 className="animate-spin" /> : null} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
