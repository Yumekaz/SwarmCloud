import type { RayParameters } from "../../live-client";
import { rayDepths, rayEdges, raySamples, rayScenes, raySizes } from "../../../../shared/ray-scene.mjs";

export function RayFields({ value, onChange, fixed }: { value: RayParameters; onChange: (value: RayParameters) => void; fixed: boolean }) {
  function field<K extends keyof RayParameters>(key: K, next: RayParameters[K]) {
    onChange({ ...value, [key]: next });
  }
  return <>
    <p className="risk-form-note">Trace light through glass, metal and matte surfaces. More samples reduce grain. More bounces reveal deeper reflections.</p>
    <label className="workspace-field render-strategy">Path tracing scene<select value={value.scene} onChange={(e) => field("scene", Number(e.target.value))}>
      {Object.entries(rayScenes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select></label>
    <label className="workspace-field">Ray resolution<select value={value.width} onChange={(e) => {
      const size = raySizes.find((item) => item.width === Number(e.target.value));
      if (size) onChange({ ...value, ...size, tileSize: Math.ceil(size.width / value.tileSize) * Math.ceil(size.height / value.tileSize) <= 256 ? value.tileSize : 64 });
    }}>
      {raySizes.map(({ width, height }) => <option key={width} value={width}>{width} × {height}</option>)}
    </select></label>
    <label className="workspace-field">Samples per pixel<select value={value.samples} onChange={(e) => field("samples", Number(e.target.value))}>
      {raySamples.map((n) => <option key={n} value={n}>{n} spp</option>)}
    </select></label>
    <label className="workspace-field">Rendering quality<select value={value.depth} onChange={(e) => field("depth", Number(e.target.value))}>
      {Object.entries(rayDepths).map(([depth, label]) => <option key={depth} value={depth}>{label} · {depth} bounces</option>)}
    </select></label>
    {fixed && <label className="workspace-field">Ray tile edge<select value={value.tileSize} onChange={(e) => field("tileSize", Number(e.target.value))}>
      {rayEdges.filter((edge) => Math.ceil(value.width / edge) * Math.ceil(value.height / edge) <= 256).map((n) => <option key={n} value={n}>{n} px</option>)}
    </select></label>}
    <label className="workspace-field">Ray seed<input type="number" min={0} max={4294967295} required value={Number.isNaN(value.seed) ? "" : value.seed}
      onChange={(e) => field("seed", e.target.valueAsNumber)} /></label>
  </>;
}
