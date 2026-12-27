import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Package } from "@/components/icons";
import { api } from "@/lib/api/client";
import type { AddonIcon as IconResponse, InstalledAddon, Server, AddonKind } from "@/lib/api/types";

export function AddonIcon({ addon, server, kind }: { addon: InstalledAddon; server: Server; kind: AddonKind }) {
  const [failed, setFailed] = useState(false);
  const icon = useQuery({
    queryKey: ["addon-icon", server.id, kind, addon.source, addon.projectId],
    queryFn: () => api.get<IconResponse>(`/servers/${server.id}/marketplace/icon?kind=${kind}&source=${addon.source}&projectId=${encodeURIComponent(addon.projectId ?? "")}`),
    enabled: addon.source !== "manual" && !!addon.projectId,
    staleTime: 3600000,
    retry: false,
  });
  return (
    <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border bg-muted text-muted-foreground">
      {icon.data?.iconUrl && !failed ? <img src={icon.data.iconUrl} alt={`${addon.title ?? addon.file} icon`} width={40} height={40} loading="lazy" referrerPolicy="no-referrer" className="size-10 object-contain" onError={() => setFailed(true)} /> : <Package className="size-5" />}
    </span>
  );
}