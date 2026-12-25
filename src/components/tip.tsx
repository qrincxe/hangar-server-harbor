import { useEffect, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

// True while the person is moving through the page with the Tab key. Browsers also report
// "keyboard focus" when a closing menu hands focus back, so that signal can't be used here.
let tabbing = false;
let listening = false;
function watchTabbing() {
  if (listening) return;
  listening = true;
  window.addEventListener("keydown", (e) => { tabbing = e.key === "Tab"; }, true);
  window.addEventListener("pointerdown", () => { tabbing = false; }, true);
}

/**
 * Small hint shown when a control is hovered or reached with the keyboard.
 * Carries its own provider so it works anywhere, including the sign-in pages.
 */
export function Tip({
  label,
  side,
  children,
}: {
  label: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const hovering = useRef(false);
  const keyboard = useRef(false);
  useEffect(watchTabbing, []);

  return (
    <TooltipProvider delayDuration={250}>
      <Tooltip
        open={open}
        onOpenChange={(next) => {
          // Focus handed back by a closing menu or dialog must not pop the hint open:
          // only a pointer resting on the control or keyboard focus may open it.
          if (next && !hovering.current && !keyboard.current) return;
          setOpen(next);
        }}
      >
        <TooltipTrigger
          asChild
          onPointerEnter={() => {
            hovering.current = true;
          }}
          onPointerLeave={() => {
            hovering.current = false;
          }}
          // A click usually opens a menu or dialog, which hides the control from the pointer
          // without a leave event; treat it as the end of the hover.
          onPointerDown={() => {
            hovering.current = false;
          }}
          onFocus={() => {
            keyboard.current = tabbing;
          }}
          onBlur={() => {
            keyboard.current = false;
          }}
        >
          {children}
        </TooltipTrigger>
        <TooltipContent {...(side ? { side } : {})}>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
