type Site = { x: number; y: number; z: number; light: number; seed: number };

export const particleCapacity = 16_000;
const nodeCapacity = 64;

function seededRandom() {
  let seed = 197721;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

export function sampleSwarm(art: HTMLImageElement, lightTheme: boolean) {
  const mask = document.createElement("canvas");
  mask.width = 256;
  mask.height = 160;
  const ctx = mask.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Unable to read the cloud density mask");
  ctx.drawImage(art, 0, 0, mask.width, mask.height);
  const pixels = ctx.getImageData(0, 0, mask.width, mask.height).data;
  const cumulative = new Float32Array(mask.width * mask.height);
  const light = new Float32Array(cumulative.length);
  let total = 0;

  for (let i = 0; i < cumulative.length; i++) {
    const offset = 4 * i;
    const brightness = (pixels[offset] * .19 + pixels[offset + 1] * .62 + pixels[offset + 2] * .19) / 255;
    const density = lightTheme ? Math.min(1, Math.max(0, .90 - brightness) * 1.4) : brightness;
    light[i] = density;
    total += Math.pow(Math.max(0, density - .05), 1.55);
    cumulative[i] = total;
  }

  if (total <= 0) throw new Error("Cloud density mask is empty");
  const random = seededRandom();
  function site(): Site {
    let low = 0;
    let high = cumulative.length - 1;
    const mark = random() * total;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (mark < cumulative[middle]) high = middle;
      else low = middle + 1;
    }
    const x = ((low % mask.width + random()) / mask.width) * 2 - 1;
    const y = 1 - ((Math.floor(low / mask.width) + random()) / mask.height) * 2;
    // The ridge occupies several planes. Foreground strands pull closer to the viewer.
    const z = (random() - .5) * .82 + Math.sin(x * 6.2 + y * 3.5) * .27 + Math.max(0, -y) * .3;
    return { x, y, z, light: light[low], seed: random() };
  }

  const nodes: Site[] = [];
  for (let attempts = 0; nodes.length < nodeCapacity && attempts < 650; attempts++) {
    const point = site();
    if (point.y < -.51 || point.y > .78 || point.x < -.48) continue;
    if (nodes.some((node) => Math.hypot(node.x - point.x, node.y - point.y) < .075)) continue;
    nodes.push(point);
  }

  const positions = new Float32Array(particleCapacity * 3);
  const traits = new Float32Array(particleCapacity * 3);
  for (let i = 0; i < particleCapacity; i++) {
    const point = nodes[i] ?? site();
    const offset = i * 3;
    positions.set([point.x, point.y, point.z], offset);
    traits.set([point.seed, point.light, Number(i < nodes.length)], offset);
  }

  const segments: number[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const from = nodes[i];
    const neighbours = nodes.slice(i + 1).map((to) => ({
      to,
      distance: Math.hypot((to.x - from.x) * 1.35, to.y - from.y, (to.z - from.z) * .35),
    })).filter(({ distance }) => distance < .29).sort((a, b) => a.distance - b.distance);
    for (const { to } of neighbours.slice(0, i % 3 === 0 ? 2 : 1)) {
      segments.push(from.x, from.y, from.z, to.x, to.y, to.z);
    }
  }
  return { positions, traits, segments: new Float32Array(segments), nodes: nodes.length };
}
