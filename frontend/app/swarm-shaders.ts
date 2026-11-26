const displacement = /* glsl */ `
  uniform float uTime;
  uniform float uReveal;
  uniform vec2 uPointer;
  uniform vec2 uParallax;
  uniform float uInfluence;
  uniform float uAspect;

  vec2 swirl(vec3 p) {
    float ripple = sin(p.x * 9.0 + p.y * 5.0 + p.z * 4.0 + uTime * 0.65);
    vec2 drift = vec2(
      sin(p.y * 6.0 - p.z * 3.0 + uTime * 0.49) + ripple * .38,
      cos(p.x * 5.8 + p.z * 2.3 + uTime * .45) - ripple * .51
    );
    vec2 delta = p.xy - uPointer;
    vec2 screenDelta = delta * vec2(uAspect, 1.0);
    float focus = exp(-dot(screenDelta, screenDelta) * 7.0) * uInfluence;
    vec2 curl = vec2(-screenDelta.y / uAspect, screenDelta.x);
    vec2 centre = vec2(.27, -.03);
    return centre + (p.xy - centre) * (1.0 + p.z * .035)
      + drift * (.010 + p.z * .005)
      + (delta * .23 + curl * .12) * focus
      + uParallax * (.013 + p.z * .018)
      + (p.xy - centre) * (1.0 - uReveal) * .086;
  }
`;

export const particleVertex = /* glsl */ `
  ${displacement}
  uniform float uDpr;
  uniform float uScale;
  attribute vec3 aTraits;
  varying vec3 vTraits;
  varying float vLight;

  void main() {
    vTraits = aTraits;
    float pulse = .78 + .22 * sin(uTime * (1.2 + aTraits.x) + aTraits.x * 29.0 + position.z * 7.0);
    float depth = smoothstep(-.63, .75, position.z);
    float nearCursor = exp(-length((position.xy - uPointer) * vec2(uAspect, 1.0)) * 4.0) * uInfluence;
    float grain = mix(.62, 2.25, pow(aTraits.x, 4.0)) * mix(.76, 1.48, depth);
    float node = mix(5.0, 10.0, aTraits.x) * pulse;
    gl_PointSize = max(1.0, mix(grain, node, aTraits.z) * uDpr * uScale);
    gl_Position = vec4(swirl(position), 0.0, 1.0);
    vLight = uReveal * pulse * (mix(.46, 1.15, depth) + nearCursor * 1.3);
  }
`;

export const particleFragment = /* glsl */ `
  varying vec3 vTraits;
  varying float vLight;
  void main() {
    float r = length(gl_PointCoord - vec2(.5));
    float glow = exp(-r * r * 17.0) * (1.0 - smoothstep(.35, .5, r));
    float core = 1.0 - smoothstep(.025, .2, r);
    vec3 ice = mix(vec3(.02, .67, .88), vec3(.73, .91, 1.0), smoothstep(.46, .99, vTraits.x));
    float opacity = glow * (.13 + vTraits.y * .37) * vLight;
    vec3 color = ice;
    if (vTraits.z > .5) {
      opacity = (glow * .31 + core * .92) * vLight;
      color = mix(vec3(.04, .71, .93), vec3(.80, .96, 1.0), core);
    }
    gl_FragColor = vec4(color, opacity);
  }
`;

export const lineVertex = /* glsl */ `
  ${displacement}
  varying float vSignal;
  void main() {
    vec2 p = swirl(position);
    float proximity = exp(-length((p - uPointer) * vec2(uAspect, 1.0)) * 3.4);
    vSignal = uReveal * (.08 + .075 * sin(uTime * 1.07 + p.x * 19.0 - p.y * 14.0) + proximity * uInfluence * .24);
    gl_Position = vec4(p, 0.0, 1.0);
  }
`;

export const lineFragment = /* glsl */ `
  varying float vSignal;
  void main() { gl_FragColor = vec4(.10, .64, .86, vSignal); }
`;
