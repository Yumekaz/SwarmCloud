// The same PCG streams and paired queue model as queue-simulation.wat.
// Each invocation owns one replication. Dispatches process bounded segments of that replication.
export const queueShader = /* wgsl */ `
struct Params { seed: u32, first: u32, count: u32, arrivals: u32, demand: u32, servers: u32, targetMs: u32, padding: u32 }
struct Trial {
  rng: vec2u, mean: u32, step: u32, at: u32, baseline: u32, expanded: u32,
  small: array<u32, 8>, large: array<u32, 8>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> trials: array<Trial>;
@group(0) @binding(2) var<storage, read_write> outcomes: array<u32>;

fn hiMul(a: u32, b: u32) -> u32 {
  let low = (a & 65535u) * (b & 65535u);
  let mid = (a >> 16u) * (b & 65535u) + (low >> 16u);
  let upper = (mid & 65535u) + (a & 65535u) * (b >> 16u);
  return (a >> 16u) * (b >> 16u) + (mid >> 16u) + (upper >> 16u);
}

fn add64(a: vec2u, b: vec2u) -> vec2u {
  let low = a.x + b.x;
  return vec2u(low, a.y + b.y + select(0u, 1u, low < a.x));
}

fn advance(state: vec2u, stream: vec2u) -> vec2u {
  let a = 0x4c957f2du;
  let b = 0x5851f42du;
  return add64(vec2u(state.x * a, hiMul(state.x, a) + state.y * a + state.x * b), stream);
}

fn random(state: ptr<function, vec2u>, stream: vec2u) -> u32 {
  let old = *state;
  *state = advance(old, stream);
  let lo = old.x ^ ((old.x >> 18u) | (old.y << 14u));
  let hi = old.y ^ (old.y >> 18u);
  let mixed = (lo >> 27u) | (hi << 5u);
  let rot = old.y >> 27u;
  return (mixed >> rot) | (mixed << ((0u - rot) & 31u));
}

fn serve(pool: ptr<function, array<u32, 8>>, servers: u32, arrival: u32, service: u32) -> u32 {
  var best = 0u;
  var available = (*pool)[0];
  for (var i = 1u; i < servers; i++) {
    if ((*pool)[i] < available) {
      available = (*pool)[i];
      best = i;
    }
  }
  let finish = max(arrival, available) + service;
  (*pool)[best] = finish;
  return finish - arrival;
}

@compute @workgroup_size(32)
fn simulate(@builtin(global_invocation_id) invocation: vec3u) {
  let index = invocation.x;
  if (index >= params.count) { return; }
  var trial = trials[index];
  let stream = vec2u((params.seed << 17u) | ((params.first + index) << 1u) | 1u, params.seed >> 15u);
  if (trial.step == 0u) {
    trial.rng = advance(add64(stream, vec2u(42u, 0u)), stream);
    trial.mean = params.demand - 10u + (random(&trial.rng, stream) & 31u);
  }
  let surge = params.arrivals / 4u;
  let end = min(params.arrivals, trial.step + 2048u);
  for (var step = trial.step; step < end; step++) {
    let interval = select(trial.mean, trial.mean / 2u, step >= surge && step < surge * 3u);
    trial.at += 1u + (((random(&trial.rng, stream) & 255u) * interval) >> 7u);
    let draw = random(&trial.rng, stream);
    let time = 15u + (draw & 63u) + select(0u, 120u, (draw & 448u) == 0u);
    trial.baseline += select(0u, 1u, serve(&trial.small, params.servers, trial.at, time) > params.targetMs);
    trial.expanded += select(0u, 1u, serve(&trial.large, params.servers + 2u, trial.at, time) > params.targetMs);
  }
  trial.step = end;
  if (end == params.arrivals) {
    outcomes[index] = select(0u, 1u, trial.baseline * 20u > params.arrivals) |
      select(0u, 2u, trial.expanded * 20u > params.arrivals);
  } else {
    trials[index] = trial;
  }
}
`;
