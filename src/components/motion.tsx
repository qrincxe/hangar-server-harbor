import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";

/** A number that eases to each new value instead of jumping. */
export function AnimatedNumber({
  value,
  format = (v) => String(Math.round(v)),
  duration = 700,
}: {
  value: number;
  format?: (value: number) => string;
  duration?: number;
}) {
  const [shown, setShown] = useState(value);
  const current = useRef(value);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.current = value;
      setShown(value);
      return;
    }
    const from = current.current;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = p === 1 ? value : from + (value - from) * eased;
      current.current = v;
      setShown(v);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  return <span className="tabular">{format(shown)}</span>;
}

/**
 * Position of a sliding highlight under the active item of a row of tabs. Put the returned ref on
 * the row and mark the active child with `data-active="true"`.
 */
export function useSlidingIndicator<T extends HTMLElement>(activeKey: string): [RefObject<T | null>, CSSProperties] {
  const ref = useRef<T | null>(null);
  const [box, setBox] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const row = ref.current;
    if (!row) return;
    const measure = () => {
      const el = row.querySelector<HTMLElement>('[data-active="true"]');
      if (!el) return setBox(null);
      setBox({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [activeKey]);

  return [
    ref,
    box
      ? { transform: `translateX(${box.left}px)`, width: box.width, opacity: 1 }
      : { opacity: 0, width: 0 },
  ];
}
