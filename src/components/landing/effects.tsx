import { useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/tip";
import { tileImage } from "./voxel-icons";

/** A card that leans toward the mouse, with a soft highlight that follows it. */
export function Tilt({ className, children, strength = 7 }: { className?: string; children: ReactNode; strength?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const box = el.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width, y = (e.clientY - box.top) / box.height;
    el.style.setProperty("--tilt-x", `${((0.5 - y) * strength).toFixed(2)}deg`);
    el.style.setProperty("--tilt-y", `${((x - 0.5) * strength).toFixed(2)}deg`);
    el.style.setProperty("--glare-x", `${(x * 100).toFixed(1)}%`);
    el.style.setProperty("--glare-y", `${(y * 100).toFixed(1)}%`);
    el.dataset["tilting"] = "true";
  };
  const leave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--tilt-x", "0deg");
    el.style.setProperty("--tilt-y", "0deg");
    delete el.dataset["tilting"];
  };
  return <div ref={ref} className={cn("landing-tilt", className)} onPointerMove={move} onPointerLeave={leave}>{children}</div>;
}

/** Content that rises into place the first time it scrolls into view. */
export function Reveal({ className, children, delay = 0 }: { className?: string; children: ReactNode; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"plain" | "waiting" | "shown">("plain");
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.92) return;
    setState("waiting");
    const observer = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) { setState("shown"); observer.disconnect(); } }, { rootMargin: "0px 0px -8% 0px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className={cn("landing-reveal", className)} data-reveal={state} style={{ "--reveal-delay": `${delay}ms` } as CSSProperties}>{children}</div>;
}

function useTiles(id: number) {
  const [tiles, setTiles] = useState<[string, string, string] | null>(null);
  useEffect(() => { setTiles([tileImage(id, 0), tileImage(id, 1), tileImage(id, 2)]); }, [id]);
  return tiles;
}

/** A row of block faces, used as the ground line between sections. */
export function BlockStrip({ block, className }: { block: number; className?: string }) {
  const tiles = useTiles(block);
  return <div aria-hidden="true" className={cn("landing-strip", className)} style={tiles ? { backgroundImage: `url(${tiles[1]})` } : undefined} />;
}

/** A real six-sided block that turns slowly. */
export function Cube({ block, className, spin = true, size }: { block: number; className?: string; spin?: boolean; size?: number }) {
  const tiles = useTiles(block);
  const face = (i: 0 | 1 | 2): CSSProperties | undefined => (tiles ? { backgroundImage: `url(${tiles[i]})` } : undefined);
  return (
    <div aria-hidden="true" className={cn("landing-cube", className)} data-spin={spin} style={size ? ({ "--s": `${size}px` } as CSSProperties) : undefined}>
      <div className="landing-cube-body">
        <i className="f" style={face(1)} /><i className="b" style={face(1)} /><i className="l" style={face(1)} /><i className="r" style={face(1)} /><i className="t" style={face(0)} /><i className="d" style={face(2)} />
      </div>
    </div>
  );
}

/** A block you can break: each click pops it and the next one from the list takes its place. */
export function MineCube({ blocks, label, className, size }: { blocks: readonly number[]; label: string; className?: string; size?: number }) {
  const [hits, setHits] = useState(0);
  return (
    <Tip label={label}>
      <button type="button" aria-label={label} className={cn("landing-mine", className)} onClick={() => setHits((n) => n + 1)}>
        <Cube key={hits} block={blocks[hits % blocks.length] ?? 0} {...(hits > 0 ? { className: "landing-pop" } : {})} {...(size ? { size } : {})} />
      </button>
    </Tip>
  );
}

/** Scrolling is digging: an experience bar fills across the top and a height readout counts down to bedrock. */
export function ScrollDepth() {
  const bar = useRef<HTMLDivElement>(null);
  const [y, setY] = useState(64);
  useEffect(() => {
    const update = () => {
      const room = document.documentElement.scrollHeight - window.innerHeight;
      const done = room > 0 ? Math.min(1, Math.max(0, window.scrollY / room)) : 0;
      bar.current?.style.setProperty("--xp", done.toFixed(4));
      setY(Math.round(64 - done * 123));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => { window.removeEventListener("scroll", update); window.removeEventListener("resize", update); };
  }, []);
  return (
    <div aria-hidden="true">
      <div ref={bar} className="landing-xp"><i /></div>
      <span className="landing-depth" data-deep={y < 0}>Y {y}</span>
    </div>
  );
}
