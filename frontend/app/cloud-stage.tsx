"use client";

import { useEffect, useRef } from "react";

export function CloudStage() {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const art = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const element = stage.current;
    const surface = canvas.current;
    const poster = art.current;
    if (!element || !surface || !poster) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let revision = 0;
    let unmount: (() => void) | undefined;

    const refresh = async () => {
      const version = ++revision;
      unmount?.();
      unmount = undefined;
      element.dataset.rendererState = motion.matches ? "reduced-motion" : "loading";
      if (motion.matches) return;
      try {
        await poster.decode();
        const { mountSwarm } = await import("./swarm-renderer");
        if (version !== revision) return;
        unmount = mountSwarm(element, surface, poster);
      } catch {
        if (version === revision) element.dataset.rendererState = "fallback";
      }
    };

    void refresh();
    motion.addEventListener("change", refresh);
    return () => {
      revision++;
      motion.removeEventListener("change", refresh);
      unmount?.();
    };
  }, []);

  return (
    <div className="hero__visual" aria-hidden="true">
      <div className="hero__stage" ref={stage}>
        <picture className="hero__plate">
          <source media="(max-width: 700px)" srcSet="/images/swarm-cloud-small.webp" />
          <img ref={art} src="/images/swarm-cloud.webp" alt="" width={1586} height={992} fetchPriority="high" />
        </picture>
        <canvas ref={canvas} className="hero__canvas" />
      </div>
    </div>
  );
}
