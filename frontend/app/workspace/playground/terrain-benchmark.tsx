"use client";

import { useEffect, useRef, useState } from "react";
import { voxelRef, voxelWindow, type WorldSpec } from "../../../../shared/voxel-world.mjs";
import { adaptiveTerrain, measureTerrain, openLocalTerrain, type Mode, type TerrainFeed, type Trial } from "./terrain-client";
import { WorkspaceIcon } from "../icons";

const labels = { local: "Local", swarm: "Swarm", adaptive: "Adaptive" } as const;
const cases = [1, 2] as const;
const median = (numbers: number[]) => numbers.toSorted((a, b) => a - b)[Math.floor(numbers.length / 2)];
const trialsPerPath = 3;

export function TerrainBenchmark({ world, cluster, free, playing, onBusy, feed }: {
  world: WorldSpec; cluster: string; free: number; playing: boolean; onBusy(value: boolean): void; feed: TerrainFeed;
}) {
  const [radius, setRadius] = useState<1 | 2>(2);
  const [trials, setTrials] = useState<Trial[]>([]);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState("");
  const [selection, setSelection] = useState("");
  const [slots, setSlots] = useState(0);
  const output = useRef<unknown>(null);
  const work = useRef<AbortController | null>(null);
  const count = (radius * 2 + 1) ** 2;

  useEffect(() => () => work.current?.abort(), []);

  async function compare() {
    if (work.current || !cluster || free < 1 || playing) return;
    const controller = new AbortController();
    work.current = controller;
    onBusy(true);
    setTrials([]); setError(""); setSelection(""); setPhase("Warming both execution paths…"); output.current = null;
    const { signal } = controller;
    const coordinates = voxelWindow({ x: -1, z: -1 }, radius);
    const hostSlots = Math.min(16, navigator.hardwareConcurrency || 1, count);
    setSlots(hostSlots);
    const done: Trial[] = [];
    try {
      const pool = await openLocalTerrain(hostSlots, signal);
      const run = (mode: Mode, route: "local" | "swarm") => measureTerrain(mode, route, world, coordinates, cluster, pool, signal, feed);
      const direct = await run("local", "local");
      const warm = await run("swarm", "swarm");
      if (direct.hash !== warm.hash) throw new Error("Local and swarm windows differed in warm-up. The comparison stopped.");
      const track = async (mode: Mode, route: "local" | "swarm") => {
        setPhase("Measuring " + labels[mode] + " · " + (done.length + 1) + " / " + 3 * trialsPerPath);
        const trial = await run(mode, route);
        if (trial.hash !== direct.hash) throw new Error("The terrain output changed. The comparison stopped.");
        done.push(trial);
        setTrials([...done]);
      };
      for (let i = 0; i < trialsPerPath; i++) {
        const order = i % 2 === 0 ? ["local", "swarm"] as const : ["swarm", "local"] as const;
        for (const route of order) await track(route, route);
      }
      const samples = (route: "local" | "swarm") => done.filter(({ mode }) => mode === route).map(({ readyMs }) => readyMs / count);
      const strategy = adaptiveTerrain(count, samples("local"), samples("swarm"), free, false);
      setSelection(strategy.reason);
      for (let i = 0; i < trialsPerPath; i++) await track("adaptive", strategy.route);
      output.current = { kernel: voxelRef, world, coordinates, protocol: "warm browser terrain window, first verified chunk and all chunks ready",
        localSlots: hostSlots, initialSwarmFreeSlots: free, adaptiveReason: strategy.reason, trials: done };
    } catch (issue) {
      setError(signal.aborted ? "Comparison cancelled." : issue instanceof Error ? issue.message : "The comparison failed.");
    } finally {
      work.current = null;
      controller.abort();
      setPhase("");
      onBusy(false);
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(output.current, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "swarmcraft-comparison.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const top = Math.max(1, ...trials.map(({ readyMs }) => readyMs));
  return <details className="workspace-surface craft-benchmark">
    <summary className="deck-bar"><h2><WorkspaceIcon name="chart" size={17} /> Compare terrain modes</h2><WorkspaceIcon name="chevron" size={16} /></summary>
    <div className="craft-benchmark__body">
      <p>Use one seed and one unedited region for all three modes. The comparison warms both paths, checks matching bytes and records {trialsPerPath} trials per mode.</p>
      <div className="craft-benchmark__controls">
        <label className="workspace-field">Window size<select value={radius} disabled={Boolean(phase)} onChange={(event) => {
          setRadius(Number(event.target.value) as 1 | 2); setTrials([]); setSelection(""); output.current = null;
        }}>{cases.map((value) => <option key={value} value={value}>{(value * 2 + 1) ** 2} chunks</option>)}</select></label>
        <button className="workspace-button" type="button" disabled={!cluster || !free || playing || Boolean(phase)} onClick={() => void compare()}>Run comparison</button>
        {phase && <button className="workspace-button" type="button" onClick={() => work.current?.abort()}>Cancel comparison</button>}
        {Boolean(output.current) && <button className="workspace-button" type="button" onClick={download}><WorkspaceIcon name="download" size={15} />Export JSON</button>}
      </div>
      {phase && <p role="status">{phase}</p>}
      {!phase && playing && <p>Close the world to benchmark generation without the renderer.</p>}
      {!phase && !playing && (!cluster || !free) && <p>Choose a live cluster with at least one free slot.</p>}
      {error && <p role="alert" className="craft-error">{error}</p>}
      {trials.length > 0 && <div className="craft-runs" aria-label="Measured terrain comparison">
        {(Object.keys(labels) as Mode[]).map((mode) => {
          const sample = trials.filter((item) => item.mode === mode);
          if (!sample.length) return null;
          const finish = median(sample.map(({ readyMs }) => readyMs));
          const transit = sample.flatMap(({ transportMeanMs }) => transportMeanMs == null ? [] : [transportMeanMs]);
          return <div className="craft-run" key={mode}>
            <div><strong>{labels[mode]}</strong><span>{finish.toFixed(1)} ms</span></div>
            <div className="craft-run__track" aria-hidden="true"><i style={{ width: (finish / top * 100) + "%" }} /></div>
            <small>{sample[0].route === "local" ? slots + " browser lanes" : "Wasimoff CPU"}
              {" · "}{sample.length} {sample.length === 1 ? "trial" : "trials"}{" · "}{Math.round(sample[0].count * 1000 / finish)} chunks/s
              {" · "}{median(sample.map(({ firstMs }) => firstMs)).toFixed(1)} ms to first chunk
              {transit.length > 0 && " · " + median(transit).toFixed(1) + " ms mean transit estimate/chunk"}</small>
          </div>;
        })}
        {selection && <p>{selection}</p>}
        {Boolean(output.current) && <p>Output matched in every trial. Timing ends when the browser receives the last chunk. Meshing and drawing are outside this comparison.</p>}
      </div>}
    </div>
  </details>;
}
