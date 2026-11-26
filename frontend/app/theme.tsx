"use client";

import { useEffect, useSyncExternalStore } from "react";

const key = "swarmcloud-theme";
const changed = "swarmcloud-theme-change";

function currentTheme() {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function subscribe(notify: () => void) {
  window.addEventListener(changed, notify);
  return () => window.removeEventListener(changed, notify);
}

export function useTheme() {
  return useSyncExternalStore(subscribe, currentTheme, () => "dark");
}

export function ThemeToggle() {
  const theme = useTheme();
  const light = theme === "light";

  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", light ? "#f2f7f7" : "#06090b");
  }, [light]);

  function toggle() {
    const next = currentTheme() === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(key, next); } catch {}
    window.dispatchEvent(new Event(changed));
  }

  return (
    <button className="theme-toggle" type="button" onClick={toggle} aria-pressed={light} aria-label="Light theme">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" aria-hidden="true">
        {light
          ? <path d="M20.6 14.4a8.9 8.9 0 0 1-11-11 9 9 0 1 0 11 11Z" />
          : <><circle cx="12" cy="12" r="3.7" /><path d="M12 2.8v2.1m0 14.2v2.1M2.8 12h2.1m14.2 0h2.1M5.5 5.5 7 7m10 10 1.5 1.5m0-13L17 7M7 17l-1.5 1.5" /></>}
      </svg>
    </button>
  );
}
