import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, X } from "@/components/icons";

import { LogoMark } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { PREF_TOUR_DONE, readPref, writePref } from "@/lib/prefs";
import type { Role } from "@/lib/api/types";
import { cn } from "@/lib/utils";

interface TourStep {
  id: string;
  /** Value of the `data-tour` attribute to highlight. Without one the card is centred. */
  target?: string;
  title: string;
  body: string;
  placement?: "right" | "bottom" | "top";
  roles?: Role[];
}

const STEPS: TourStep[] = [
  {
    id: "welcome",
    title: "Welcome to MinePanel",
    body: "Here's a one-minute walk through the panel, so you know where everything is. You can leave at any point and replay it later.",
  },
  {
    id: "nav",
    target: "nav",
    placement: "right",
    title: "Find your way around",
    body: "Servers, the machines they run on, the people who can sign in and a log of everything that happened. The Guide has step-by-step help.",
  },
  {
    id: "stats",
    target: "stats",
    placement: "bottom",
    title: "Your infrastructure at a glance",
    body: "Live numbers from your machines: servers running, players online, and how much CPU, memory and storage is in use.",
  },
  {
    id: "charts",
    target: "charts",
    placement: "top",
    title: "Usage over time",
    body: "CPU, memory and network traffic for the last minutes. Hover the charts to read exact values.",
  },
  {
    id: "servers",
    target: "servers",
    placement: "top",
    title: "Your servers",
    body: "Start, restart or stop a server right from the list, and click its address to copy it. Open a server for its console, files, players, plugins and backups.",
  },
  {
    id: "create",
    target: "create",
    placement: "bottom",
    roles: ["admin", "operator"],
    title: "Create a server",
    body: "Pick the software and version, set memory and game options, and MinePanel downloads everything and sets up Java for you.",
  },
  {
    id: "search",
    target: "search",
    placement: "bottom",
    title: "Jump anywhere",
    body: "Press Ctrl K (⌘K on a Mac) to search pages and servers and get there without clicking around.",
  },
  {
    id: "help",
    target: "help",
    placement: "bottom",
    title: "Help is always here",
    body: "Replay this tour or open the getting-started guide from this button whenever you need it.",
  },
];

interface TourApi {
  start: () => void;
  active: boolean;
}

const TourContext = createContext<TourApi>({ start: () => undefined, active: false });

export function useTour() {
  return useContext(TourContext);
}

export function TourProvider({ role, children }: { role: Role; children: ReactNode }) {
  const [index, setIndex] = useState<number | null>(null);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const steps = useMemo(() => STEPS.filter((s) => !s.roles || s.roles.includes(role)), [role]);

  const start = useCallback(() => {
    void navigate({ to: "/dashboard" }).then(() => setIndex(0));
  }, [navigate]);

  const finish = useCallback(() => {
    writePref(PREF_TOUR_DONE, "1");
    setIndex(null);
  }, []);

  // First visit: offer the tour once the dashboard has settled.
  useEffect(() => {
    if (pathname.replace(/\/$/, "") !== "/dashboard" || readPref(PREF_TOUR_DONE)) return;
    const timer = setTimeout(() => setIndex((i) => (i === null && !readPref(PREF_TOUR_DONE) ? 0 : i)), 900);
    return () => clearTimeout(timer);
  }, [pathname]);

  // The tour describes the dashboard; leaving it ends the tour.
  useEffect(() => {
    if (index !== null && pathname.replace(/\/$/, "") !== "/dashboard") setIndex(null);
  }, [index, pathname]);

  const api = useMemo(() => ({ start, active: index !== null }), [start, index]);
  const step = index === null ? undefined : steps[index];

  return (
    <TourContext.Provider value={api}>
      {children}
      {index !== null && step ? (
        <TourOverlay
          step={step}
          index={index}
          total={steps.length}
          onBack={() => setIndex((i) => (i === null ? i : Math.max(0, i - 1)))}
          onNext={() => (index >= steps.length - 1 ? finish() : setIndex(index + 1))}
          onClose={finish}
        />
      ) : null}
    </TourContext.Provider>
  );
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PAD = 8;
const GAP = 14;
const MARGIN = 12;

function findTarget(name: string): Box | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.right <= 0 || r.left >= window.innerWidth) continue;
    return { top: r.top, left: r.left, width: r.width, height: r.height };
  }
  return null;
}

function scrollToTarget(name: string) {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const roomy = r.top >= 90 && r.bottom <= window.innerHeight - 90;
    if (!roomy) el.scrollIntoView({ block: r.height > window.innerHeight * 0.6 ? "start" : "center" });
    return;
  }
}

