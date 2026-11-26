import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Camera, LineSegments, Mesh,
  NormalBlending, PlaneGeometry, Points, Scene, ShaderMaterial, SRGBColorSpace, Texture, Vector2, WebGLRenderer,
} from "three";
import { particleCapacity, sampleSwarm } from "./swarm-geometry";
import { cloudFragment, cloudVertex, lineFragment, lineVertex, particleFragment, particleVertex } from "./swarm-shaders";

export function mountSwarm(stage: HTMLElement, canvas: HTMLCanvasElement, art: HTMLImageElement, lightTheme: boolean) {
  const context = canvas.getContext("webgl2", {
    alpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power",
  });
  if (!context) {
    stage.dataset.rendererState = "fallback";
    return;
  }

  const mask = sampleSwarm(art, lightTheme);
  const renderer = new WebGLRenderer({ canvas, context, alpha: true });
  renderer.setClearColor(0, 0);
  const uniforms = {
    uTime: { value: 0 },
    uDpr: { value: 1 },
    uAspect: { value: 1.6 },
    uScale: { value: 1 },
    uReveal: { value: 0 },
    uPointer: { value: new Vector2() },
    uParallax: { value: new Vector2() },
    uLightTheme: { value: lightTheme ? 1 : 0 },
    uInfluence: { value: 0 },
  };
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(mask.positions, 3));
  geometry.setAttribute("aTraits", new BufferAttribute(mask.traits, 3));
  const lines = new BufferGeometry();
  lines.setAttribute("position", new BufferAttribute(mask.segments, 3));
  const cloudSurface = new PlaneGeometry(2.26, 2.34, 72, 44);
  const cloudTexture = new Texture(art);
  cloudTexture.colorSpace = SRGBColorSpace;
  cloudTexture.needsUpdate = true;
  const cloudMaterial = new ShaderMaterial({
    uniforms: { ...uniforms, uCloud: { value: cloudTexture } },
    vertexShader: cloudVertex, fragmentShader: cloudFragment,
    depthTest: false, depthWrite: false,
  });

  const materials = [new ShaderMaterial({
    uniforms, vertexShader: particleVertex, fragmentShader: particleFragment,
    blending: lightTheme ? NormalBlending : AdditiveBlending, transparent: true, depthTest: false, depthWrite: false,
  }), new ShaderMaterial({
    uniforms, vertexShader: lineVertex, fragmentShader: lineFragment,
    blending: lightTheme ? NormalBlending : AdditiveBlending, transparent: true, depthTest: false, depthWrite: false,
  })];
  const particles = new Points(geometry, materials[0]);
  const links = new LineSegments(lines, materials[1]);
  const cloud = new Mesh(cloudSurface, cloudMaterial);
  particles.frustumCulled = false;
  links.frustumCulled = false;
  cloud.frustumCulled = false;
  const scene = new Scene();
  const camera = new Camera();
  scene.add(cloud, links, particles);

  const input = new Vector2();
  const smoothed = new Vector2();
  let frame = 0;
  let previous = 0;
  let elapsed = 0;
  let targetInfluence = 0;
  let intersection = false;
  let lost = false;
  let disposed = false;
  let quality = 1;
  let frames = 0;
  let slow = 0;
  let compact = false;
  let frameBudget = 0;
  let bounds = stage.getBoundingClientRect();
  const hero = stage.parentElement?.parentElement ?? stage;

  function setQuality() {
    const count = Math.round((compact ? 7_000 : particleCapacity) * quality);
    const dpr = Math.min(window.devicePixelRatio || 1, (compact ? 1.25 : 1.4) * Math.max(.75, quality));
    geometry.setDrawRange(0, count);
    renderer.setPixelRatio(dpr);
    renderer.setSize(bounds.width, bounds.height, false);
    uniforms.uDpr.value = dpr;
    uniforms.uAspect.value = bounds.width / Math.max(1, bounds.height);
    uniforms.uScale.value = compact ? .85 : 1;
    stage.dataset.particles = String(count);
  }

  function resize() {
    bounds = stage.getBoundingClientRect();
    compact = window.matchMedia("(max-width: 700px)").matches;
    setQuality();
  }

  function tick(now: number) {
    frame = 0;
    if (disposed || lost || document.hidden || !intersection) return;
    frame = requestAnimationFrame(tick);
    const delta = previous ? now - previous : 16.67;
    if (delta < frameBudget) return;
    previous = now;
    const step = Math.min(.055, delta / 1000);
    elapsed += step;
    uniforms.uTime.value = elapsed;
    uniforms.uReveal.value = Math.min(1, elapsed / 1.05);
    const ease = 1 - Math.exp(-step * 5);
    smoothed.lerp(input, ease);
    uniforms.uPointer.value.copy(smoothed);
    uniforms.uInfluence.value += (targetInfluence - uniforms.uInfluence.value) * ease;
    uniforms.uParallax.value.copy(smoothed).multiplyScalar(uniforms.uInfluence.value * .75);
    renderer.render(scene, camera);
    if (stage.dataset.rendererState !== "live") stage.dataset.rendererState = "live";

    if (elapsed > 1.25 && frameBudget === 0) {
      frames++;
      if (delta >= 26) slow++;
      if (frames === 90) {
        if (slow >= 24 && quality > .46) {
          quality *= .69;
          setQuality();
        } else if (slow >= 30) {
          frameBudget = 30;
        }
        frames = 0;
        slow = 0;
      }
    }
  }

  function sync() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    previous = 0;
    if (!document.hidden && intersection && !lost && !disposed) frame = requestAnimationFrame(tick);
  }

  function reactToPointer(event: PointerEvent) {
    if (event.pointerType === "touch") return;
    // Scroll and resize also move the stage's viewport origin.
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    if (x < (compact ? 0 : .30) || x > 1 || y < .11 || y > .83 ||
      (event.target instanceof Element && event.target.closest("a, button"))) {
      releasePointer();
      return;
    }
    input.set(x * 2 - 1, 1 - y * 2);
    targetInfluence = .75;
  }

  function releasePointer() {
    targetInfluence = 0;
  }

  function onScroll() {
    bounds = stage.getBoundingClientRect();
    releasePointer();
  }

  function onContextLost(event: Event) {
    event.preventDefault();
    lost = true;
    stage.dataset.rendererState = "fallback";
    sync();
  }

  function onContextRestored() {
    lost = false;
    resize();
    sync();
  }

  const observer = new IntersectionObserver(([entry]) => {
    intersection = entry.isIntersecting;
    sync();
  });
  const size = new ResizeObserver(resize);
  observer.observe(stage.parentElement ?? stage);
  size.observe(stage);
  hero.addEventListener("pointermove", reactToPointer, { passive: true });
  hero.addEventListener("pointerleave", releasePointer);
  window.addEventListener("scroll", onScroll, { passive: true });
  document.addEventListener("visibilitychange", sync);
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  if (process.env.NODE_ENV === "development") stage.dataset.nodes = String(mask.nodes);
  resize();

  return () => {
    disposed = true;
    sync();
    observer.disconnect();
    size.disconnect();
    hero.removeEventListener("pointermove", reactToPointer);
    hero.removeEventListener("pointerleave", releasePointer);
    window.removeEventListener("scroll", onScroll);
    document.removeEventListener("visibilitychange", sync);
    canvas.removeEventListener("webglcontextlost", onContextLost);
    canvas.removeEventListener("webglcontextrestored", onContextRestored);
    geometry.dispose();
    lines.dispose();
    cloudSurface.dispose();
    cloudMaterial.dispose();
    cloudTexture.dispose();
    materials.forEach((material) => material.dispose());
    renderer.dispose();
  };
}
