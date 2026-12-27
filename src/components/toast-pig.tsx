import type { ReactNode } from "react";

/** Decorative, offline pixel art: a sleeping crowned pig, not a brand mark. */
export function ToastIcon({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="mc-toast-status">{children}</span>
      <span className="mc-toast-pig" aria-hidden="true">
        <svg viewBox="0 0 50 27" shapeRendering="crispEdges" focusable="false">
          <g className="mc-pig-body">
            <path fill="var(--pig-outline)" d="M8 14h3v-3h17v2h8v-2h9v3h3v11H8v-3H5v-5h3z" />
            <path fill="var(--pig-shadow)" d="M11 13h16v2h8v9H10v-4H7v-2h4z" />
            <path fill="var(--pig-pink)" d="M12 13h15v2h7v7H11v-4H9v-1h3z" />
            <path fill="var(--pig-light)" d="M13 13h13v2H13zm-2 4h3v2h-3z" />
            <path fill="var(--pig-cape)" d="M25 13h8v3h3v7H25z" />
            <path fill="var(--pig-cape-light)" d="M25 13h4v3h-2v5h-2z" />
            <path fill="var(--pig-shadow)" d="M34 13h10v2h2v9H33V14h1z" />
            <path fill="var(--pig-pink)" d="M35 14h9v2h2v6H34v-7h1z" />
            <path fill="var(--pig-light)" d="M36 14h6v2h-6zm-2 2h2v3h-2z" />
            <path fill="var(--pig-shadow)" d="M33 12h3v3h-3zm10 1h2v3h-2z" />
            <path fill="var(--pig-outline)" d="M37 18h3v1h-3z" />
            <path fill="var(--pig-snout)" d="M41 19h7v4h-7z" />
            <path fill="var(--pig-shadow)" d="M42 20h1v1h-1zm3 0h1v1h-1z" />
            <path fill="var(--pig-shadow)" d="M13 22h5v2h-5zm8 0h5v2h-5z" />
            <path fill="var(--pig-outline)" d="M32 6h3v2h2V5h3v3h2V6h3v7H32z" />
            <path fill="var(--pig-gold)" d="M33 7h1v3h4V6h1v4h4V7h1v5H33z" />
            <path fill="var(--pig-gold-light)" d="M33 10h11v1H33z" />
            <path fill="var(--pig-jewel)" d="M37 10h3v2h-3z" />
          </g>
          <g fill="var(--muted-foreground)" className="mc-pig-sleep">
            <path d="M26 5h4v1l-2 2h2v1h-4V8l2-2h-2z" />
            <path d="M19 1h5v1l-3 3h3v1h-5V5l3-3h-3z" />
          </g>
        </svg>
      </span>
    </>
  );
}