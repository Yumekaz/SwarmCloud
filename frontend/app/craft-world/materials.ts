import type { Engine } from "noa-engine";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";

export const terrainMaterials = [
  ["Bedrock", "#253044"], ["Alpine moss", "#859a5b"], ["Slate", "#677187"], ["Silver shale", "#929da8"],
  ["Copper stone", "#b77e58"], ["River sand", "#cdb78a"], ["Snow", "#e3e6df"], ["Water", "#3b939f"],
  ["Cedar bark", "#7c573f"], ["Cedar needles", "#4d866a"], ["Loam", "#80765c"], ["Autumn leaves", "#d49746"],
  ["Aster crystal", "#79dfc0"], ["Meadow", "#9ba963"], ["Cedar tips", "#6da581"],
] as const;
export const buildingMaterials = [3, 9, 12, 13] as const;
export const materialName = (id: number) => terrainMaterials[id - 1]?.[0] ?? "Air";

function makeAtlas() {
  const image = document.createElement("canvas");
  const size = 16;
  image.width = size;
  image.height = size * (terrainMaterials.length + 2);
  const ctx = image.getContext("2d")!;
  const data = ctx.createImageData(image.width, image.height);
  const colors = [...terrainMaterials.map(([, color]) => color), "#768153", "#a29b68"];
  for (const [layer, tint] of colors.entries()) {
    const color = parseInt(tint.slice(1), 16);
    const r = color >> 16, g = (color >> 8) & 255, b = color & 255;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const speckle = ((Math.imul(x + y * size + 1, 17431) ^ Math.imul(layer + y + 35, 12401)) & 31) - 15;
      const pattern = layer === 8 ? ((x >> 1) % 3 === 0 ? -18 : 4)
        : layer === 12 ? ((x + y * 2) % 13 <= 1 ? 39 : -5)
          : layer === 2 || layer === 3 ? (y % 8 === 5 ? -17 : 0) : 0;
      const offset = ((layer * size + y) * size + x) * 4;
      data.data.set([r + speckle * .53 + pattern, g + speckle * .53 + pattern, b + speckle * .53 + pattern, 255], offset);
    }
  }
  ctx.putImageData(data, 0, 0);
  return image.toDataURL("image/png");
}

export function registerMaterials(engine: Engine) {
  const textureURL = engine.rendering.engine?.webGLVersion === 2 ? makeAtlas() : "";
  const register = (name: string, tint: string, atlasIndex: number) => {
    const value = parseInt(tint.slice(1), 16);
    const color = [value >> 16, (value >> 8) & 255, value & 255].map((channel) => channel / 255);
    engine.registry.registerMaterial(name, textureURL ? { textureURL, atlasIndex } : { color });
  };
  engine.registry.registerMaterial("Water", { color: [.21, .53, .60, .79] });
  register("Moss edge", "#768153", terrainMaterials.length);
  register("Meadow edge", "#a29b68", terrainMaterials.length + 1);
  const crystal = new StandardMaterial("Aster crystal", engine.rendering.getScene());
  crystal.diffuseColor = new Color3(.29, .69, .58);
  crystal.emissiveColor = new Color3(.10, .38, .29);
  crystal.specularColor = new Color3(.16, .20, .18);
  crystal.freeze();
  for (const [i, [name, color]] of terrainMaterials.entries()) {
    const id = i + 1;
    if (id === 8) {
      engine.registry.registerBlock(id, { material: "Water", solid: false, opaque: false, fluid: true });
      continue;
    }
    if (id === 13) {
      engine.registry.registerMaterial(name, { renderMaterial: crystal });
      engine.registry.registerBlock(id, { material: name });
      continue;
    }
    register(name, color, i);
    const material = id === 2 ? [name, "Loam", "Moss edge"]
      : id === 14 ? [name, "Loam", "Meadow edge"] : name;
    // Loam must already have a material id when moss is registered.
    if (id === 2) register("Loam", terrainMaterials[10][1], 10);
    engine.registry.registerBlock(id, { material });
  }
}
