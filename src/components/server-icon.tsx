import { useState } from "react";
import { BlockIcon } from "@/components/pixel-art";
import { useServerIcon } from "@/hooks/use-server-icon";
import type { Server } from "@/lib/api/types";
import { cn } from "@/lib/utils";

export function ServerIcon({ server, className }: { server: Server; className?: string }) {
  const { preview } = useServerIcon(server);
  const [failed, setFailed] = useState<string | null>(null);
  if (!preview || failed === preview) return <BlockIcon software={server.software} className={className} />;
  return <img src={preview} alt={`${server.name} server icon`} width={64} height={64} className={cn("pixel-tile size-8 shrink-0 [image-rendering:pixelated]", className)} onError={() => setFailed(preview)} />;
}