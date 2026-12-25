import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { FileEntry, Server } from "@/lib/api/types";

export function useServerIcon(server: Server) {
  const files = useQuery({
    queryKey: ["files", server.id, "", ""],
    queryFn: () => api.get<FileEntry[]>(`/servers/${server.id}/files?path=`),
    enabled: server.permissions.includes("files"),
    staleTime: 30000,
  });
  const saved = files.data?.find((file) => file.name === "server-icon.png" && !file.dir);
  const image = useQuery({
    queryKey: ["files", server.id, "icon-image", saved?.modifiedAt, saved?.size],
    queryFn: () => api.fileImage(`/servers/${server.id}/files/download?path=server-icon.png`),
    enabled: !!saved && server.permissions.includes("files"),
    staleTime: 30000,
    retry: false,
  });
  return { saved, preview: saved ? image.data : undefined, error: files.error ?? image.error };
}