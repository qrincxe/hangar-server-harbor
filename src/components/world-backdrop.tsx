import scenery from "@/assets/overworld.webp.asset.json";
import welcomeScenery from "@/assets/welcome-base.webp.asset.json";
import { LIVE } from "@/lib/api/client";
import { cn } from "@/lib/utils";

/** Decorative Minecraft-inspired artwork, never a claim about a user's server world. */
export function WorldBackdrop({ immersive = false, panel = false, welcome = false }: { immersive?: boolean; panel?: boolean; welcome?: boolean }) {
  return (
    <div aria-hidden="true" data-testid={panel ? "panel-world" : undefined} className={panel ? "panel-world" : "pointer-events-none absolute inset-0 overflow-hidden"}>
      <img
        src={welcome ? (LIVE ? "/images/welcome-base.webp" : welcomeScenery.url) : (LIVE ? "/images/overworld.webp" : scenery.url)}
        alt=""
        width={1792}
        height={1008}
        fetchPriority="high"
        className={cn("size-full object-cover object-center", immersive ? "opacity-60" : "opacity-90")}
        data-testid="minecraft-scenery"
      />
      <div className={cn("absolute inset-0", panel ? "panel-world-shade" : immersive ? "world-vignette" : "world-shade")} />
    </div>
  );
}