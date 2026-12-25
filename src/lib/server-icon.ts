import { api } from "@/lib/api/client";
import type { FileEntry } from "@/lib/api/types";

export function validateIconFile(file: Pick<File, "type" | "size">) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Choose a PNG, JPG or WebP image.");
  if (file.size > 5 * 1024 * 1024) throw new Error("Choose an image smaller than 5 MB.");
}

/** Called only from the file picker; Minecraft requires a 64×64 PNG. */
export async function prepareServerIcon(file: File): Promise<{ file: File; preview: string }> {
  validateIconFile(file);
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Your browser couldn't prepare this image.");
    const side = Math.min(bitmap.width, bitmap.height);
    ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 64, 64);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error("Couldn't convert this image.")), "image/png"));
    return { file: new File([blob], "server-icon.png", { type: "image/png" }), preview: canvas.toDataURL("image/png") };
  } finally {
    bitmap.close();
  }
}

export async function uploadServerIcon(serverId: string, file: File) {
  const data = new FormData();
  data.append("files", file, "server-icon.png");
  const base = `/servers/${encodeURIComponent(serverId)}/files`;
  const result = await api.post<{ ok: boolean }>(`${base}/upload?path=`, data);
  const files = await api.get<FileEntry[]>(`${base}?path=`);
  if (!files.some((entry) => entry.name === "server-icon.png" && !entry.dir && entry.size > 0)) {
    throw new Error("The upload finished, but server-icon.png wasn't found in the main server folder. Please try saving it again.");
  }
  return result;
}