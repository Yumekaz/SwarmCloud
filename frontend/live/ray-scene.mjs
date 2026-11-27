import { partition } from "./mandelbrot.mjs";

export const rayRef = "sha256:b63c1f8662bc819bb120e6c5d34d7ce900538b2efe75932f6fd9b840621d0913";
export const rayArgs = ["swarmcloud-path-trace-v1"];
export const rayScenes = { 0: "Prism Foundry", 1: "Dune Observatory" };
export const raySizes = [{ width: 512, height: 320 }, { width: 768, height: 480 }, { width: 1024, height: 640 }];
export const raySamples = [4, 16, 32, 64];
export const rayDepths = { 3: "Draft", 5: "Studio", 8: "Deep reflections" };
export const rayEdges = [32, 64, 96];
export const defaultRay = { scene: 0, width: 768, height: 480, samples: 16, depth: 5, tileSize: 64, seed: 2026 };

export function rayParameters(input) {
  const { scene, width, height, samples, depth, tileSize, seed } = input;
  if (!Number.isInteger(scene) || !Object.hasOwn(rayScenes, scene) || !raySizes.some((p) => p.width === width && p.height === height) ||
      !raySamples.includes(samples) || !Number.isInteger(depth) || !Object.hasOwn(rayDepths, depth) || !rayEdges.includes(tileSize) ||
      !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || Math.ceil(width / tileSize) * Math.ceil(height / tileSize) > 256 ||
      width * height * samples * depth > 340_000_000) return null;
  return { scene, width, height, samples, depth, tileSize, seed };
}

export const partitionRay = partition;

export function rayInput({ scene, width, height, samples, depth, tileSize, seed }, rect) {
  const bytes = new Uint8Array(44);
  const view = new DataView(bytes.buffer);
  [scene, width, height, samples, depth, tileSize, seed, rect.x, rect.y, rect.width, rect.height]
    .forEach((n, i) => view.setUint32(i * 4, n, true));
  return bytes;
}

export function acceptsRay(bytes) {
  if (bytes?.byteLength !== 44) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [scene, width, height, samples, depth, tileSize, seed, x, y, w, h] = Array.from({ length: 11 }, (_, i) => view.getUint32(i * 4, true));
  return Boolean(rayParameters({ scene, width, height, samples, depth, tileSize, seed })) &&
    x % tileSize === 0 && y % tileSize === 0 && x < width && y < height &&
    w === Math.min(tileSize, width - x) && h === Math.min(tileSize, height - y);
}

export function placeRGBA(image, width, rect, bytes) {
  for (let row = 0; row < rect.height; row++) {
    const from = row * rect.width * 4;
    image.set(bytes.subarray(from, from + rect.width * 4), ((rect.y + row) * width + rect.x) * 4);
  }
}
