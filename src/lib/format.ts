export function formatBytes(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** i;
  return `${value.toFixed(i === 0 ? 0 : digits)} ${units[i] ?? "B"}`;
}

export function formatRate(bytesPerSecond: number): string {
  return `${formatBytes(bytesPerSecond)}/s`;
}

export function formatPercent(value: number): string {
  return `${Math.round(value)}%`;
}

export function ratio(used: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, (used / total) * 100));
}

export function formatUptime(seconds: number): string {
  if (seconds <= 0) return "—";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Java runtime a Minecraft version needs. Mirrors backend/internal/panel/versions.go. */
export function javaFor(version: string): string {
  const parts = version.split(".").map((p) => Number.parseInt(p, 10));
  const major = parts[0] ?? 1;
  const minor = parts[1] ?? 0;
  const patch = parts[2] ?? 0;
  if (major !== 1) return "25";
  if (minor >= 21 || (minor === 20 && patch >= 5)) return "21";
  if (minor >= 17) return "17";
  return "8";
}

export const SOFTWARE_INFO: Record<
  string,
  { label: string; kind: "plugins" | "mods" | "none"; blurb: string }
> = {
  paper: { label: "Paper", kind: "plugins", blurb: "Fast, plugin-ready. The usual choice." },
  purpur: { label: "Purpur", kind: "plugins", blurb: "Paper with extra gameplay options." },
  vanilla: { label: "Vanilla", kind: "none", blurb: "The official, unmodified server." },
  spigot: { label: "Spigot", kind: "plugins", blurb: "Classic plugin server." },
  fabric: { label: "Fabric", kind: "mods", blurb: "Lightweight modern mod loader." },
  forge: { label: "Forge", kind: "mods", blurb: "The long-standing mod loader." },
  neoforge: { label: "NeoForge", kind: "mods", blurb: "Community fork of Forge." },
  quilt: { label: "Quilt", kind: "mods", blurb: "Fabric-compatible mod loader." },
};
