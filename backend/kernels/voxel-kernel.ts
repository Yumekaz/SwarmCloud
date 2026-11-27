@external("wasi_snapshot_preview1", "fd_read")
declare function read(fd: i32, iov: usize, n: i32, size: usize): i32;
@external("wasi_snapshot_preview1", "fd_write")
declare function write(fd: i32, iov: usize, n: i32, size: usize): i32;
@external("wasi_snapshot_preview1", "proc_exit")
declare function fail(code: i32): void;

const control: usize = memory.data(36);
const output: usize = memory.data(8192);
const water = 15;
let seed: u32 = 0;
let rift = false;

@inline function hash(x: i32, y: i32, z: i32, salt: u32): u32 {
  let h = seed ^ (salt * 0x9e3779b9) ^ (<u32>x * 0x1f123bb5) ^ (<u32>y * 0x2c1b3c6d) ^ (<u32>z * 0x5f356495);
  h = (h ^ (h >> 16)) * 0x7feb352d;
  h = (h ^ (h >> 15)) * 0x846ca68b;
  return h ^ (h >> 16);
}

@inline function sample(x: i32, z: i32, salt: u32): f64 {
  return <f64>(hash(x, 0, z, salt) & 65535) / 65535.0;
}
@inline function blend(a: f64, b: f64, t: f64): f64 { return a + (b - a) * t; }
@inline function ease(t: f64): f64 { return t * t * (3 - 2 * t); }
@inline function saturate(t: f64): f64 { return min(1.0, max(0.0, t)); }

function noise(x: f64, z: f64, salt: u32): f64 {
  const i = <i32>Math.floor(x), k = <i32>Math.floor(z);
  const u = ease(x - <f64>i), v = ease(z - <f64>k);
  return blend(blend(sample(i, k, salt), sample(i + 1, k, salt), u),
    blend(sample(i, k + 1, salt), sample(i + 1, k + 1, salt), u), v);
}

function river(x: i32, z: i32): f64 {
  const channel = 7 + 30 * (noise(<f64>z / 53, 1.1, 118) - .5) + 10 * (noise(<f64>z / 18, 2.3, 119) - .5);
  return Math.abs(<f64>x - channel);
}

function surface(x: i32, z: i32): i32 {
  const px = <f64>x, pz = <f64>z;
  const distance = river(x, z);
  const bank = ease(saturate((distance - 3.2) / 19));
  const slope = ease(saturate((distance - 15) / (rift ? 20.0 : 34.0)));
  const broad = noise(px / 70, pz / 70, 61);
  const crest = 1 - Math.abs(2 * noise(px / 35, pz / 41, 72) - 1);
  const detail = noise(px / 10, pz / 10, 84) + .46 * noise(px / 4, pz / 4, 85);
  const cliffs = slope * (broad * 29 + crest * crest * (rift ? 21 : 27));
  const hill = 11.5 + bank * (8 + detail * 6) + cliffs;
  const landing = ease(saturate((Math.hypot(px + 14, pz + 10) - 4) / 9));
  return <i32>min(59.0, blend(26, hill, landing));
}

