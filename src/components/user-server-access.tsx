import { ErrorBlock, LoadingBlock } from "@/components/common";
import { Checkbox } from "@/components/ui/checkbox";
import { useServers } from "@/hooks/use-panel";
import { PERMISSIONS, type Permission, type ServerAccess } from "@/lib/api/types";

export function UserServerAccess({ access, onChange, disabled = false }: {
  access: ServerAccess[];
  onChange: (access: ServerAccess[]) => void;
  disabled?: boolean;
}) {
  const servers = useServers();
  const togglePermission = (serverId: string, permission: Permission, on: boolean) => {
    const current = access.find((a) => a.serverId === serverId)?.permissions ?? [];
    const permissions = on ? [...new Set([...current, permission])] : current.filter((p) => p !== permission);
    const rest = access.filter((a) => a.serverId !== serverId);
    onChange(permissions.length ? [...rest, { serverId, permissions }] : rest);
  };
  return (
    <section className="space-y-3" aria-label="Server access">
      <div>
        <h3 className="text-sm font-medium">Server access · {access.length} selected</h3>
        <p className="mt-1 text-xs text-muted-foreground">Select servers, then choose permissions. New selections start with console access only. Unselected servers stay hidden.</p>
      </div>
      {servers.isPending ? <LoadingBlock /> : servers.isError ? (
        <ErrorBlock error={servers.error} onRetry={() => void servers.refetch()} />
      ) : servers.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">There are no servers to share yet.</p>
      ) : servers.data.map((server) => {
        const granted = access.find((a) => a.serverId === server.id)?.permissions ?? [];
        const selected = granted.length > 0;
        return (
          <fieldset key={server.id} disabled={disabled} className="min-w-0 rounded-xl border bg-surface p-4">
            <label className="flex cursor-pointer items-center gap-3 text-sm font-medium">
              <Checkbox aria-label={`Access to ${server.name}`} checked={selected} onCheckedChange={(v) => {
                const rest = access.filter((a) => a.serverId !== server.id);
                onChange(v === true ? [...rest, { serverId: server.id, permissions: ["console"] }] : rest);
              }} />
              <span className="min-w-0 break-words">{server.name}</span>
            </label>
            {selected ? (
              <div className="mt-3 grid grid-cols-2 gap-3 border-t pt-3 sm:grid-cols-3">
                {PERMISSIONS.map((permission) => (
                  <label key={permission} className="flex cursor-pointer items-center gap-2 text-sm capitalize">
                    <Checkbox aria-label={`${server.name}: ${permission === "power" ? "Start / stop" : permission}`} checked={granted.includes(permission)} onCheckedChange={(v) => togglePermission(server.id, permission, v === true)} />
                    {permission === "power" ? "Start / stop" : permission}
                  </label>
                ))}
              </div>
            ) : null}
          </fieldset>
        );
      })}
      {access.length === 0 ? <p className="text-xs text-muted-foreground">Without a selection, this user can sign in but cannot access any servers.</p> : null}
    </section>
  );
}