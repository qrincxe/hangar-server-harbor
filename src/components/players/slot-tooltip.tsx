import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";

/**
 * The game's item tooltip: one dark box that follows the pointer over anything marked
 * `data-tip="<key>"` inside `within`. Reaching a slot with the Tab key shows it beside the slot.
 * One box serves every slot, so a grid of hundreds of items stays light.
 */
export function SlotTooltip({ within, render }: { within: RefObject<HTMLElement | null>; render: (key: string) => ReactNode }) {
  const [key, setKey] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const at = useRef({ x: 0, y: 0 });

  const place = () => {
    const el = box.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let x = at.current.x + 14;
    if (x + w > window.innerWidth - 8) x = at.current.x - w - 14;
    const y = Math.min(Math.max(8, at.current.y - h - 10), window.innerHeight - h - 8);
    el.style.transform = `translate(${Math.max(8, x)}px, ${y}px)`;
  };

  useEffect(() => {
    const root = within.current;
    if (!root) return;
    let tabbing = false;
    const keyOf = (t: EventTarget | null) => (t instanceof Element ? (t.closest<HTMLElement>("[data-tip]")?.dataset["tip"] ?? null) : null);
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      at.current = { x: e.clientX, y: e.clientY };
      setKey(keyOf(e.target));
      place();
    };
    const hide = () => setKey(null);
    // Focus handed back by a closing dialog must not pop the tooltip: only the Tab key may.
    const focus = (e: FocusEvent) => {
      if (!tabbing || !(e.target instanceof HTMLElement)) return;
      const r = e.target.getBoundingClientRect();
      at.current = { x: r.right - 8, y: r.top + 4 };
      setKey(keyOf(e.target));
    };
    const keydown = (e: KeyboardEvent) => {
      tabbing = e.key === "Tab";
    };
    const down = () => {
      tabbing = false;
      setKey(null);
    };
    root.addEventListener("pointermove", move);
    root.addEventListener("pointerleave", hide);
    root.addEventListener("pointerdown", down);
    root.addEventListener("focusin", focus);
    root.addEventListener("focusout", hide);
    window.addEventListener("keydown", keydown, true);
    return () => {
      root.removeEventListener("pointermove", move);
      root.removeEventListener("pointerleave", hide);
      root.removeEventListener("pointerdown", down);
      root.removeEventListener("focusin", focus);
      root.removeEventListener("focusout", hide);
      window.removeEventListener("keydown", keydown, true);
    };
  }, [within]);
  useLayoutEffect(place);

  const content = key ? render(key) : null;
  if (!content) return null;
  return createPortal(
    <div ref={box} role="tooltip" className="mc-tooltip">{content}</div>,
    document.body,
  );
}
