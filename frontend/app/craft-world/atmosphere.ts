import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import type { Engine } from "noa-engine";

const zenith = [new Color3(.33, .59, .78), new Color3(.04, .07, .16)];
const horizon = [new Color3(.76, .82, .78), new Color3(.14, .23, .34)];
const direct = [new Color3(1, .88, .67), new Color3(.38, .53, .83)];
const sunVector = new Vector3(.58, .43, .69).normalize();

export function makeAtmosphere(noa: Engine) {
  const scene = noa.rendering.getScene();
  const sky = CreateBox("Basin sky", { size: 380, sideOrientation: Mesh.BACKSIDE }, scene);
  sky.infiniteDistance = true;
  sky.isPickable = false;
  sky.alwaysSelectAsActiveMesh = true;
  const shader = new ShaderMaterial("Basin sky", scene, {
    vertexSource: [
      "precision highp float;",
      "attribute vec3 position;",
      "uniform mat4 worldViewProjection;",
      "varying vec3 vDir;",
      "void main(){ vDir=position; gl_Position=worldViewProjection*vec4(position,1.0); }",
    ].join("\n"),
    fragmentSource: [
      "precision mediump float;",
      "varying vec3 vDir;",
      "uniform vec3 zenith, horizon, sun;",
      "uniform float dusk;",
      "float rnd(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }",
      "float noise(vec2 p){ vec2 t=fract(p); t=t*t*(3.0-2.0*t); vec2 i=floor(p);",
      "return mix(mix(rnd(i),rnd(i+vec2(1,0)),t.x),mix(rnd(i+vec2(0,1)),rnd(i+vec2(1,1)),t.x),t.y); }",
      "void main(){ vec3 d=normalize(vDir); float h=max(d.y,0.0);",
      "vec3 col=mix(horizon,zenith,pow(h,.48));",
      "float beam=max(dot(d,sun),0.0);",
      "col+=pow(beam,8.0)*vec3(.28,.17,.05)*(1.0-dusk)+smoothstep(.9984,.9993,beam)*mix(vec3(1,.88,.64),vec3(.38,.47,.65),dusk);",
      "vec2 uv=d.xz/(.24+h)*3.0; float n=noise(uv)+noise(uv*2.37)*.32+noise(uv*5.36)*.14;",
      "float clouds=smoothstep(.81,.98,n)*smoothstep(.05,.28,h);",
      "col=mix(col,mix(vec3(.96,.89,.77),vec3(.24,.31,.48),dusk),clouds*.77);",
      "vec2 grid=vec2(atan(d.z,d.x),d.y)*81.0;",
      "vec2 star=fract(grid)-.5;",
      "col+=dusk*.75*step(.985,rnd(floor(grid)))*(1.0-smoothstep(.02,.13,length(star)))*smoothstep(.1,.43,h);",
      "gl_FragColor=vec4(col,1.0); }",
    ].join("\n"),
  }, { attributes: ["position"], uniforms: ["worldViewProjection", "zenith", "horizon", "sun", "dusk"] });
  shader.disableDepthWrite = true;
  shader.setVector3("sun", sunVector);
  sky.material = shader;
  noa.rendering.addMeshToScene(sky);
  scene.fogMode = 3;
  scene.fogStart = 36;
  const light = noa.rendering.light!;
  light.direction = sunVector.scale(-1);

  return (dusk: number, distance: number) => {
    const tone = Color3.Lerp(horizon[0], horizon[1], dusk);
    scene.clearColor = new Color4(tone.r, tone.g, tone.b, 1);
    scene.fogColor = tone.scale(.92);
    scene.fogStart = Math.min(36, distance * 8);
    scene.fogEnd = distance * 16 + 8;
    light.diffuse = Color3.Lerp(direct[0], direct[1], dusk);
    // Keep a minimum fill level so silhouettes and blocks remain readable at night.
    light.intensity = 1.08 - dusk * .39;
    shader.setColor3("zenith", Color3.Lerp(zenith[0], zenith[1], dusk));
    shader.setColor3("horizon", tone);
    shader.setFloat("dusk", dusk);
  };
}
