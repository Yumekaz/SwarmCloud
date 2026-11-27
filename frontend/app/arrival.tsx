"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { pointAt, type Curve } from "./tile-choreography";

type Point = { x: number; y: number };
type Navigation = { path: string; origin: Point | null; compact: boolean; animate: boolean; expires: number };
type Trigger = { pointer: boolean; source: HTMLElement };
const Entry = createContext<((href: string, trigger: Trigger | null) => void) | null>(null);
const isWorkspace = (path: string) => path === "/workspace" || path.startsWith("/workspace/");
const motionAllowed = () => !document.hidden && !matchMedia("(prefers-reduced-motion: reduce), (update: slow)").matches;

function visible(point: Point) {
  return point.x > 0 && point.x < innerWidth && point.y > 0 && point.y < innerHeight;
}

function anchor(trigger?: HTMLElement): Point | null {
  const source = trigger?.closest("[data-signal-scope]")?.querySelector("[data-signal-source]");
  const node = (source ?? document.querySelector("[data-network-origin]"))?.getBoundingClientRect();
  if (node) {
    const point = { x: node.left + node.width / 2, y: node.top + node.height / 2 };
    return visible(point) ? point : null;
  }

  const cloud = document.querySelector(".hero__plate")?.getBoundingClientRect();
  if (!cloud) return null;
  const mobile = matchMedia("(max-width: 600px)").matches;
  const point = {
    x: cloud.left + cloud.width * (mobile ? .551 : .538),
    y: cloud.top + cloud.height * (mobile ? .38 : .464),
  };
  return visible(point) ? point : null;
}

function trajectory(from: Point, to: Point) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const bend = Math.min(86, Math.abs(dx) * .2 + Math.abs(dy) * .12);
  const curve: Curve = [
    from,
    { x: from.x + dx * .28, y: from.y + dy * .06 - bend },
    { x: to.x - dx * .18, y: to.y - dy * .2 - bend },
    to,
  ];
  return (t: number) => pointAt(curve, t);
}

function frames(point: (t: number) => Point) {
  let heading = 0;
  return Array.from({ length: 12 }, (_, index) => {
    const t = index / 11;
    const position = point(t);
    const a = point(Math.max(0, t - .025));
    const b = point(Math.min(1, t + .025));
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const turn = 2 * Math.PI;
    heading = angle + Math.round((heading - angle) / turn) * turn;
    const scale = t < .7 ? 1 : 1 - (t - .7);
    return {
      transform: `translate3d(${position.x}px,${position.y}px,0) rotate(${heading}rad) scale(${scale})`,
      opacity: index === 0 || index === 11 ? 0 : 1,
    };
  });
}

export function NetworkLink({ href, onClick, onNavigate, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const prepare = useContext(Entry);
  const trigger = useRef<Trigger | null>(null);
  return (
    <Link {...props} href={href} onClick={(event) => {
      trigger.current = { pointer: event.detail > 0, source: event.currentTarget };
      onClick?.(event);
    }} onNavigate={(event) => {
      prepare?.(href, trigger.current);
      trigger.current = null;
      onNavigate?.(event);
    }} />
  );
}

export function Arrival({ children }: { children: ReactNode }) {
  const path = usePathname();
  const pending = useRef<Navigation | null>(null);
  const signal = useRef<HTMLSpanElement>(null);

  function prepare(href: string, trigger: Trigger | null) {
    const target = new URL(href, location.href).pathname;
    if (isWorkspace(target) === isWorkspace(path)) return;
    const animate = Boolean(trigger?.pointer) && motionAllowed();
    const physicalPixels = innerWidth * innerHeight * (devicePixelRatio || 1) ** 2;
    const overloaded = document.querySelector('[data-quality="balanced"], [data-quality="low"]');
    pending.current = {
      path: target,
      origin: animate ? anchor(trigger?.source) : null,
      compact: physicalPixels > 1_600_000 || Boolean(overloaded),
      animate,
      expires: performance.now() + 1500,
    };
  }

  useEffect(() => {
    const request = pending.current;
    if (!request || request.path !== path) return;
    pending.current = null;
    if (performance.now() > request.expires) return;
    const animations: Animation[] = [];
    let dockTimer = 0;
    const motion = matchMedia("(prefers-reduced-motion: reduce), (update: slow)");

    const stop = () => {
      window.clearTimeout(dockTimer);
      animations.forEach((animation) => animation.cancel());
    };
    const skip = (event: KeyboardEvent) => { if (event.key === "Escape") stop(); };
    const motionChange = () => { if (!motionAllowed()) stop(); };

    function dock() {
      const node = document.querySelector<HTMLElement>("[data-signal-wake]");
      if (!node?.animate || !motionAllowed()) return;
      animations.push(node.animate([
        { opacity: 0, transform: "scale(.91)" },
        { opacity: .9, transform: "scale(1.03)", offset: .28 },
        { opacity: 0, transform: "scale(1.45)" },
      ], { duration: 270, easing: "cubic-bezier(.22, .8, .3, 1)" }));
      const field = node.closest<HTMLElement>(".network-field");
      if (!field) return;
      field.querySelectorAll<HTMLElement>("[data-entry-marker]").forEach((marker, index) => {
        const route = field.querySelector<SVGPathElement>(`[data-entry-route="${marker.dataset.entryMarker}"]`);
        if (!route?.ownerSVGElement) return;
        const view = route.ownerSVGElement.viewBox.baseVal;
        const plane = marker.offsetParent as HTMLElement | null;
        if (!plane) return;
        const length = route.getTotalLength();
        animations.push(marker.animate(frames((t) => {
          const { x, y } = route.getPointAtLength(length * t);
          return { x: x / view.width * plane.clientWidth, y: y / view.height * plane.clientHeight };
        }), { duration: 335, delay: 35 + index * 24, easing: "cubic-bezier(.38, .05, .46, 1)" }));
      });
    }

    const frame = requestAnimationFrame(() => {
      document.querySelector<HTMLElement>("[data-workspace-title], #main-content")?.focus({ preventScroll: true });
      if (!request.animate || !motionAllowed()) return;
      const destination = anchor();
      if (!destination) return;

      if (!request.origin || request.compact || !signal.current?.animate) {
        dock();
        return;
      }
      animations.push(signal.current.animate(frames(trajectory(request.origin, destination)), {
        duration: 380,
        easing: "cubic-bezier(.28, .16, .42, 1)",
      }));
      dockTimer = window.setTimeout(dock, 285);
    });

    window.addEventListener("keydown", skip);
    document.addEventListener("visibilitychange", motionChange);
    motion.addEventListener("change", motionChange);
    return () => {
      cancelAnimationFrame(frame);
      stop();
      window.removeEventListener("keydown", skip);
      document.removeEventListener("visibilitychange", motionChange);
      motion.removeEventListener("change", motionChange);
    };
  }, [path]);

  return (
    <Entry.Provider value={prepare}>
      {children}
      <span className="route-signal signal-sprite" ref={signal} aria-hidden="true" />
    </Entry.Provider>
  );
}
