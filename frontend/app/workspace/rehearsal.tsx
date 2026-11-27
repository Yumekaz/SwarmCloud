"use client";

import { createContext, useContext, useEffect, useReducer, type ReactNode } from "react";
import {
  devices, disconnectDesktop, readySimulation, startWorkerSimulation, stepSimulation, type Device, type Simulation,
} from "../swarm-simulation";
import { canRehearseRecovery, defaultConfig, type ClusterConfig, type RunScenario } from "./workspace-model";
import { taskEvents, type TopologyEvent } from "./topology-model";

export type RehearsalEvent = {
  kind: "started" | "returned" | "recovered" | "complete" | "control";
  message: string;
  elapsed: number;
  worker?: Device;
  tile?: number;
};

type Session = {
  run: Simulation | null;
  started: number;
  paused: boolean;
  events: RehearsalEvent[];
  traffic: TopologyEvent[];
};

type Action = {
  type: "start" | "step" | "disconnect" | "toggle-pause" | "reset";
  now: number;
};

type Cluster = { id: string; config: ClusterConfig; session: Session };
type WorkspaceState = { clusters: Cluster[]; activeId: string };
type WorkspaceAction =
  | { type: "run"; action: Action }
  | { type: "create"; id: string; name: string }
  | { type: "select"; id: string }
  | { type: "rename"; name: string }
  | { type: "worker"; worker: Device }
  | { type: "scenario"; scenario: RunScenario };

const emptySession: Session = { run: null, started: 0, paused: false, events: [], traffic: [] };
const initial: WorkspaceState = {
  clusters: [{ id: "local", config: defaultConfig, session: emptySession }],
  activeId: "local",
};
const ready = readySimulation(true);

function updateRun(session: Session, action: Action, config: ClusterConfig): Session {
  if (action.type === "reset") return emptySession;
  if (action.type === "start") {
    if (session.run?.status === "running") return session;
    const count = config.workers.length;
    const run = startWorkerSimulation(config.workers, config.scenario === "recovery");
    return {
      run: { ...run, notice: "Nine tiles dispatched to the rehearsal queue." },
      started: action.now,
      paused: false,
      traffic: taskEvents(undefined, run),
      events: [{ kind: "started", message: `Nine tiles queued across ${count} example ${count === 1 ? "worker" : "workers"}.`, elapsed: 0 }],
    };
  }

  const { run } = session;
  if (!run || run.status === "complete") return session;

  const elapsed = Math.max(0, action.now - session.started);
  if (action.type === "toggle-pause") {
    const paused = !session.paused;
    const event: RehearsalEvent = {
      kind: "control", message: paused ? "Rehearsal paused." : "Rehearsal resumed.", elapsed,
    };
    return { ...session, paused, events: [...session.events, event] };
  }

  if (action.type === "step" && session.paused) return session;
  if (action.type === "disconnect" && run.online.length < 2) return session;
  const next = action.type === "disconnect" ? disconnectDesktop(run) : stepSimulation(run);
  if (next === run) return session;
  const events = [...session.events];
  next.tiles.forEach((tile, index) => {
    if (tile.state !== "done" || run.tiles[index].state === "done") return;
    const worker = devices.find(({ id }) => id === tile.device)?.name;
    events.push({ kind: "returned", message: `${worker} returned tile ${tileNumber(index)}.`, elapsed, worker: tile.device, tile: index });
  });
  if (next.notice !== run.notice) {
    events.push({ kind: next.status === "complete" ? "complete" : "recovered", message: next.notice, elapsed });
  }
  return { ...session, run: next, events, traffic: [...session.traffic, ...taskEvents(run, next)] };
}

function reducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  const running = state.clusters.some(({ session }) => session.run?.status === "running");
  if (running && (action.type === "create" || action.type === "select")) return state;
  if (action.type === "create") {
    const cluster = { id: action.id, config: { ...defaultConfig, name: action.name }, session: emptySession };
    return { clusters: [...state.clusters, cluster], activeId: cluster.id };
  }
  if (action.type === "select") {
    return state.clusters.some(({ id }) => id === action.id) ? { ...state, activeId: action.id } : state;
  }

  return {
    ...state,
    clusters: state.clusters.map((cluster) => {
      if (cluster.id !== state.activeId) return cluster;
      if (action.type === "run") return { ...cluster, session: updateRun(cluster.session, action.action, cluster.config) };
      if (action.type === "rename") return { ...cluster, config: { ...cluster.config, name: action.name } };
      if (cluster.session.run?.status === "running") return cluster;

      const { config } = cluster;
      if (action.type === "scenario") {
        if (action.scenario === "recovery" && !canRehearseRecovery(config.workers)) return cluster;
        return { ...cluster, config: { ...config, scenario: action.scenario } };
      }
      const workers = config.workers.includes(action.worker)
        ? config.workers.filter((worker) => worker !== action.worker)
        : [...config.workers, action.worker];
      const scenario = canRehearseRecovery(workers) ? config.scenario : "standard";
      return workers.length ? { ...cluster, config: { ...config, workers, scenario } } : cluster;
    }),
  };
}

export function tileNumber(index: number) {
  return String(index + 1).padStart(2, "0");
}

type Rehearsal = {
  cluster: Cluster;
  clusters: Cluster[];
  manage: (action: Exclude<WorkspaceAction, { type: "run" }>) => void;
  session: Session;
  simulation: Simulation;
  done: number;
  running: boolean;
  act: (type: Action["type"]) => void;
};

const RehearsalContext = createContext<Rehearsal | null>(null);

export function RehearsalProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initial);
  const cluster = state.clusters.find(({ id }) => id === state.activeId)!;
  const { session } = cluster;
  const running = session.run?.status === "running";
  const simulation = session.run ?? { ...ready, online: cluster.config.workers };

  function act(type: Action["type"]) {
    dispatch({ type: "run", action: { type, now: performance.now() } });
  }

  useEffect(() => {
    if (!running || session.paused) return;
    let timer = 0;
    function sync() {
      window.clearInterval(timer);
      if (!document.hidden) {
        timer = window.setInterval(() => act("step"), 650);
      }
    }
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [state.activeId, running, session.paused]);

  return (
    <RehearsalContext.Provider value={{
      cluster,
      clusters: state.clusters,
      manage: dispatch,
      session, simulation, running,
      done: simulation.tiles.filter(({ state }) => state === "done").length,
      act,
    }}>
      {children}
    </RehearsalContext.Provider>
  );
}

export function useRehearsal() {
  const value = useContext(RehearsalContext);
  if (!value) throw new Error("The rehearsal requires its workspace provider.");
  return value;
}
