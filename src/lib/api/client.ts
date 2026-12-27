// HTTP client for the MinePanel backend.
//
// The self-hosted build sets VITE_MINEPANEL_LIVE=1 and talks to the real panel API on the same
// origin. Without that flag (the Lovable preview, which has no VPS behind it) every call is
// answered by the clearly separated sample data in ./demo.ts and the UI shows a demo banner.

import { imageType } from "@/lib/file-preview";
export const LIVE = import.meta.env["VITE_MINEPANEL_LIVE"] === "1";
const BASE = "/api/v1";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!LIVE) {
    const { demoRequest } = await import("./demo");
    return (await demoRequest(method, path, body)) as T;
  }
  const headers: Record<string, string> = { "X-Requested-With": "MinePanel" };
  const init: RequestInit = { method, credentials: "same-origin", headers };
  if (body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(BASE + path, init);
  } catch {
    throw new ApiError(0, "Can't reach the panel service. Check that MinePanel is running.");
  }
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (!res.ok) {
    const message =
      json && typeof json === "object" && "error" in json && typeof json.error === "string"
        ? json.error
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return json as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body ?? {}),
  delete: <T>(path: string) => request<T>("DELETE", path),
  /** Preview only recognised image files, through the authenticated file API. Never navigate to uploaded markup. */
  previewImage: async (path: string): Promise<string> => {
    const name = new URLSearchParams(path.split("?")[1] ?? "").get("path") ?? "";
    const type = imageType(name);
    if (!type) throw new Error("This image format isn't supported");
    if (!LIVE) {
      const result = await request<{ content: string }>("GET", path.replace("/download?", "/content?"));
      if (!result.content.startsWith(`data:${type};base64,`)) throw new Error("No image preview is available for this demo file. Upload an image to preview it.");
      return result.content;
    }
    const response = await fetch(BASE + path, { credentials: "same-origin", headers: { "X-Requested-With": "MinePanel" }, cache: "no-store" });
    if (!response.ok) throw new ApiError(response.status, "Couldn't load this image");
    const limit = 10 * 1024 * 1024;
    if (Number(response.headers.get("Content-Length")) > limit) throw new Error("Image previews are limited to 10 MB. Download this image instead.");
    const blob = await response.blob();
    if (blob.size > limit) throw new Error("Image previews are limited to 10 MB. Download this image instead.");
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Couldn't read this image"));
      reader.onerror = () => reject(new Error("Couldn't read this image"));
      reader.readAsDataURL(new Blob([blob], { type }));
    });
  },
  /** Read an icon through the same authenticated file API, never a public asset host. */
  fileImage: async (path: string): Promise<string> => {
    if (!LIVE) {
      const result = await request<{ content: string }>("GET", path.replace("/download?", "/content?"));
      if (!result.content.startsWith("data:image/png;base64,")) throw new Error("No preview is available for this icon.");
      return result.content;
    }
    const response = await fetch(BASE + path, { credentials: "same-origin", headers: { "X-Requested-With": "MinePanel" }, cache: "no-store" });
    if (!response.ok) throw new ApiError(response.status, "Couldn't load the saved server icon.");
    const blob = await response.blob();
    if (blob.size > 5 * 1024 * 1024) throw new Error("This server icon is too large to preview.");
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Couldn't read this icon."));
      reader.onerror = () => reject(new Error("Couldn't read this icon."));
      reader.readAsDataURL(new Blob([blob], { type: "image/png" }));
    });
  },
  /** Direct URL for file downloads. Only meaningful against a real panel. */
  downloadUrl: (path: string) => (LIVE ? BASE + path : null),
};

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

export type ConsoleState = "connecting" | "open" | "closed";

export interface ConsoleHandle {
  send: (command: string) => void;
  close: () => void;
}

/** Live console stream. WebSocket against a real panel, a labelled sample stream in the demo. */
export function openConsole(
  serverId: string,
  on: { line: (line: string) => void; state: (state: ConsoleState) => void },
): ConsoleHandle {
  if (!LIVE) {
    let handle: ConsoleHandle | null = null;
    let closed = false;
    void import("./demo").then(({ demoConsole }) => {
      if (closed) return;
      handle = demoConsole(serverId, on);
    });
    return {
      send: (c) => handle?.send(c),
      close: () => {
        closed = true;
        handle?.close();
      },
    };
  }
  let ws: WebSocket | null = null;
  let stopped = false;
  let retry = 1000;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const connect = () => {
    on.state("connecting");
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${proto}//${window.location.host}${BASE}/servers/${serverId}/console`);
    ws.onopen = () => {
      retry = 1000;
      on.state("open");
    };
    ws.onmessage = (event) => {
      if (typeof event.data === "string") on.line(event.data);
    };
    ws.onclose = () => {
      on.state("closed");
      if (stopped) return;
      timer = setTimeout(connect, retry);
      retry = Math.min(retry * 2, 10000);
    };
  };
  connect();
  return {
    send: (command) => {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(command);
    },
    close: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    },
  };
}
