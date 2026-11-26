"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from "react";

type Point = { x: number; y: number };
type Cloud = { bounds: DOMRect; mobile: boolean };
type Sequence = { target: string; origin: Point; lite: boolean; history: boolean; cloud?: Cloud };
const isWorkspace = (path: string) => path === "/workspace" || path.startsWith("/workspace/");
const motionQuery = "(prefers-reduced-motion: reduce), (update: slow)";
const motionOK = () => !document.hidden && !matchMedia(motionQuery).matches;
const Navigation = createContext<((href: string) => boolean) | null>(null);
function reducedQuality() {
  // The full handoff can stall on the Radeon above this physical pixel budget
  // even when the smaller, steady-state hero canvas reports full quality.
  const scale = window.devicePixelRatio || 1;
  return innerWidth * innerHeight * scale ** 2 > 1_600_000 ||
    document.querySelector('[data-quality="balanced"], [data-quality="low"]') !== null;
}

function visibleCloud(): Cloud | undefined {
  const plate = document.querySelector(".hero__plate");
  const bounds = plate?.getBoundingClientRect();
  if (!plate || !bounds || bounds.bottom < 0 || bounds.top >= innerHeight) return;
  return { bounds, mobile: matchMedia("(max-width: 600px)").matches };
}

function nodePoint(): Point {
  const network = document.querySelector("[data-network-origin]")?.getBoundingClientRect();
  if (network && network.bottom > 0 && network.top < innerHeight) {
    return { x: network.left + network.width / 2, y: network.top + network.height / 2 };
  }
  const cloud = visibleCloud();
  if (cloud) {
    return {
      x: cloud.bounds.left + cloud.bounds.width * (cloud.mobile ? .551 : .538),
      y: cloud.bounds.top + cloud.bounds.height * (cloud.mobile ? .38 : .464),
    };
  }
  return { x: innerWidth * .58, y: innerHeight * .48 };
}

function SignalTrails({ cloud, origin }: { cloud: Cloud; origin: Point }) {
  const trails = cloud.mobile
    ? [[12, 67, 31, 50, -30], [65, 22, 60, 29, 115], [83, 48, 69, 47, 204]]
    : [[29, 56, 43, 49, -15], [64, 18, 59, 34, 112], [86, 45, 69, 49, 184]];
  return (
    <div className="arrival-traces" style={{ left: origin.x, top: origin.y }}>
      {trails.map(([x, y, midX, midY, angle], index) => (
        <div className="arrival-packet" key={x} style={{
          "--from-x": `${cloud.bounds.left + cloud.bounds.width * x / 100 - origin.x}px`,
          "--from-y": `${cloud.bounds.top + cloud.bounds.height * y / 100 - origin.y}px`,
          "--mid-x": `${cloud.bounds.left + cloud.bounds.width * midX / 100 - origin.x}px`,
          "--mid-y": `${cloud.bounds.top + cloud.bounds.height * midY / 100 - origin.y}px`,
          "--packet-angle": `${angle}deg`,
          "--trace-delay": `${index * 18}ms`,
        } as CSSProperties} />
      ))}
    </div>
  );
}

export function NetworkLink({ href, onNavigate, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const animate = useContext(Navigation);
  return <Link {...props} href={href} onNavigate={(event) => {
    onNavigate?.(event);
    if (animate?.(href)) event.preventDefault();
  }} />;
}

export function Arrival({ children }: { children: ReactNode }) {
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

  function navigate(target: string) {
    if (sequence) return true;
    if (!motionOK() || isWorkspace(target) === isWorkspace(current.current)) return false;
    setSequence({ target, origin: nodePoint(), lite: reducedQuality(), history: false, cloud: visibleCloud() });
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
      surface.style.setProperty("--arrival-dx", `${sequence.origin.x - point.x}px`);
      surface.style.setProperty("--arrival-dy", `${sequence.origin.y - point.y}px`);
      surface.style.setProperty("--arrival-x", `${point.x}px`);
      surface.style.setProperty("--arrival-y", `${point.y}px`);
      surface.dataset.phase = "reveal";
      after(sequence.history || sequence.lite ? 220 : 280, end);
    }
    function skip() {
      if (motion.matches || document.hidden) {
        push();
        end();
      }
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      push();
      end();
    };

    surface.style.setProperty("--arrival-x", `${sequence.origin.x}px`);
    surface.style.setProperty("--arrival-y", `${sequence.origin.y}px`);
    surface.dataset.phase = sequence.history ? "bridge" : "enter";
    document.documentElement.dataset.arrival = "active";
    startReveal.current = reveal;
    if (sequence.history) reveal();
    else after(sequence.lite ? 285 : 365, push);
    after(1250, () => { if (!revealed) end(); });
    motion.addEventListener("change", skip);
    document.addEventListener("visibilitychange", skip);
    window.addEventListener("keydown", escape);
    return () => {
      timers.forEach(clearTimeout);
      startReveal.current = null;
      delete document.documentElement.dataset.arrival;
      motion.removeEventListener("change", skip);
      document.removeEventListener("visibilitychange", skip);
      window.removeEventListener("keydown", escape);
    };
  }, [sequence, router]);

  return (
    <Navigation.Provider value={navigate}>
      {children}
      {sequence && <div className="arrival-overlay" ref={overlay} aria-hidden="true"
        data-lite={sequence.lite ? "" : undefined} data-history={sequence.history ? "" : undefined}>
        {sequence.cloud && <SignalTrails cloud={sequence.cloud} origin={sequence.origin} />}
        <div className="arrival-veil" />
        <div className="arrival-node" />
      </div>}
    </Navigation.Provider>
  );
}
