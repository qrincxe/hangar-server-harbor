import { useCallback, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { api, errorMessage } from "@/lib/api/client";
import type { PlayerActionName, PlayerActionParams, PlayerDetail } from "@/lib/api/types";
import { playerAction } from "@/lib/players";

/**
 * One player's details. A running server keeps players in memory, so the first look and every
 * asked-for refresh have it save first; the quiet background re-reads don't.
 */
export function usePlayerDetail(serverId: string, uuid: string) {
  const fresh = useRef(true);
  const query = useQuery({
    queryKey: ["player", serverId, uuid],
    queryFn: () => {
      const save = fresh.current;
      fresh.current = false;
      return api.get<PlayerDetail>(`/servers/${serverId}/roster/player?uuid=${encodeURIComponent(uuid)}${save ? "&fresh=1" : ""}`);
    },
    refetchInterval: 20000,
  });
  const { refetch } = query;
  const refresh = useCallback(() => {
    fresh.current = true;
    return refetch();
  }, [refetch]);
  return { query, refresh };
}

export interface ActInput {
  action: PlayerActionName;
  params?: PlayerActionParams;
  /** Shown when the server accepts the action. */
  done: string;
}

/** Sends player actions, reports the result, and re-reads the player once the game has applied it. */
export function usePlayerAct(serverId: string, player: { uuid: string; name: string }, refresh: () => unknown) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: ActInput) => playerAction(serverId, player, v.action, v.params),
    onSuccess: (_d, v) => {
      toast.success(v.done);
      // The game applies commands on its next tick; give it a moment before saving and reading.
      window.setTimeout(() => {
        void refresh();
        void qc.invalidateQueries({ queryKey: ["player-history", serverId, player.uuid] });
        void qc.invalidateQueries({ queryKey: ["roster", serverId] });
      }, 400);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export type PlayerAct = ReturnType<typeof usePlayerAct>;
