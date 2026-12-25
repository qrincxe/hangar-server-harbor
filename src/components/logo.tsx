import { cn } from "@/lib/utils";

/** MinePanel mark: an isometric block whose front face carries server-rack slots. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7", className)} aria-hidden="true">
      <path d="M16 3 28 9.5 16 16 4 9.5Z" className="fill-primary" />
      <path d="M4 9.5 16 16v13L4 22.5Z" className="fill-primary/60" />
      <path d="M28 9.5 16 16v13l12-6.5Z" className="fill-primary/35" />
      <path
        d="M7 15.3l6 3.2M7 19.3l6 3.2"
        className="stroke-background"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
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
