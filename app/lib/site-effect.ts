import { useCallback, useSyncExternalStore } from "react";

// Whether this browser shows the falling effect the owner chose; each
// reader's own choice, on until they turn it off.
const KEY = "site-effect";
const CHANGED = "site-effect-change";

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function useSiteEffectShown() {
  const shown = useSyncExternalStore(subscribe, read, () => true);
  const setShown = useCallback((next: boolean) => {
    try {
      if (next) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, "off");
    } catch {
      // Storage is off: the choice cannot be kept.
    }
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return [shown, setShown] as const;
}
