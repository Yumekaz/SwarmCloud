import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import wabt from "wabt";
import { frontend, projectRoot, upstream, runtime, revision, loadKernel, hash } from "./config.mjs";
import { fractalRef } from "../shared/mandelbrot.mjs";
import { simulationRef } from "../shared/queue-simulation.mjs";
import { rayRef } from "../shared/ray-scene.mjs";
import { voxelRef } from "../shared/voxel-world.mjs";

const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: upstream, encoding: "utf8" }).trim();
if (head !== revision) throw new Error("Wasimoff checkout differs from the Phase 0 revision.");
const edits = execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: upstream, encoding: "utf8" });
if (edits.trim()) throw new Error("The pinned Wasimoff checkout contains tracked source changes.");
await loadKernel();
await mkdir(runtime, { recursive: true });
const library = resolve(upstream, "webprovider/lib");
const typeConfig = resolve(runtime, "provider-tsconfig.json");
await writeFile(typeConfig, JSON.stringify({
  compilerOptions: {
    target: "ES2022", module: "ESNext", moduleResolution: "Bundler",
    lib: ["ESNext", "DOM", "DOM.Iterable", "WebWorker"], strict: true, skipLibCheck: true,
    noEmit: true, allowJs: true, types: [], paths: { "@wasimoff/*": [library + "/*"] },
  },
  files: [resolve(frontend, "worker/provider.ts"), resolve(projectRoot, "backend/wasimoff-wire.mts"), resolve(projectRoot, "shared/render-timings.mts")],
}));
execFileSync(process.execPath, [resolve(projectRoot, "node_modules/typescript/bin/tsc"), "-p", typeConfig], { stdio: "inherit" });
const toolkit = await wabt();
for (const [name, reference] of [["mandelbrot", fractalRef], ["queue-simulation", simulationRef]]) {
  const source = name + ".wat";
  const mod = toolkit.parseWat(source, await readFile(resolve(projectRoot, "backend/kernels", source), "utf8"));
  try {
    mod.validate();
    const { buffer } = mod.toBinary({ write_debug_names: false });
    if ("sha256:" + hash(buffer) !== reference) throw new Error("Compiled " + name + " module does not match the trusted hash.");
    await writeFile(resolve(runtime, name + ".wasm"), buffer);
  } finally {
    mod.destroy();
  }
}
for (const [source, name, ref, features] of [
  ["ray-kernel", "ray-trace", rayRef, ["--enable", "simd"]],
  ["voxel-kernel", "voxel-chunk", voxelRef, []],
]) {
  const wasm = resolve(runtime, name + ".wasm");
  execFileSync(process.execPath, [resolve(projectRoot, "node_modules/assemblyscript/bin/asc.js"), resolve(projectRoot, "backend/kernels", source + ".ts"),
    "--runtime", "stub", ...features, "--use", "abort=", "--optimize", "--noAssert", "--outFile", wasm], { cwd: frontend, stdio: "inherit" });
  if ("sha256:" + hash(await readFile(wasm)) !== ref) throw new Error("Compiled " + name + " does not match the trusted hash.");
}
const vite = await import(pathToFileURL(resolve(upstream, "webprovider/node_modules/vite/dist/node/index.js")));
const destination = resolve(runtime, "provider");
await vite.build({
  configFile: false,
  root: frontend,
  base: "/live-runtime/",
  publicDir: false,
  cacheDir: resolve(runtime, "vite-cache"),
  resolve: { alias: { "@wasimoff": library } },
  worker: { format: "es" },
  build: {
    outDir: destination,
    emptyOutDir: true,
    target: "es2022",
    lib: { entry: resolve(frontend, "worker/provider.ts"), formats: ["es"], fileName: () => "provider.js" },
  },
});
await copyFile(resolve(upstream, "LICENSE"), resolve(destination, "wasimoff-license.txt"));
await copyFile(resolve(upstream, "wasi-apps/travelling_salesman/LICENSE"), resolve(destination, "kernel-license.txt"));
await copyFile(resolve(projectRoot, "backend/kernels/WASMHIVE-LICENSE.txt"), resolve(destination, "ray-license.txt"));
await writeFile(resolve(destination, "revision.txt"), revision + "\n");
