// Adapted from WASMHive examples_raytrace (MIT). See WASMHIVE-LICENSE.txt.
// Local-only verifier calls may request a smaller rectangle than a broker tile.
@external("wasi_snapshot_preview1", "fd_read")
declare function read(fd: i32, iov: usize, n: i32, size: usize): i32;
@external("wasi_snapshot_preview1", "fd_write")
declare function write(fd: i32, iov: usize, n: i32, size: usize): i32;
@external("wasi_snapshot_preview1", "proc_exit")
declare function fail(code: i32): void;

const control: usize = memory.data(64);
const output: usize = memory.data(96 * 96 * 4);
const centers = new StaticArray<v128>(24);
const colors = new StaticArray<v128>(24);
const radii = new StaticArray<f32>(24);
const materials = new StaticArray<i32>(24);
const fuzzes = new StaticArray<f32>(24);
let count = 0;
let state: u64 = 1;
let distance: f32 = 0;
let keyPosition = f32x4.splat(0);
let keyPower = f32x4.splat(0);
let skyLow = f32x4.splat(0);
let skyHigh = f32x4.splat(0);
let floorColor = f32x4.splat(0);
let floorAccent = f32x4.splat(0);

@inline function vec(x: f32, y: f32, z: f32): v128 {
  return f32x4.replace_lane(f32x4.replace_lane(f32x4.replace_lane(f32x4.splat(0), 0, x), 1, y), 2, z);
}
@inline function x(v: v128): f32 { return f32x4.extract_lane(v, 0); }
@inline function y(v: v128): f32 { return f32x4.extract_lane(v, 1); }
@inline function z(v: v128): f32 { return f32x4.extract_lane(v, 2); }
@inline function scale(v: v128, amount: f32): v128 { return f32x4.mul(v, f32x4.splat(amount)); }
@inline function dot(a: v128, b: v128): f32 {
  const m = f32x4.mul(a, b);
  return x(m) + y(m) + z(m);
}
@inline function unit(v: v128): v128 { return scale(v, 1 / Mathf.sqrt(dot(v, v))); }
function cross(a: v128, b: v128): v128 {
  return vec(y(a) * z(b) - z(a) * y(b), z(a) * x(b) - x(a) * z(b), x(a) * y(b) - y(a) * x(b));
}
@inline function random(): f32 {
  let value = state;
  value ^= value >> 12;
  value ^= value << 25;
  value ^= value >> 27;
  state = value;
  return <f32>((value * 0x2545F4914F6CDD1D) >> 40) * (1.0 / 16777216.0);
}
function randomUnit(): v128 {
  for (let attempt = 0; attempt < 32; attempt++) {
    const v = vec(2 * random() - 1, 2 * random() - 1, 2 * random() - 1);
    const n = dot(v, v);
    if (n > 1e-8 && n <= 1) return scale(v, 1 / Mathf.sqrt(n));
  }
  return vec(0, 1, 0);
}
@inline function reflection(dir: v128, normal: v128): v128 { return f32x4.sub(dir, scale(normal, 2 * dot(dir, normal))); }

function sphere(cx: f32, cy: f32, cz: f32, radius: f32, r: f32, g: f32, b: f32, material: i32, roughness: f32 = 0): void {
  unchecked(centers[count] = vec(cx, cy, cz));
  unchecked(radii[count] = radius);
  unchecked(colors[count] = vec(r, g, b));
  unchecked(materials[count] = material);
  unchecked(fuzzes[count++] = roughness);
}

