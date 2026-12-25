import type { ReactNode } from "react";

import { Logo } from "@/components/logo";
import { cn } from "@/lib/utils";

export function AuthFrame({
  title,
  subtitle,
  children,
  wide = false,
  header,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  wide?: boolean;
  header?: ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      {/* Backdrop: a dot grid that fades towards the edges and one slow, faint green light. */}
      <div aria-hidden="true" className="dot-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_72%)]" />
      <div
        aria-hidden="true"
        className="glow-drift pointer-events-none absolute top-1/2 left-1/2 size-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/10 blur-[110px]"
      />
      <div className={cn("relative w-full", wide ? "max-w-md" : "max-w-sm")}>
        <div className="enter mb-8 flex justify-center">
          <Logo />
        </div>
        <div className="panel enter bg-card/90 p-6 shadow-2xl backdrop-blur-sm [animation-delay:80ms]">
          {header}
          <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
        <p className="enter-fade mt-6 text-center text-xs text-muted-foreground [animation-delay:240ms]">
          Your Minecraft Servers. Your Infrastructure. Your Control.
        </p>
      </div>
    </div>
  );
}
