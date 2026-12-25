import { cn } from "@/lib/utils";
import logoAsset from "@/assets/minepanel-mark.webp.asset.json";
import { LIVE } from "@/lib/api/client";

/** The supplied grass-block emblem, with a local copy for standalone installations. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <img src={LIVE ? "/images/minepanel-mark.webp" : logoAsset.url} alt="" width={64} height={64} className={cn("size-9 shrink-0 object-contain", className)} />
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-tight">
        Mine<span className="text-primary">Panel</span>
      </span>
    </span>
  );
}