function scene(id: i32): void {
  count = 0;
  if (id == 0) {
    keyPosition = vec(-3.0, 5.8, 3.5); keyPower = vec(24, 19, 14);
    skyLow = vec(.18, .26, .34); skyHigh = vec(.08, .21, .35);
    floorColor = vec(.10, .15, .18); floorAccent = vec(.22, .31, .34);
    sphere(-1.55, .92, .10, .92, .86, .38, .16, 1, .075);
    sphere(.02, 1.20, -.24, 1.20, .97, .99, 1, 2);
    sphere(1.63, .80, .51, .80, .08, .50, .54, 0);
    sphere(.86, .29, 2.05, .29, .91, .78, .51, 1, .04);
    sphere(-.70, .24, 2.15, .24, .55, .76, .88, 1, .05);
    sphere(-3.30, .44, -.65, .44, .14, .34, .38, 0);
    sphere(2.93, .42, -.91, .42, .76, .85, .88, 1, .09);
    sphere(-.95, .52, -2.12, .52, .12, .19, .24, 0);
    sphere(.65, .41, -2.01, .41, .87, .65, .34, 1, .11);
    sphere(5.25, 5, -5, .8, 2.9, 5.2, 7.5, 3);
    sphere(-4.7, 3.7, -4.5, .8, 7.5, 3.8, 1.5, 3);
  } else {
    keyPosition = vec(-5.7, 4.2, -1.9); keyPower = vec(34, 22, 12);
    skyLow = vec(.59, .33, .21); skyHigh = vec(.12, .28, .51);
    floorColor = vec(.58, .36, .20); floorAccent = vec(.35, .17, .095);
    sphere(0.20, 1.35, -.20, 1.35, .91, .94, .98, 1, .025);
    sphere(-1.93, .97, -.32, .97, .19, .24, .36, 0);
    sphere(1.95, .87, .37, .87, .97, .99, 1, 2);
    sphere(-.91, .32, 1.68, .32, .86, .63, .28, 1, .12);
    sphere(.48, .26, 2.26, .26, .45, .19, .10, 0);
    sphere(2.84, .28, -1.75, .28, .19, .37, .53, 0);
    sphere(-3.45, .50, -2.75, .50, .64, .31, .14, 0);
    sphere(-8.9, 1.0, -10.5, 3.5, .36, .17, .13, 0);
    sphere(5.5, .3, -12.7, 4.1, .44, .20, .12, 0);
    sphere(-.9, .15, -14.8, 3.3, .33, .15, .13, 0);
  }
}

// Index -1 is sky, index -2 is the ground plane.
function intersect(origin: v128, dir: v128, maximum: f32): i32 {
  distance = maximum;
  let found = -1;
  if (y(dir) < -1e-5) {
    const plane = -y(origin) / y(dir);
    if (plane > .001 && plane < distance) { distance = plane; found = -2; }
  }
  for (let i = 0; i < count; i++) {
    const oc = f32x4.sub(origin, unchecked(centers[i]));
    const halfB = dot(oc, dir);
    const radius = unchecked(radii[i]);
    const discriminant = halfB * halfB - (dot(oc, oc) - radius * radius);
    if (discriminant < 0) continue;
    const root = Mathf.sqrt(discriminant);
    let t = -halfB - root;
    if (t <= .001) t = -halfB + root;
    if (t > .001 && t < distance) { distance = t; found = i; }
  }
  return found;
}

function trace(origin: v128, dir: v128, depth: i32, id: i32): v128 {
  let energy = vec(1, 1, 1);
  let light = vec(0, 0, 0);
  for (let bounce = 0; bounce < depth; bounce++) {
    const hit = intersect(origin, dir, 10000);
    if (hit == -1) {
      const t = Mathf.max(0, y(dir));
      const sky = f32x4.add(scale(skyLow, 1 - t), scale(skyHigh, t));
      return f32x4.add(light, f32x4.mul(energy, sky));
    }
    const p = f32x4.add(origin, scale(dir, distance));
    let normal = hit < 0 ? vec(0, 1, 0) : scale(f32x4.sub(p, unchecked(centers[hit])), 1 / unchecked(radii[hit]));
    const facing = dot(dir, normal) < 0;
    if (!facing) normal = scale(normal, -1);
    const kind = hit < 0 ? 0 : unchecked(materials[hit]);
    const albedo = hit >= 0 ? unchecked(colors[hit]) : (((<i32>Mathf.floor(x(p) * .75) + <i32>Mathf.floor(z(p) * .75)) & 1) == 0 && id == 0 ? floorAccent : floorColor);
    if (kind == 3) return f32x4.add(light, f32x4.mul(energy, albedo));
    if (kind == 0) {
      energy = f32x4.mul(energy, albedo);
      const emitter = f32x4.add(keyPosition, scale(randomUnit(), id == 0 ? 1.30 : 1.65));
      const toLight = f32x4.sub(emitter, p);
      const squared = dot(toLight, toLight);
      const lightDir = scale(toLight, 1 / Mathf.sqrt(squared));
      const cosine = dot(normal, lightDir);
      if (cosine > 0 && intersect(f32x4.add(p, scale(normal, .002)), lightDir, Mathf.sqrt(squared) - .003) == -1) {
        light = f32x4.add(light, f32x4.mul(energy, scale(keyPower, cosine / Mathf.max(1, squared))));
      }
      if (hit == -2 && id == 0 && random() < .19) {
        // Layer a low-weight rough reflection over the matte floor.
        dir = unit(f32x4.add(reflection(dir, normal), scale(randomUnit(), .14)));
      } else {
        dir = unit(f32x4.add(normal, randomUnit()));
      }
    } else if (kind == 1) {
      energy = f32x4.mul(energy, albedo);
      dir = unit(f32x4.add(reflection(dir, normal), scale(randomUnit(), unchecked(fuzzes[hit]))));
      if (dot(dir, normal) <= 0) return light;
    } else {
      const eta: f32 = facing ? 1.0 / 1.50 : 1.50;
      const cos = Mathf.min(1, -dot(dir, normal));
      const sin2 = eta * eta * (1 - cos * cos);
      const k: f32 = 1 - cos;
      if (sin2 > 1 || .04 + .96 * k * k * k * k * k > random()) dir = reflection(dir, normal);
      else dir = unit(f32x4.add(scale(f32x4.add(dir, scale(normal, cos)), eta), scale(normal, -Mathf.sqrt(1 - sin2))));
    }
    origin = f32x4.add(p, scale(dir, .001));
  }
  return light;
}

