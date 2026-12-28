import { PixelAvatar } from "@/components/pixel-art";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Loader2, Plus, Trash2 } from "@/components/icons";
import { toast } from "sonner";

import { ErrorBlock, LoadingBlock, PageHeader } from "@/components/common";
import { Button } from "@/components/ui/button";
import { UserServerAccess } from "@/components/user-server-access";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useStatus } from "@/hooks/use-panel";
import { api, errorMessage } from "@/lib/api/client";
import { type CreateUserInput, type Role, type ServerAccess, type User } from "@/lib/api/types";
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
  const refresh = () => qc.invalidateQueries({ queryKey: ["users"] });
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ username: "", email: "", password: "", role: "user" as Role });
  const [createAccess, setCreateAccess] = useState<ServerAccess[]>([]);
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

  return (
    <div>
      <PageHeader
        title="Users"
        description="Public sign-up is off. Only people you add here can sign in."
        actions={
          <Button onClick={() => {
            setForm({ username: "", email: "", password: "", role: "user" });
            setCreateAccess([]);
            setCreating(true);
          }}>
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
                <PixelAvatar name={u.username} className="size-9" />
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
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add user</DialogTitle>
            <DialogDescription>Share the password with them privately. They can change it after signing in.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const input: CreateUserInput = { ...form, access: form.role === "user" ? createAccess : [] };
              run.mutate({ fn: () => api.post("/users", input), done: "User added" });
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
                <SelectTrigger aria-label="Role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(ROLES).map(([k, v]) => (
                    <SelectItem key={k} value={k}>{v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {form.role === "user" ? (
              <UserServerAccess access={createAccess} onChange={setCreateAccess} disabled={run.isPending} />
            ) : (
              <p className="rounded-xl border bg-surface px-4 py-3 text-sm text-muted-foreground">
                {form.role === "admin" ? "Administrators have full access to every server, node and user." : "Operators can create and manage every server, but not nodes or users."} Choose Server user to limit access to selected servers.
              </p>
            )}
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
              <UserServerAccess access={access} onChange={setAccess} disabled={run.isPending} />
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
