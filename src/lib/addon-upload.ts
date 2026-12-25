import { api } from "@/lib/api/client";
import type { AddonKind, AddonUploadResult } from "@/lib/api/types";

export function validateAddonFile(file: Pick<File, "name" | "size">) {
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._+()\[\]-]{0,150}\.jar$/i.test(file.name)) throw new Error("Choose a .jar file with a simple filename.");
  if (file.size === 0 || file.size > 256 * 1024 * 1024) throw new Error("Choose a non-empty JAR file no larger than 256 MB.");
}

export async function uploadAddon(serverId: string, kind: AddonKind, file: File, overwrite: boolean) {
  validateAddonFile(file);
  const data = new FormData();
  data.append("files", file);
  return api.post<AddonUploadResult>(`/servers/${encodeURIComponent(serverId)}/addons/upload?kind=${kind}&overwrite=${overwrite}`, data);
}
