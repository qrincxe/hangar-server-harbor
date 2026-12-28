import { BlockIcon } from "@/components/pixel-art";
import { WorldBackdrop } from "@/components/world-backdrop";
import chickenAsset from "@/assets/chicken-run.webp.asset.json";
import { LIVE } from "@/lib/api/client";

/** An indeterminate connection state, not a percentage or a Minecraft server startup status. */
export function PanelConnecting() {
  return (
    <main className="relative isolate grid min-h-dvh place-items-center overflow-hidden bg-background px-6 py-12">
      <WorldBackdrop immersive />
      <div className="absolute inset-0 bg-background/60" aria-hidden="true" />
      <div role="status" aria-live="polite" className="relative flex w-full max-w-sm flex-col items-center text-center" data-testid="panel-connecting">
        <div className="mc-connect-scene" aria-hidden="true">
          <div className="mc-connect-shadow" />
          <div className="mc-connect-ground">
            {Array.from({ length: 12 }, (_, i) => <BlockIcon key={i} software="vanilla" className="size-6 rounded-none border-0" />)}
          </div>
          <img
            src={LIVE ? "/images/chicken-run.webp" : chickenAsset.url}
            alt=""
            width={176}
            height={320}
            draggable={false}
            fetchPriority="high"
            className="mc-connect-runner"
          />
        </div>
        <p className="mt-4 text-[0.65rem] font-medium uppercase tracking-[0.24em] text-primary">MinePanel</p>
        <h1 className="mt-2 font-pixel text-lg text-foreground sm:text-xl">Connecting to your panel…</h1>
        <p className="mt-2 text-xs text-muted-foreground">Getting your dashboard ready.</p>
        <div className="mt-4 h-1.5 w-40 overflow-hidden border border-primary/25 bg-muted" aria-hidden="true">
          <div className="mc-connect-sweep h-full w-1/3 bg-primary" />
        </div>
      </div>
    </main>
  );
}
