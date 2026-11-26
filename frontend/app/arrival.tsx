"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useTheme } from "./theme";

type Point = { x: number; y: number };
type Sequence = { target: string; origin: Point; lite: boolean; history: boolean };
const isWorkspace = (path: string) => path === "/workspace" || path.startsWith("/workspace/");
const motionQuery = "(prefers-reduced-motion: reduce), (update: slow)";
const motionOK = () => !document.hidden && !matchMedia(motionQuery).matches;
const Navigation = createContext<((href: string) => boolean) | null>(null);
const reducedQuality = () => document.querySelector('[data-quality="balanced"], [data-quality="low"]') !== null;

function nodePoint(): Point {
  const network = document.querySelector("[data-network-origin]")?.getBoundingClientRect();
  if (network && network.bottom > 0 && network.top < innerHeight) {
    return { x: network.left + network.width / 2, y: network.top + network.height / 2 };
  }
  const cloud = document.querySelector(".hero__stage")?.getBoundingClientRect();
  if (cloud && cloud.bottom > 0 && cloud.top < innerHeight) {
    return { x: cloud.left + cloud.width * .54, y: Math.min(innerHeight * .86, cloud.top + cloud.height * .46) };
  }
  return { x: innerWidth * .58, y: innerHeight * .48 };
}

export function NetworkLink({ href, onNavigate, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const animate = useContext(Navigation);
  return <Link {...props} href={href} onNavigate={(event) => {
    onNavigate?.(event);
    if (animate?.(href)) event.preventDefault();
  }} />;
}

export function Arrival({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const router = useRouter();
  const path = usePathname();
  const current = useRef(path);
  const [sequence, setSequence] = useState<Sequence | null>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const startReveal = useRef<(() => void) | null>(null);

  useEffect(() => {
    current.current = path;
    const frame = requestAnimationFrame(() => startReveal.current?.());
    return () => cancelAnimationFrame(frame);
  }, [path]);

  useEffect(() => {
    if (!motionOK()) return;
    const image = new Image();
    image.src = `/images/arrival-field-${theme}.webp`;
    void image.decode().catch(() => {});
  }, [theme]);

  function navigate(target: string) {
    if (sequence) return true;
    if (!motionOK() || isWorkspace(target) === isWorkspace(current.current)) return false;
    setSequence({ target, origin: nodePoint(), lite: reducedQuality(), history: false });
    return true;
  }

  useEffect(() => {
    const onHistory = () => {
      const target = location.pathname;
      if (isWorkspace(target) !== isWorkspace(current.current) && motionOK()) {
        setSequence({ target, origin: nodePoint(), lite: true, history: true });
      } else {
        setSequence(null);
      }
    };
    window.addEventListener("popstate", onHistory);
    return () => window.removeEventListener("popstate", onHistory);
  }, []);

  useEffect(() => {
    const surface = overlay.current;
    if (!sequence || !surface) return;
    let navigated = sequence.history;
    let revealed = false;
    const timers: number[] = [];
    const motion = matchMedia(motionQuery);
    const after = (duration: number, callback: () => void) => timers.push(window.setTimeout(callback, duration));
    function push() {
      if (!sequence || navigated) return;
      navigated = true;
      router.push(sequence.target);
    }
    function end() {
      setSequence(null);
      if (sequence && !sequence.history && current.current === sequence.target) {
        document.querySelector<HTMLElement>("[data-workspace-title], #main-content")?.focus({ preventScroll: true });
      }
    }
    function reveal() {
      if (!surface || !sequence || revealed || current.current !== sequence.target) return;
      revealed = true;
      const point = nodePoint();
      surface.style.setProperty("--arrival-x", `${point.x}px`);
      surface.style.setProperty("--arrival-y", `${point.y}px`);
      surface.dataset.phase = "reveal";
      after(sequence.history ? 250 : sequence.lite ? 310 : 382, end);
    }
    function skip() {
      if (motion.matches || document.hidden) {
        push();
        end();
      }
    }

    surface.style.setProperty("--arrival-x", `${sequence.origin.x}px`);
    surface.style.setProperty("--arrival-y", `${sequence.origin.y}px`);
    surface.dataset.phase = sequence.history ? "bridge" : "enter";
    document.documentElement.dataset.arrival = "active";
    startReveal.current = reveal;
    if (sequence.history) reveal();
    else after(sequence.lite ? 440 : 610, push);
    after(1800, () => { if (!revealed) end(); });
    motion.addEventListener("change", skip);
    document.addEventListener("visibilitychange", skip);
    return () => {
      timers.forEach(clearTimeout);
      startReveal.current = null;
      delete document.documentElement.dataset.arrival;
      motion.removeEventListener("change", skip);
      document.removeEventListener("visibilitychange", skip);
    };
  }, [sequence, router]);

  return (
    <Navigation.Provider value={navigate}>
      {children}
      {sequence && <div className="arrival-overlay" ref={overlay} aria-hidden="true"
        data-lite={sequence.lite ? "" : undefined} data-history={sequence.history ? "" : undefined}>
        <div className="arrival-veil" />
        <img className="arrival-field" src={`/images/arrival-field-${theme}.webp`} alt="" width={1024} height={1024} />
      </div>}
    </Navigation.Provider>
  );
}
