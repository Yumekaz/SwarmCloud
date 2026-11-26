"use client";

import { useEffect, useRef, useState } from "react";
import { mountCloudTraffic } from "./cloud-traffic";
import { useTheme } from "./theme";

export function CloudStage() {
  const theme = useTheme();
  const light = theme === "light";
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const animation = useRef<ReturnType<typeof mountCloudTraffic>>(undefined);
  const pausePreference = useRef(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const element = stage.current;
    const surface = canvas.current;
    if (!element || !surface) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const refresh = () => {
      animation.current?.dispose();
      animation.current = undefined;
      if (motion.matches) {
        element.dataset.rendererState = "reduced-motion";
        return;
      }
      animation.current = mountCloudTraffic(element, surface, light);
      animation.current?.pause(pausePreference.current);
      element.dataset.rendererState = animation.current ? "live" : "fallback";
    };
    const fallback = () => {
      // Keep the static artwork visible while the browser restores the canvas.
      animation.current?.dispose();
      animation.current = undefined;
      element.dataset.rendererState = "fallback";
    };

    refresh();
    motion.addEventListener("change", refresh);
    surface.addEventListener("contextlost", fallback);
    surface.addEventListener("contextrestored", refresh);
    return () => {
      motion.removeEventListener("change", refresh);
      surface.removeEventListener("contextlost", fallback);
      surface.removeEventListener("contextrestored", refresh);
      animation.current?.dispose();
      animation.current = undefined;
    };
  }, [light]);

  function toggleMotion() {
    pausePreference.current = !pausePreference.current;
    animation.current?.pause(pausePreference.current);
    setPaused(pausePreference.current);
  }

  return (
    <>
      <div className="hero__visual" aria-hidden="true">
        <div className="hero__stage" data-art-theme={theme} ref={stage}>
          <div className="hero__plate" />
          <canvas ref={canvas} className="hero__canvas" />
        </div>
      </div>
      <button className="hero__motion" type="button" onClick={toggleMotion}
        aria-label={paused ? "Play cloud animation" : "Pause cloud animation"}>
        <svg viewBox="0 0 20 20" fill={paused ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true">
          <path d={paused ? "M7 5l8 5-8 5z" : "M7 5v10m6-10v10"} />
        </svg>
      </button>
    </>
  );
}
