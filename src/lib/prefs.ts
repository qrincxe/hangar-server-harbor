import { useCallback, useSyncExternalStore } from "react";

// Small per-browser interface preferences (tour seen, guide hidden). Nothing about the panel's
// servers or accounts is ever kept here.
const EVENT = "minepanel:prefs";

export const PREF_TOUR_DONE = "minepanel.tour.done";
export const PREF_GUIDE_HIDDEN = "minepanel.guide.hidden";

export function readPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writePref(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage can be blocked; the preference then simply doesn't persist.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Reads a preference reactively. `undefined` until the browser has loaded. */
export function usePref(key: string): [string | null | undefined, (value: string | null) => void] {
  const value = useSyncExternalStore<string | null | undefined>(
    subscribe,
    () => readPref(key),
    () => undefined,
  );
  const set = useCallback((v: string | null) => writePref(key, v), [key]);
  return [value, set];
}
