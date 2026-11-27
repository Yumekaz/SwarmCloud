export const fractalRef = "sha256:76fbc0653ee98accdebe70babb0efbac6dfcc0c12fbe72a35881c4972a69b6dd";
export const fractalArgs = ["swarmcloud-mandelbrot"];
export const tileSize = 64;
export const tileSizes = [32, tileSize, 96, 128];
export const maxTiles = 256;
export const resolutions = [
  { width: 400, height: 256 },
  { width: 640, height: 384 },
  { width: 1024, height: 768 },
];
export const scenes = {
  overview: { label: "Full set", centerX: -0.52, centerY: 0, span: 3.18 },
  valley: { label: "Seahorse valley", centerX: -0.745, centerY: 0.115, span: 0.065 },
  spiral: { label: "Spiral boundary", centerX: -0.743643887, centerY: 0.131825904, span: 0.0024 },
};
export const defaultRender = { width: 640, height: 384, scene: "valley", iterations: 480, tileSize };

export function renderParameters(raw) {
  const { width, height, scene, iterations } = raw;
  const size = raw.tileSize ?? tileSize;
  if (typeof scene !== "string" || !Object.hasOwn(scenes, scene) ||
      !resolutions.some((size) => size.width === width && size.height === height) ||
      !Number.isInteger(iterations) || iterations < 64 || iterations > 1200 ||
      !supportsTileSize(width, height, size)) return null;
  return { width, height, scene, iterations, tileSize: size };
}

export function supportsTileSize(width, height, size) {
  return tileSizes.includes(size) && Math.ceil(width / size) * Math.ceil(height / size) <= maxTiles;
}

function viewOf({ width, height, scene }) {
  const { centerX, centerY, span } = scenes[scene];
  const step = span / width;
  return { re: centerX - span / 2, im: centerY - height * step / 2, step };
}

export function partition({ width, height, tileSize: size = tileSize }) {
  const tiles = [];
  for (let y = 0; y < height; y += size) {
    for (let x = 0; x < width; x += size) {
      tiles.push({ number: tiles.length + 1, x, y, width: Math.min(width - x, size), height: Math.min(height - y, size) });
    }
  }
  return tiles;
}

export function tileInput(parameters, tile) {
  const { re, im, step } = viewOf(parameters);
  const bytes = new Uint8Array(48);
  const view = new DataView(bytes.buffer);
  [tile.x, tile.y, tile.width, tile.height, parameters.iterations].forEach((n, i) => view.setUint32(i * 4, n, true));
  view.setUint32(20, parameters.tileSize ?? tileSize, true);
  [re, im, step].forEach((n, i) => view.setFloat64(24 + i * 8, n, true));
  return bytes;
}

const allowedViews = resolutions.flatMap((size) => Object.keys(scenes).map((scene) => ({
  ...size, ...viewOf({ ...size, scene }),
})));

export function acceptsTile(bytes) {
  if (bytes?.byteLength !== 48) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [x, y, width, height, iterations, encodedSize] = Array.from({ length: 6 }, (_, i) => view.getUint32(i * 4, true));
  const size = encodedSize || tileSize;
  const [re, im, step] = Array.from({ length: 3 }, (_, i) => view.getFloat64(24 + i * 8, true));
  return tileSizes.includes(size) && iterations >= 64 && iterations <= 1200 && x % size === 0 && y % size === 0 &&
    allowedViews.some((preset) => preset.re === re && preset.im === im && preset.step === step &&
      supportsTileSize(preset.width, preset.height, size) &&
      x < preset.width && y < preset.height && width === Math.min(size, preset.width - x) &&
      height === Math.min(size, preset.height - y));
}

export function placeCounts(image, width, tile, counts) {
  for (let row = 0; row < tile.height; row++) {
    const source = row * tile.width * 2;
    image.set(counts.subarray(source, source + tile.width * 2), ((tile.y + row) * width + tile.x) * 2);
  }
}

const colors = [
  [4, 9, 18], [8, 29, 57], [13, 77, 129], [19, 156, 185],
  [115, 227, 229], [239, 255, 245], [18, 92, 150], [7, 16, 33],
];

export function colorTile(bytes, iterations) {
  const counts = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pixels = new Uint8ClampedArray(bytes.byteLength * 2);
  for (let pixel = 0; pixel < bytes.byteLength / 2; pixel++) {
    const count = counts.getUint16(pixel * 2, true);
    if (count >= iterations) {
      pixels.set([3, 8, 15, 255], pixel * 4);
      continue;
    }
    const shade = Math.min(colors.length - 1.00001, Math.log2(count + 1) * 0.78);
    const low = Math.floor(shade);
    const part = shade - low;
    for (let channel = 0; channel < 3; channel++) {
      pixels[pixel * 4 + channel] = colors[low][channel] * (1 - part) + colors[low + 1][channel] * part;
    }
    pixels[pixel * 4 + 3] = 255;
  }
  return pixels;
}
