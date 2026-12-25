import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { api, errorMessage } from "@/lib/api/client";
import type { Permission, Server, Status } from "@/lib/api/types";

export function useStatus() {
  return useQuery({ queryKey: ["status"], queryFn: () => api.get<Status>("/status"), staleTime: 30000, retry: false });
}

export function useServers() {
  return useQuery({ queryKey: ["servers"], queryFn: () => api.get<Server[]>("/servers"), refetchInterval: 5000 });
}

export function useServer(id: string) {
  return useQuery({ queryKey: ["servers", id], queryFn: () => api.get<Server>(`/servers/${id}`), refetchInterval: 4000 });
}

export function usePower() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: "start" | "stop" | "restart" | "kill" }) =>
      api.post(`/servers/${id}/power`, { action }),
    onSuccess: (_d, v) => {
      toast.success(`${v.action === "kill" ? "Force stop" : v.action[0]?.toUpperCase() + v.action.slice(1)} requested`);
      void qc.invalidateQueries({ queryKey: ["servers"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function can(server: Server, permission: Permission): boolean {
  return server.permissions.includes(permission);
}
