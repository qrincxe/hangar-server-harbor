import { BlockIcon } from "@/components/pixel-art";
import { WorldBackdrop } from "@/components/world-backdrop";

/** An indeterminate connection state, not a percentage or a Minecraft server startup status. */
export function PanelConnecting() {
  return (
    <main className="relative isolate grid min-h-dvh place-items-center overflow-hidden bg-background px-6 py-12">
      <WorldBackdrop immersive />
      <div className="absolute inset-0 bg-background/60" aria-hidden="true" />
      <div role="status" aria-live="polite" className="relative flex w-full max-w-sm flex-col items-center text-center" data-testid="panel-connecting">
        <div className="mc-connect-scene" aria-hidden="true">
          <div className="mc-connect-shadow" />
          <svg viewBox="0 0 64 48" shapeRendering="crispEdges" className="mc-connect-runner">
            <g className="mc-connect-leg mc-connect-leg-back" fill="var(--pig-shadow)">
              <path d="M14 30h6v11h-6zm23 0h6v11h-6z" />
              <path fill="var(--pig-outline)" d="M14 38h6v3h-6zm23 0h6v3h-6z" />
            </g>
            <g className="mc-connect-leg mc-connect-leg-front" fill="var(--pig-pink)">
              <path d="M20 30h6v11h-6zm23 0h6v11h-6z" />
              <path fill="var(--pig-outline)" d="M20 38h6v3h-6zm23 0h6v3h-6z" />
            </g>
            <g className="mc-connect-body">
              <path fill="var(--pig-shadow)" d="M7 21h5v3H7zm5-3h31v16H12z" />
              <path fill="var(--pig-pink)" d="M14 19h28v13H14z" />
              <path fill="var(--pig-light)" d="M14 19h28v3H14z" />
              <path fill="var(--pig-cape)" d="M17 18h19v4h-3v5h-6v3H16z" />
              <path fill="var(--pig-cape-light)" d="M18 19h15v2H18z" />
              <path fill="var(--pig-shadow)" d="M39 15h15v17H39z" />
              <path fill="var(--pig-pink)" d="M41 16h13v14H41z" />
              <path fill="var(--pig-light)" d="M41 16h13v3H41z" />
              <path fill="var(--pig-shadow)" d="M40 14h4v6h-4z" />
              <path fill="var(--pig-outline)" d="M48 21h2v3h-2z" />
              <path fill="var(--pig-snout)" d="M51 24h8v6h-8z" />
              <path fill="var(--pig-shadow)" d="M55 26h2v2h-2z" />
              <path fill="var(--pig-outline)" d="M39 9h4v3h3V7h3v5h3V9h4v7H39z" />
              <path fill="var(--pig-gold)" d="M40 10h2v3h5V8h1v5h5v-3h2v5H40z" />
              <path fill="var(--pig-gold-light)" d="M40 13h15v1H40z" />
              <path fill="var(--pig-jewel)" d="M46 13h3v2h-3z" />
            </g>
          </svg>
          <div className="mc-connect-ground">
            {Array.from({ length: 12 }, (_, i) => <BlockIcon key={i} software="vanilla" className="size-8 rounded-none border-0" />)}
          </div>
        </div>
        <p className="mt-6 text-xs font-medium uppercase tracking-[0.24em] text-primary">MinePanel</p>
        <h1 className="mt-2 font-pixel text-2xl text-foreground sm:text-3xl">Connecting to your panel…</h1>
        <p className="mt-3 text-sm text-muted-foreground">Getting your dashboard ready.</p>
        <div className="mt-6 h-2 w-48 overflow-hidden border border-primary/25 bg-muted" aria-hidden="true">
          <div className="mc-connect-sweep h-full w-1/3 bg-primary" />
        </div>
      </div>
    </main>
  );
}