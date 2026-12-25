import type { ReactNode } from "react";

import { Logo } from "@/components/logo";
import { WorldBackdrop } from "@/components/world-backdrop";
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
      <WorldBackdrop immersive />
      <div className={cn("relative w-full", wide ? "max-w-md" : "max-w-sm")}>
        <div className="enter mb-8 flex justify-center">
          <Logo />
        </div>
        <div className="panel enter p-7 shadow-2xl [animation-delay:80ms]">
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
