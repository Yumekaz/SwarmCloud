"use client";

import { useEffect, useRef } from "react";
import { devices, type Simulation } from "./swarm-simulation";
import { useTheme } from "./theme";

const routes = [
  [.47, .47, .21, .21],
  [.47, .445, .495, .47],
  [.47, .47, .73, .73],
];
const x = [.20, .37, .38, .55];

function cubic(points: number[], t: number) {
  const u = 1 - t;
  return u * u * u * points[0] + 3 * u * u * t * points[1] +
    3 * u * t * t * points[2] + t * t * t * points[3];
}

export function TopologyLinks({ simulation, moving }: { simulation: Simulation; moving: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useTheme();
  const online = devices.reduce((mask, device, i) => mask | (simulation.online.includes(device.id) ? 1 << i : 0), 0);
  const busy = devices.reduce((mask, device, i) => mask |
    (simulation.tiles.some((tile) => tile.device === device.id && tile.state === "running") ? 1 << i : 0), 0);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const colors = getComputedStyle(canvas);
    const idleStroke = colors.getPropertyValue("--route-idle").trim();
    const activeStroke = colors.getPropertyValue("--route-active").trim();
    const offlineStroke = colors.getPropertyValue("--route-offline").trim();
    const packetColor = colors.getPropertyValue("--cyan").trim();
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = 0;

    const draw = (now?: number) => {
      context.clearRect(0, 0, width, height);
      for (let i = 0; i < routes.length; i++) {
        const route = routes[i];
        const connected = (online & (1 << i)) !== 0;
        const working = (busy & (1 << i)) !== 0;
        context.beginPath();
        context.moveTo(x[0] * width, route[0] * height);
        context.bezierCurveTo(x[1] * width, route[1] * height, x[2] * width, route[2] * height, x[3] * width, route[3] * height);
        context.lineWidth = working ? 1.5 : 1.15;
        context.lineCap = "round";
        context.setLineDash(connected ? [] : [2, 4]);
        context.strokeStyle = working ? activeStroke : connected ? idleStroke : offlineStroke;
        context.stroke();
        if (now === undefined || !working) continue;
        const t = ((now / 1800) + i * .24) % 1;
        const px = cubic(x, t) * width;
        const py = cubic(route, t) * height;
        context.beginPath();
        context.arc(px, py, 2.35, 0, 2 * Math.PI);
        context.fillStyle = packetColor;
        context.fill();
      }
    };

    const tick = (now: number) => {
      if (now - last >= 30) {
        draw(now);
        last = now;
      }
      frame = requestAnimationFrame(tick);
    };

    const sync = () => {
      cancelAnimationFrame(frame);
      draw();
      if (moving && busy && !motion.matches && !document.hidden) frame = requestAnimationFrame(tick);
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const backingWidth = Math.round(width * dpr);
      const backingHeight = Math.round(height * dpr);
      if (canvas.width !== backingWidth) canvas.width = backingWidth;
      if (canvas.height !== backingHeight) canvas.height = backingHeight;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      sync();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    resize();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [theme, online, busy, moving]);

  return <canvas className="lab-links" ref={ref} aria-hidden="true" />;
}
