export const voxelRef = "sha256:4034c1a7080b6ded0992f5c2b703ee3a44786958632ce34dc8315acbeb2bba9f";
export const voxelArgs = ["swarmcloud-aster-chunk-v1"];
export const voxelVersion = "aster-v1";
export const voxelEdge = 16;
export const voxelHeight = 64;
export const voxelColumnBytes = voxelHeight / 2;
export const voxelBytes = voxelEdge * voxelEdge * voxelColumnBytes;
export const voxelWindowLimit = 25;
export const voxelCoordinateLimit = 2047;
export const defaultVoxelSeed = 187031;
export const voxelPresets = /** @type {const} */ (["basin", "rift"]);

/** @typedef {{x: number, z: number}} ChunkCoordinate */
/** @typedef {{seed: number, preset: typeof voxelPresets[number]}} WorldSpec */
/** @typedef {WorldSpec & {chunks: ChunkCoordinate[]}} VoxelParameters */

/** @param {unknown} value */
function validCoord(value) {
  return typeof value === "number" && Number.isInteger(value) && Math.abs(value) <= voxelCoordinateLimit;
}

/** @param {unknown} input @returns {VoxelParameters | null} */
export function voxelParameters(input) {
  if (!input || typeof input !== "object" || !("seed" in input && "preset" in input && "chunks" in input)) return null;
  const { seed, preset, chunks } = input;
  if (typeof seed !== "number" || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff ||
      (preset !== "basin" && preset !== "rift") || !Array.isArray(chunks) || !chunks.length || chunks.length > voxelWindowLimit) return null;
  const keys = new Set();
  for (const loc of chunks) {
    if (!loc || !validCoord(loc.x) || !validCoord(loc.z) || keys.has(chunkKey(loc))) return null;
    keys.add(chunkKey(loc));
  }
  return { seed, preset, chunks: chunks.map(({ x, z }) => ({ x, z })) };
}

/** @param {VoxelParameters} settings */
export function partitionVoxel(settings) {
  return settings.chunks.map(({ x, z }, index) => ({ number: index + 1, x, z }));
}

/** @param {ChunkCoordinate} chunk */
export function chunkKey({ x, z }) { return x + "," + z; }

/** @param {WorldSpec} world @param {ChunkCoordinate} chunk @param {number} column */
export function voxelInput(world, chunk, column = -1) {
  const bytes = new Uint8Array(20);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, world.seed, true);
  view.setInt32(4, chunk.x, true);
  view.setInt32(8, chunk.z, true);
  view.setUint32(12, world.preset === "rift" ? 1 : 0, true);
  view.setInt32(16, column, true);
  return bytes;
}

/** @param {Uint8Array} bytes */
export function acceptsVoxel(bytes) {
  if (bytes.byteLength !== 20) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return validCoord(view.getInt32(4, true)) && validCoord(view.getInt32(8, true)) &&
    view.getUint32(12, true) < voxelPresets.length && view.getInt32(16, true) === -1;
}

/** @param {Uint8Array} bytes @param {number} x @param {number} y @param {number} z */
export function voxelAt(bytes, x, y, z) {
  const value = bytes[(x * voxelEdge + z) * voxelColumnBytes + (y >> 1)];
  return (value >> ((y & 1) * 4)) & 15;
}

/** @param {ChunkCoordinate} center @param {number} radius */
export function voxelWindow(center, radius) {
  const positions = [];
  for (let z = -radius; z <= radius; z++) for (let x = -radius; x <= radius; x++) {
    const pos = { x: center.x + x, z: center.z + z };
    if (validCoord(pos.x) && validCoord(pos.z)) positions.push(pos);
  }
  return positions.sort((a, b) =>
    Math.hypot(a.x - center.x, a.z - center.z) - Math.hypot(b.x - center.x, b.z - center.z));
}
