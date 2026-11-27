import type { ChunkCoordinate, WorldSpec } from "../../../shared/voxel-world.mjs";

export type Quality = "auto" | "detailed" | "lite";
export type Atmosphere = "sunrise" | "night" | "cycle";
export type FrameTiming = { median: number; p95: number; frames: number; scale: number };
export type InWorld = { x: number; y: number; z: number; heading: number };
export type FrameInput =
  | { type: "configure"; world: WorldSpec; distance: number; quality: Quality; sky: Atmosphere }
  | { type: "options"; distance: number; quality: Quality; sky: Atmosphere }
  | { type: "column"; coord: ChunkCoordinate; bytes: Uint8Array }
  | { type: "display"; visible: boolean }
  | { type: "reset-position" };
export type FrameOutput =
  | { type: "frame-ready" }
  | { type: "need"; coord: ChunkCoordinate }
  | { type: "position"; position: InWorld }
  | { type: "first-scene" }
  | { type: "timings"; timing: FrameTiming }
  | { type: "problem"; text: string };