function column(target: usize, x: i32, z: i32): void {
  const top = surface(x, z);
  const climate = noise(<f64>x / 27, <f64>z / 27, 25);
  const texture = sample(x, z, 55);
  const topMaterial = top > 47 + 6 * climate ? (texture > .81 ? 4 : 7)
    : top > 39 + 5 * climate ? (texture > .6 ? 4 : 3)
      : top <= water + 2 ? (texture > .65 ? 5 : 6)
        : rift && climate < .55 ? (texture < .4 ? 11 : 5) : (texture < .26 ? 14 : 2);
  const caveA = noise(<f64>x / 22, <f64>z / 22, 71);
  const caveB = noise(<f64>x / 12, <f64>z / 12, 88);
  const caveY = 6 + <i32>(caveB * 19);
  const caveOpen = Math.abs(caveA - .5) < .085 && (river(x, z) > 12 || caveY < 10);
  const tunnelHeight = caveB > .5 ? 2 : 3;
  let treeDist = 10, treeBase = -10, treeHeight = 0, golden = false;
  // World-aligned tree candidates keep canopies continuous across chunk edges.
  const i = <i32>Math.floor(<f64>x / 7), k = <i32>Math.floor(<f64>z / 7);
  for (let gx = i - 1; gx <= i + 1; gx++) for (let gz = k - 1; gz <= k + 1; gz++) {
    const roll = hash(gx, 0, gz, 111);
    const tx = gx * 7 + 1 + <i32>((roll >> 4) % 5), tz = gz * 7 + 1 + <i32>((roll >> 11) % 5);
    const dx = abs(x - tx), dz = abs(z - tz), distance = dx + dz;
    if (distance >= treeDist || distance > 3 || (roll & 15) > (rift ? 5 : 12)) continue;
    if (abs(tx + 14) < 8 && abs(tz + 10) < 8 && (tx + 14) * (tx + 14) + (tz + 10) * (tz + 10) < 59) continue;
    const base = surface(tx, tz);
    if (base <= water + 3 || base >= 44 || noise(<f64>tx / 25, <f64>tz / 25, 25) < .24) continue;
    treeDist = distance;
    treeBase = base;
    treeHeight = 4 + <i32>((roll >> 22) % 4);
    golden = (roll & 3) === 0;
  }
  const crystals = top > water + 2 && top < 48 && treeDist > 2 && (hash(x, 9, z, 156) % (rift ? 38 : 95) === 0);
  let pair: u8 = 0;
  for (let y = 0; y < 64; y++) {
    let material: u8 = 0;
    if (y == 0) material = 1;
    else if (y <= top) {
      if (caveOpen && y > 2 && y < top - (caveB > .66 ? 0 : 3) && abs(y - caveY) <= tunnelHeight) {
        material = y == caveY - tunnelHeight && hash(x, y, z, 181) % 41 == 0 ? 13 : 0;
      } else if (y == top) material = <u8>topMaterial;
      else if (y > top - 3 && topMaterial != 3 && topMaterial != 4) material = top <= water + 2 ? 6 : 11;
      else material = (y + <i32>(climate * 10)) % 11 == 0 ? 5 : texture > .70 ? 4 : 3;
    } else if (y <= water) material = 8;
    else {
      const branch = y - treeBase;
      if (treeDist == 0 && branch > 0 && branch < treeHeight) material = 9;
      else if (branch >= 3 && branch <= treeHeight + 1) {
        const radius = branch >= treeHeight + 1 ? 0 : branch == treeHeight ? 1 : branch % 2 == 0 ? 2 : 3;
        if (treeDist <= radius) material = golden ? 12 : branch == treeHeight ? 15 : 10;
      }
      if (material == 0 && crystals && y == top + 1) material = 13;
    }
    if ((y & 1) == 0) pair = material;
    else store<u8>(target + <usize>(y >> 1), pair | (material << 4));
  }
}

export function _start(): void {
  store<u32>(control, <u32>(control + 16));
  store<u32>(control + 4, 20);
  if (read(0, control, 1, control + 8) != 0 || load<u32>(control + 8) != 20) { fail(2); return; }
  seed = load<u32>(control + 16);
  const chunkX = load<i32>(control + 20), chunkZ = load<i32>(control + 24);
  const style = load<u32>(control + 28), probe = load<i32>(control + 32);
  if (chunkX < -2047 || chunkX > 2047 || chunkZ < -2047 || chunkZ > 2047 ||
      style > 1 || probe < -1 || probe >= 256) { fail(2); return; }
  rift = style == 1;
  let length: u32 = 32;
  if (probe >= 0) column(output, chunkX * 16 + (probe >> 4), chunkZ * 16 + (probe & 15));
  else {
    length = 8192;
    for (let at = 0; at < 256; at++) column(output + <usize>(at * 32), chunkX * 16 + (at >> 4), chunkZ * 16 + (at & 15));
  }
  store<u32>(control, <u32>output);
  store<u32>(control + 4, length);
  if (write(1, control, 1, control + 8) != 0 || load<u32>(control + 8) != length) fail(3);
}
