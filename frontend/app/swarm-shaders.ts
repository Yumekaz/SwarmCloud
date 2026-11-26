const displacement = /* glsl */ `
  uniform float uTime;
  uniform float uReveal;
  uniform vec2 uPointer;
  uniform vec2 uParallax;
  uniform float uInfluence;
  uniform float uAspect;

  vec2 flow(vec2 p) {
    float phase = uTime * .21;
    float ridge = sin(p.x * 6.8 + p.y * 4.6 - phase);
    vec2 drift = vec2(
      sin(p.y * 5.0 - p.x * 2.6 + phase * .73) * .004 + ridge * .002,
      cos(p.x * 5.2 - p.y * 2.2 + phase) * .006 - ridge * .002
    );
    vec2 delta = p - uPointer;
    vec2 screenDelta = delta * vec2(uAspect, 1.0);
    float focus = exp(-dot(screenDelta, screenDelta) * 4.4) * uInfluence;
    return p + drift + (delta * .10 + vec2(0.0, .006)) * focus
      + uParallax * .008;
  }

  vec2 swirl(vec3 p) {
    vec2 drift = vec2(
      sin(p.y * 8.0 + p.z * 9.0 + uTime * .31),
      cos(p.x * 9.0 - p.z * 8.0 + uTime * .27)
    ) * (.004 + abs(p.z) * .006);
    vec2 depth = uParallax * p.z * .014;
    return flow(p.xy) + drift + depth + p.xy * (1.0 - uReveal) * .025;
  }
`;

// Warp the artwork on a subdivided mesh so the larger folds move with the
// points, while the mesh's padded edges keep the canvas covered.
export const cloudVertex = /* glsl */ `
  ${displacement}
  varying vec2 vCloudUv;

  void main() {
    vCloudUv = position.xy * .5 + .5;
    gl_Position = vec4(flow(position.xy), 0.0, 1.0);
  }
`;

export const cloudFragment = /* glsl */ `
  uniform sampler2D uCloud;
  varying vec2 vCloudUv;

  void main() {
    gl_FragColor = texture2D(uCloud, vCloudUv);
    #include <colorspace_fragment>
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
    vLight = uReveal * pulse * (mix(.46, 1.15, depth) + nearCursor * .35);
  }
`;

export const particleFragment = /* glsl */ `
  varying vec3 vTraits;
  varying float vLight;
  uniform float uLightTheme;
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
    vec3 daylight = mix(vec3(.01, .30, .39), vec3(.04, .67, .75), vTraits.x);
    gl_FragColor = vec4(mix(color, daylight, uLightTheme), opacity * mix(1.0, .61, uLightTheme));
  }
`;

export const lineVertex = /* glsl */ `
  ${displacement}
  varying float vSignal;
  void main() {
    vec2 p = swirl(position);
    float proximity = exp(-length((p - uPointer) * vec2(uAspect, 1.0)) * 3.4);
    vSignal = uReveal * (.07 + .058 * sin(uTime * .60 + p.x * 19.0 - p.y * 14.0) + proximity * uInfluence * .10);
    gl_Position = vec4(p, 0.0, 1.0);
  }
`;

export const lineFragment = /* glsl */ `
  varying float vSignal;
  uniform float uLightTheme;
  void main() {
    vec3 color = mix(vec3(.10, .64, .86), vec3(.04, .30, .40), uLightTheme);
    gl_FragColor = vec4(color, vSignal * mix(1.0, .72, uLightTheme));
  }
`;
