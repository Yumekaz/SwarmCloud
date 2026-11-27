import { Engine } from "noa-engine";
import { chunkKey, voxelAt, voxelEdge, voxelHeight, voxelVersion, voxelCoordinateLimit, voxelWindow,
  type ChunkCoordinate } from "../../../shared/voxel-world.mjs";
import { makeAtmosphere } from "./atmosphere";
import { buildingMaterials, registerMaterials } from "./materials";
import type { FrameInput, FrameOutput, InWorld, Quality } from "./wire";

type Configure = Extract<FrameInput, { type: "configure" }>;
type Options = Extract<FrameInput, { type: "options" }>;
type Column = Extract<FrameInput, { type: "column" }>;
type BlockEdit = [number, number, number, number];
type Setter = (id: number) => void;
const spawn = [-11.5, 27.05, -7.5];
const motionSafe = (value: number) => Math.max(-1.43, Math.min(1.43, value));

export function launchCraft(element: HTMLDivElement, config: Configure, post: (message: FrameOutput) => void,
  ui: { locked(value: boolean): void; select(index: number): void; target(id: number): void; saved(value: boolean): void }) {
  const coarse = matchMedia("(pointer: coarse)").matches;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const engine = new Engine({
    domElement: element, chunkSize: voxelEdge, manuallyControlChunkLoading: true,
    antiAlias: false, preserveDrawingBuffer: false, playerStart: spawn.slice(),
    stickyPointerLock: false, dragCameraOutsidePointerLock: false, shadowDistance: 0,
    blockTestDistance: 6, sensitivityX: 7, sensitivityY: 7, maxRenderRate: 0,
    AOmultipliers: [.98, .84, .61], reverseAOmultiplier: 1.03,
    bindings: { forward: ["KeyW", "ArrowUp"], backward: ["KeyS", "ArrowDown"], left: ["KeyA", "ArrowLeft"],
      right: ["KeyD", "ArrowRight"], jump: "Space", fire: "Mouse1", "alt-fire": ["Mouse3", "KeyE"] },
  });
  // NOA's manual meshing queue expects a known chunk on its first tick.
  engine.setPaused(true);
  const canvas = engine.container.canvas as HTMLCanvasElement;
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "SwarmCraft voxel world");
  engine.camera.heading = .66;
  engine.camera.pitch = .175;
  engine.world.maxChunksPendingCreation = 64;
  engine.world.maxProcessingPerRender = 3;
  engine.world.minNeighborsToMesh = 4;
  registerMaterials(engine);
  const atmosphere = makeAtmosphere(engine);
  const columns = new Map<string, { coord: ChunkCoordinate; bytes: Uint8Array | null; admitted: boolean; loaded: number }>();
  const slabsPerColumn = voxelHeight / voxelEdge + 1;
  const awaitingMesh = new Set<string>();
  const edits = new Map<string, Map<string, BlockEdit>>();
  const storageKey = "swarmcraft:" + voxelVersion + ":" + config.world.preset + ":" + config.world.seed;
  let editCount = 0;
  let index = 0;
  let active = false;
  let hasSlabs = false;
  let visible = true;
  let first = false;
  let lastPosition = 0;
  let picked = 0;
  let scale = 1;
  let prevTime = 0;
  let qualityWindows = 0;
  let options: Options = { type: "options", distance: config.distance, quality: config.quality, sky: config.sky };
  const frameTimes: number[] = [];
  let frameWindowStarted = 0;
  const held = new Set<string>();
  let center = { x: -1, z: -1 };

  function slabs(coord: ChunkCoordinate, action: (x: number, y: number, z: number) => void) {
    // The final air slab closes the upper border for NOA's neighbor-aware mesher.
    for (let y = 0; y <= voxelHeight; y += voxelEdge) action(coord.x * voxelEdge, y, coord.z * voxelEdge);
  }

  function stream(next: ChunkCoordinate) {
    center = next;
    if (columns.get(chunkKey(center))?.bytes) {
      for (const [key, { coord, admitted }] of columns) {
        if (Math.hypot(coord.x - center.x, coord.z - center.z) <= options.distance + 1) continue;
        if (admitted) slabs(coord, (x, y, z) => engine.world.manuallyUnloadChunk(x, y, z));
        columns.delete(key);
        awaitingMesh.delete(key);
      }
    }
    const radius = first ? options.distance : Math.min(2, options.distance);
    for (const coord of voxelWindow(center, radius)) {
      const key = chunkKey(coord);
      if (columns.has(key) || Math.hypot(coord.x - center.x, coord.z - center.z) > radius + .35) continue;
      columns.set(key, { coord, bytes: null, admitted: false, loaded: 0 });
      post({ type: "need", coord });
    }
  }

  function admitNearby() {
    const priority = (key: string) => {
      const { x, z } = columns.get(key)!.coord;
      return Math.hypot(x - center.x, z - center.z);
    };
    const next = [...awaitingMesh].sort((a, b) => priority(a) - priority(b)).slice(0, 3).reverse();
    for (const key of next) {
      awaitingMesh.delete(key);
      const column = columns.get(key)!;
      column.admitted = true;
      slabs(column.coord, (x, y, z) => engine.world.manuallyLoadChunk(x, y, z));
    }
  }

  function remember([x, y, z, id]: BlockEdit) {
    const key = chunkKey({ x: Math.floor(x / voxelEdge), z: Math.floor(z / voxelEdge) });
    const region = edits.get(key) ?? new Map<string, BlockEdit>();
    const cell = x + "," + y + "," + z;
    if (!region.has(cell)) editCount++;
    region.set(cell, [x, y, z, id]);
    edits.set(key, region);
  }
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (Array.isArray(saved)) for (const entry of saved.slice(0, 4096)) {
      if (Array.isArray(entry) && entry.length === 4 && entry.every(Number.isInteger) &&
        Math.abs(entry[0]) < voxelEdge * voxelCoordinateLimit && Math.abs(entry[2]) < voxelEdge * voxelCoordinateLimit &&
        entry[1] >= 1 && entry[1] < voxelHeight && entry[3] >= 0 && entry[3] <= 15) remember(entry as BlockEdit);
    }
  } catch { ui.saved(false); }

  function change(set: Setter, x: number, y: number, z: number, id: number) {
    if (y <= 0 || y >= voxelHeight || editCount >= 4096) return;
    set(id);
    if (engine.getBlock(x, y, z) !== id) return;
    remember([x, y, z, id]);
    try {
      localStorage.setItem(storageKey, JSON.stringify([...edits.values()].flatMap((items) => [...items.values()])));
      ui.saved(true);
    } catch { ui.saved(false); }
  }

  function select(next: number) {
    index = (next + buildingMaterials.length) % buildingMaterials.length;
    ui.select(index);
  }

  function edit(action: "mine" | "place") {
    const target = engine.targetedBlock;
    if (!active || !target) return;
    const [x, y, z] = action === "mine" ? target.position : target.adjacent;
    if (action === "mine") change((id) => engine.setBlock(id, x, y, z), x, y, z, 0);
    else if (engine.getBlock(x, y, z) === 0) change((id) => engine.addBlock(id, x, y, z), x, y, z, buildingMaterials[index]);
  }

  engine.world.on("worldDataNeeded", (request: string, data: { data: Uint16Array; set(x: number, y: number, z: number, id: number): void },
    wx: number, wy: number, wz: number) => {
    const coord = { x: wx / voxelEdge, z: wz / voxelEdge };
    const key = chunkKey(coord);
    const column = columns.get(key);
    const bytes = column?.bytes;
    if (column) column.loaded++;
    if (wy >= voxelHeight || !bytes) {
      engine.world.setChunkData(request, data, null, 0);
      return;
    }
    // NOA owns and meshes the volume after this callback. The kernel packs two material IDs per byte.
    for (let x = 0; x < voxelEdge; x++) for (let y = 0; y < voxelEdge; y++) for (let z = 0; z < voxelEdge; z++) {
      data.data[(x * voxelEdge + y) * voxelEdge + z] = voxelAt(bytes, x, wy + y, z);
    }
    for (const [x, y, z, id] of edits.get(key)?.values() ?? []) {
      if (y >= wy && y < wy + voxelEdge) data.set(x - wx, y - wy, z - wz, id);
    }
    engine.world.setChunkData(request, data);
  });

  const position = (): InWorld => {
    const [x, y, z] = engine.ents.getPosition(engine.playerEntity);
    return { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z), heading: engine.camera.heading };
  };
  const reset = () => {
    engine.ents.setPosition(engine.playerEntity, spawn[0], spawn[1], spawn[2]);
    engine.ents.getPhysicsBody(engine.playerEntity)?.velocity.fill(0);
    engine.camera.heading = .66;
    engine.camera.pitch = .175;
    stream({ x: -1, z: -1 });
  };

  function applyQuality(quality: Quality) {
    scale = quality === "detailed" ? 1 : quality === "lite" ? 1.55 : coarse ? 1.3 : 1.08;
    const gpu = engine.rendering.engine!;
    gpu.setHardwareScalingLevel(Math.max(1, window.devicePixelRatio / 1.35) * scale);
    qualityWindows = 0;
  }

  applyQuality(config.quality);
  let lastLight = 0;
  let fogDistance = 1.4;
  const dawn = performance.now();
  function updateAtmosphere(now: number) {
    let frontier = options.distance;
    for (const { loaded, coord } of columns.values()) {
      if (loaded < slabsPerColumn) frontier = Math.min(frontier, Math.hypot(coord.x - center.x, coord.z - center.z) - .4);
    }
    frontier = Math.max(1.1, first ? frontier : Math.min(frontier, 1.8));
    // Draw mist closer at the streaming frontier and relax it as real terrain takes its place.
    fogDistance = reduced ? frontier : Math.min(frontier, fogDistance + .55);
    const dusk = options.sky === "night" ? 1 : options.sky === "cycle" && !reduced
      ? (1 - Math.cos((now - dawn) / 190_000 * Math.PI * 2)) / 2 : 0;
    atmosphere(dusk, fogDistance);
  }
  updateAtmosphere(dawn);
  engine.on("afterRender", () => {
    const now = performance.now();
    if (!first && engine.world.playerChunkLoaded && voxelWindow(center, 1).every((coord) => columns.get(chunkKey(coord))?.bytes) &&
        engine.rendering.getScene().getActiveMeshes().length > 8) {
      first = true;
      stream(center);
      post({ type: "first-scene" });
    }
    if (awaitingMesh.size) admitNearby();
    if (now - lastPosition > 160) {
      lastPosition = now;
      const loc = position();
      if (loc.y < -8 || Math.max(Math.abs(loc.x), Math.abs(loc.z)) >= voxelCoordinateLimit * voxelEdge) reset();
      post({ type: "position", position: loc });
      const target = engine.targetedBlock?.blockID ?? 0;
      if (target !== picked) { picked = target; ui.target(target); }
    }
    if (now - lastLight > 220) {
      lastLight = now;
      updateAtmosphere(now);
    }
    if (prevTime && first) {
      if (!frameWindowStarted) frameWindowStarted = prevTime;
      frameTimes.push(now - prevTime);
    }
    prevTime = now;
    if (frameTimes.length >= 120 || frameTimes.length >= 8 && now - frameWindowStarted >= 2400) {
      frameTimes.sort((a, b) => a - b);
      const p95 = frameTimes[Math.ceil(frameTimes.length * .95) - 1];
      if (options.quality === "auto" && ++qualityWindows >= 2 && p95 > 28 && scale < 1.55) {
        scale = Math.min(1.55, scale + .18);
        engine.rendering.engine!.setHardwareScalingLevel(Math.max(1, window.devicePixelRatio / 1.35) * scale);
        qualityWindows = 0;
      }
      const middle = Math.floor(frameTimes.length / 2);
      const median = frameTimes.length % 2 ? frameTimes[middle] : (frameTimes[middle - 1] + frameTimes[middle]) / 2;
      post({ type: "timings", timing: { median, p95, frames: frameTimes.length, scale } });
      frameTimes.length = 0;
      frameWindowStarted = 0;
    }
  });
  engine.world.on("playerEnteredChunk", (x, _y, z) => stream({ x, z }));
  stream(center);

  const clearInput = () => {
    held.clear();
    for (const action of ["forward", "backward", "left", "right", "jump"]) engine.inputs.state[action] = false;
  };
  const onLockChange = () => {
    if (document.pointerLockElement !== canvas && !coarse) { active = false; clearInput(); }
    ui.locked(active);
  };
  document.addEventListener("pointerlockchange", onLockChange);
  window.addEventListener("blur", clearInput);
  document.addEventListener("visibilitychange", () => {
    clearInput();
    engine.setPaused(document.hidden || !hasSlabs || !visible);
    prevTime = 0;
    frameWindowStarted = 0;
    frameTimes.length = 0;
  });
  element.addEventListener("keydown", (event) => {
    if (!active) return;
    if (event.code === "Escape") {
      active = false;
      clearInput();
      if (document.pointerLockElement) document.exitPointerLock();
      ui.locked(false);
    }
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault();
    if (["KeyJ", "KeyL", "KeyI", "KeyK"].includes(event.code)) held.add(event.code);
    if (event.repeat) return;
    if (/^Digit[1-4]$/.test(event.code)) select(Number(event.code.slice(-1)) - 1);
    if (event.code === "KeyQ") edit("mine");
    if (event.code === "KeyR") reset();
  });
  window.addEventListener("keyup", (event) => held.delete(event.code));
  engine.on("tick", () => {
    if (!active) {
      clearInput();
      return;
    }
    if (held.has("KeyJ")) engine.camera.heading -= .045;
    if (held.has("KeyL")) engine.camera.heading += .045;
    if (held.has("KeyI")) engine.camera.pitch = motionSafe(engine.camera.pitch - .038);
    if (held.has("KeyK")) engine.camera.pitch = motionSafe(engine.camera.pitch + .038);
  });
  engine.inputs.down.on("fire", () => edit("mine"));
  engine.inputs.down.on("alt-fire", () => edit("place"));
  let drag: { pointer: number; x: number; y: number } | null = null;
  canvas.addEventListener("pointerdown", (event) => {
    if (active && !document.pointerLockElement && (coarse || event.button === 0)) {
      canvas.setPointerCapture(event.pointerId);
      drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
    }
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    engine.camera.heading += (event.clientX - drag.x) * .005;
    engine.camera.pitch = motionSafe(engine.camera.pitch + (event.clientY - drag.y) * .005);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  canvas.addEventListener("lostpointercapture", () => { drag = null; });
  canvas.addEventListener("webglcontextlost", () => {
    engine.setPaused(true);
    post({ type: "problem", text: "The graphics context was lost. Relaunch the world to recover." });
  });

  return {
    column({ coord, bytes }: Column) {
      const key = chunkKey(coord);
      const column = columns.get(key);
      if (!column || column.bytes) return;
      column.bytes = bytes;
      awaitingMesh.add(key);
      if (!hasSlabs) { admitNearby(); hasSlabs = true; engine.setPaused(document.hidden || !visible); }
      if (key === chunkKey(center)) stream(center);
    },
    options(next: Options) {
      if (next.quality !== options.quality) applyQuality(next.quality);
      const resize = next.distance !== options.distance;
      options = next;
      if (resize) stream(center);
      updateAtmosphere(performance.now());
    },
    display(value: boolean) {
      visible = value;
      if (!visible) clearInput();
      prevTime = 0;
      frameWindowStarted = 0;
      frameTimes.length = 0;
      engine.setPaused(document.hidden || !hasSlabs || !visible);
    },
    play() {
      active = true;
      ui.locked(true);
      canvas.focus({ preventScroll: true });
      if (!coarse && canvas.requestPointerLock) {
        try { void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined); } catch {}
      }
    },
    move(action: "forward" | "backward" | "left" | "right" | "jump", down: boolean) {
      engine.inputs.state[action] = active && down;
    },
    select, edit, reset,
  };
}
