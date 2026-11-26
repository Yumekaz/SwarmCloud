import { cloudRoutes } from "./cloud-routes";

const rhythm = [
  { start: .05, duration: 2.65 },
  { start: 2.66, duration: 3.55 },
  { start: 2.96, duration: 2.55 },
  { start: 7.35, duration: 4.3 },
];
const cycle = 13.4;
const clamp = (value: number) => Math.max(0, Math.min(1, value));

export function mountCloudTraffic(stage: HTMLElement, canvas: HTMLCanvasElement, light: boolean) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  let routes: ReturnType<typeof cloudRoutes> = [];
  let visible = false;
  let paused = false;
  let previous: number | undefined;
  let frame = 0;
  let elapsed = .26;
  let width = 0;
  let height = 0;
  let size = 1;
  const core = light ? "#075474" : "#e9ffff";
  const signal = light ? "#08638b" : "#3be9ff";
  const halo = document.createElement("canvas");
  halo.width = halo.height = 40;
  const haloCtx = halo.getContext("2d");
  if (haloCtx) {
    const gradient = haloCtx.createRadialGradient(20, 20, 1, 20, 20, 20);
    gradient.addColorStop(0, light ? "rgba(205,240,254,.95)" : "rgba(79,220,255,.85)");
    gradient.addColorStop(.4, light ? "rgba(184,224,243,.38)" : "rgba(39,179,255,.28)");
    gradient.addColorStop(1, "transparent");
    haloCtx.fillStyle = gradient;
    haloCtx.fillRect(0, 0, 40, 40);
  }

  function draw() {
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    rhythm.forEach(({ start, duration }, index) => {
      const route = routes[index];
      const age = elapsed - start;
      if (!route || age < 0 || age > duration + .72) return;
      const progress = age / duration;
      const strength = index === 3 ? .62 : 1;
      const head = Math.min(128, Math.floor(progress * 128));

      // Paint a short luminous wake in layers, then stagger individual grains
      // behind the leading point. All four signals leave the base image still.
      for (let band = 0; band < 3; band++) {
        const end = Math.min(128, head - band * 5);
        const begin = Math.max(0, Math.floor(progress * 128) - (band + 1) * 5);
        if (end <= begin) continue;
        ctx.beginPath();
        ctx.moveTo(route[begin].x, route[begin].y);
        for (let i = begin + 1; i <= end; i++) ctx.lineTo(route[i].x, route[i].y);
        ctx.globalAlpha = (.64 - band * .16) * strength;
        ctx.strokeStyle = signal;
        ctx.lineWidth = (2.35 - band * .42) * size;
        ctx.stroke();
      }

      for (let i = 0; i < 18; i++) {
        const t = progress - i * .009;
        if (t < 0 || t > 1) continue;
        const position = t * 128;
        const a = route[Math.floor(position)];
        const b = route[Math.min(128, Math.floor(position) + 1)];
        const mix = position % 1;
        const radius = (i === 0 ? 2.9 : .8 + (i % 3) * .27) * size;
        const flick = i === 0 ? 0 : Math.sin(i * 2.4 + age * 4) * i * .16 * size;
        const x = a.x + (b.x - a.x) * mix + flick;
        const y = a.y + (b.y - a.y) * mix - flick;
        if (i === 0) {
          const glow = 12 * size;
          ctx.globalAlpha = .85 * strength;
          ctx.drawImage(halo, x - glow, y - glow, glow * 2, glow * 2);
        }
        ctx.globalAlpha = clamp(1 - i * .041) * strength;
        ctx.fillStyle = i === 0 ? core : signal;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, 2 * Math.PI);
        ctx.fill();
      }

      const arrival = age - duration;
      if (arrival >= 0 && index !== 3) {
        const end = route[128];
        ctx.globalAlpha = clamp(1 - arrival / .65) * .62;
        ctx.strokeStyle = signal;
        ctx.lineWidth = 1.25 * size;
        ctx.beginPath();
        ctx.arc(end.x, end.y, (3 + arrival * 22) * size, 0, 2 * Math.PI);
        ctx.stroke();
      }
    });
    ctx.globalAlpha = 1;
  }

  function tick(now: number) {
    elapsed = (elapsed + Math.min(.045, (now - (previous ?? now)) / 1000)) % cycle;
    previous = now;
    draw();
    frame = requestAnimationFrame(tick);
  }

  function sync() {
    cancelAnimationFrame(frame);
    previous = undefined;
    if (visible && !paused && !document.hidden) frame = requestAnimationFrame(tick);
  }

  function resize() {
    if (!ctx) return;
    width = stage.clientWidth;
    height = stage.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(devicePixelRatio || 1, 1.35, Math.sqrt(2_100_000 / (width * height)));
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    size = width <= 600 ? .82 : 1;
    routes = cloudRoutes(width, height, window.matchMedia("(max-width: 600px)").matches);
    draw();
  }

  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  });
  intersection.observe(stage);
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  const compact = window.matchMedia("(max-width: 600px)");
  compact.addEventListener("change", resize);
  document.addEventListener("visibilitychange", sync);
  resize();

  return {
    pause(value: boolean) {
      paused = value;
      sync();
    },
    dispose() {
      cancelAnimationFrame(frame);
      intersection.disconnect();
      observer.disconnect();
      compact.removeEventListener("change", resize);
      document.removeEventListener("visibilitychange", sync);
      ctx.clearRect(0, 0, width, height);
    },
  };
}