function shade(value: f32): u8 {
  // Reinhard tone mapping followed by a deterministic gamma-2 approximation.
  const linear = Mathf.max(0, value);
  return <u8>Mathf.min(255, 256 * Mathf.sqrt(linear / (1 + linear)));
}

export function _start(): void {
  store<u32>(control, <u32>(control + 16));
  store<u32>(control + 4, 44);
  if (read(0, control, 1, control + 8) != 0 || load<u32>(control + 8) != 44) { fail(2); return; }
  const id = load<i32>(control + 16), width = load<i32>(control + 20), height = load<i32>(control + 24);
  const samples = load<i32>(control + 28), depth = load<i32>(control + 32), seed = load<u32>(control + 40);
  const left = load<i32>(control + 44), top = load<i32>(control + 48), w = load<i32>(control + 52), h = load<i32>(control + 56);
  if (<u32>id > 1 || width < 1 || width > 1024 || height < 1 || height > 640 || samples < 1 || samples > 64 ||
      depth < 1 || depth > 8 || w < 1 || w > 96 || h < 1 || h > 96 || left < 0 || top < 0 || left > width - w || top > height - h) { fail(2); return; }
  scene(id);
  const camera = id == 0 ? vec(4.7, 2.65, 8.8) : vec(3.5, 2.4, 9.9);
  const ahead = unit(f32x4.sub(vec(0, .90, 0), camera));
  const across = unit(cross(ahead, vec(0, 1, 0)));
  const up = cross(across, ahead);
  const spread: f32 = id == 0 ? .265 : .275;
  const horizontal = scale(across, spread * <f32>width / <f32>height);
  const vertical = scale(up, spread);
  let pos = output;
  for (let row = top; row < top + h; row++) for (let col = left; col < left + w; col++) {
    let sum = vec(0, 0, 0);
    for (let sample = 0; sample < samples; sample++) {
      state = ((<u64>seed << 32) ^ (<u64>col << 18) ^ (<u64>row << 7) ^ (<u64>sample << 1) ^ 0x9e3779b97f4a7c15) | 1;
      const px: f32 = 2 * (<f32>col + random()) / <f32>width - 1;
      const py: f32 = 1 - 2 * (<f32>row + random()) / <f32>height;
      const ray = unit(f32x4.add(ahead, f32x4.add(scale(horizontal, px), scale(vertical, py))));
      sum = f32x4.add(sum, trace(camera, ray, depth, id));
    }
    const color = scale(sum, 1 / <f32>samples);
    store<u8>(pos, shade(x(color))); store<u8>(pos + 1, shade(y(color)));
    store<u8>(pos + 2, shade(z(color))); store<u8>(pos + 3, 255);
    pos += 4;
  }
  const length = <u32>(pos - output);
  store<u32>(control, <u32>output); store<u32>(control + 4, length);
  if (write(1, control, 1, control + 8) != 0 || load<u32>(control + 8) != length) fail(3);
}