function placeCard(box: Box | null, card: { width: number; height: number }, prefer: TourStep["placement"]) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const centre = { top: Math.max(MARGIN, (vh - card.height) / 2), left: Math.max(MARGIN, (vw - card.width) / 2) };
  if (!box) return centre;
  const clampX = (x: number) => Math.min(Math.max(MARGIN, x), vw - card.width - MARGIN);
  const clampY = (y: number) => Math.min(Math.max(MARGIN, y), vh - card.height - MARGIN);
  const options = {
    bottom: { fits: box.top + box.height + PAD + GAP + card.height <= vh - MARGIN, top: box.top + box.height + PAD + GAP, left: clampX(box.left + box.width / 2 - card.width / 2) },
    top: { fits: box.top - PAD - GAP - card.height >= MARGIN, top: box.top - PAD - GAP - card.height, left: clampX(box.left + box.width / 2 - card.width / 2) },
    right: { fits: box.left + box.width + PAD + GAP + card.width <= vw - MARGIN, top: clampY(box.top + Math.min(box.height, 220) / 2 - card.height / 2), left: box.left + box.width + PAD + GAP },
  };
  const order = [prefer ?? "bottom", "bottom", "top", "right"] as const;
  for (const side of order) {
    const o = options[side];
    if (o.fits) return { top: o.top, left: o.left };
  }
  return centre;
}

function TourOverlay({
  step,
  index,
  total,
  onBack,
  onNext,
  onClose,
}: {
  step: TourStep;
  index: number;
  total: number;
  onBack: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [cardSize, setCardSize] = useState({ width: 360, height: 220 });
  const [gliding, setGliding] = useState(true);

  // Follow the highlighted element: it can still be loading, and the page can scroll or resize.
  useEffect(() => {
    setGliding(true);
    const settle = setTimeout(() => setGliding(false), 420);
    if (!step.target) {
      setBox(null);
      return () => clearTimeout(settle);
    }
    const target = step.target;
    let frame = 0;
    let scrolled = false;
    const follow = () => {
      const found = findTarget(target);
      if (found && !scrolled) {
        scrolled = true;
        scrollToTarget(target);
      }
      const next = findTarget(target);
      setBox((prev) =>
        prev && next && prev.top === next.top && prev.left === next.left && prev.width === next.width && prev.height === next.height
          ? prev
          : next,
      );
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(settle);
    };
  }, [step.id, step.target]);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const measure = () => setCardSize({ width: el.offsetWidth, height: el.offsetHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [step.id]);

  useEffect(() => {
    nextRef.current?.focus({ preventScroll: true });
  }, [step.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") onNext();
      else if (e.key === "ArrowLeft") onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack, onClose, onNext]);

  const pos = placeCard(box, cardSize, step.placement);
  const spot = box
    ? { top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 }
    : { top: window.innerHeight / 2, left: window.innerWidth / 2, width: 0, height: 0 };
  const last = index === total - 1;
  const first = index === 0;

  return createPortal(
    <div className="enter-fade fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body">
      {/* Blocks clicks on the page while the tour is open. */}
      <div className="absolute inset-0" />
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute rounded-xl shadow-[0_0_0_200vmax_var(--scrim)]",
          box ? "ring-1 ring-primary/70" : "",
          gliding ? "transition-all duration-400 ease-soft" : "",
        )}
        style={spot}
      />
      <div
        ref={cardRef}
        className={cn(
          "panel absolute w-[min(360px,calc(100vw-24px))] bg-popover p-5 shadow-2xl",
          gliding ? "transition-[top,left] duration-400 ease-soft" : "",
        )}
        style={pos}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close tour"
          className="absolute top-3 right-3 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <X className="size-4" />
        </button>
        <div key={step.id} className="enter-slide">
          {first ? <LogoMark className="mb-3 size-9" /> : null}
          <p className="text-xs font-medium text-primary">
            {first ? "Quick tour" : `Step ${index} of ${total - 1}`}
          </p>
          <h2 id="tour-title" className="mt-1 pr-6 text-base font-semibold tracking-tight">
            {step.title}
          </h2>
          <p id="tour-body" className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {step.body}
          </p>
        </div>
        <div className="mt-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1" aria-hidden="true">
            {Array.from({ length: total }, (_, i) => (
              <span
                key={i}
                className={cn("h-1 rounded-full transition-all duration-300", i === index ? "w-4 bg-primary" : i < index ? "w-1.5 bg-primary/50" : "w-1.5 bg-muted-foreground/30")}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {first ? (
              <Button variant="ghost" size="sm" onClick={onClose}>
                Skip
              </Button>
            ) : (
              <Button variant="ghost" size="sm" onClick={onBack}>
                <ArrowLeft /> Back
              </Button>
            )}
            <Button ref={nextRef} size="sm" onClick={onNext}>
              {first ? "Start tour" : last ? "Done" : "Next"} {last ? null : <ArrowRight />}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
