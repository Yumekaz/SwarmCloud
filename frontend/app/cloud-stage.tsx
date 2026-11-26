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
    let requestedSource = "";
    let unmount: (() => void) | undefined;

    const refresh = async () => {
      const version = ++revision;
      unmount?.();
      unmount = undefined;
      element.dataset.rendererState = motion.matches ? "reduced-motion" : "loading";
      if (motion.matches) return;
      try {
        requestedSource = poster.currentSrc;
        await poster.decode();
        const { mountSwarm } = await import("./swarm-renderer");
        if (version !== revision) return;
        requestedSource = poster.currentSrc;
        unmount = mountSwarm(element, surface, poster);
      } catch {
        if (version === revision) element.dataset.rendererState = "fallback";
      }
    };

    const onArtLoad = () => {
      if (!motion.matches && poster.currentSrc !== requestedSource) void refresh();
    };

    void refresh();
    motion.addEventListener("change", refresh);
    poster.addEventListener("load", onArtLoad);
    return () => {
      revision++;
      motion.removeEventListener("change", refresh);
      poster.removeEventListener("load", onArtLoad);
      unmount?.();
    };
  }, []);

  return (
    <div className="hero__visual" aria-hidden="true">
      <div className="hero__stage" ref={stage}>
        <picture className="hero__plate">
          <source media="(max-width: 600px)" srcSet="/images/swarm-cloud-mobile.webp" />
          <source media="(max-width: 700px)" srcSet="/images/swarm-cloud-small.webp" />
          <img ref={art} src="/images/swarm-cloud.webp" alt="" width={1586} height={992} fetchPriority="high" />
        </picture>
        <canvas ref={canvas} className="hero__canvas" />
      </div>
    </div>
  );
}
