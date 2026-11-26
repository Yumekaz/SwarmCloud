"use client";

import { createContext, useContext, useEffect, useReducer, type ReactNode } from "react";
import {
  devices, disconnectDesktop, readySimulation, startSimulation, stepSimulation, type Simulation,
} from "../swarm-simulation";

export type RehearsalEvent = {
  kind: "started" | "returned" | "recovered" | "complete" | "control";
  message: string;
  elapsed: number;
};

type Session = {
  run: Simulation | null;
  started: number;
  paused: boolean;
  events: RehearsalEvent[];
};

type Action = {
  type: "start" | "step" | "disconnect" | "toggle-pause" | "reset";
  now: number;
};

const initial: Session = { run: null, started: 0, paused: false, events: [] };
const ready = readySimulation(true);

function reducer(session: Session, action: Action): Session {
  if (action.type === "reset") return initial;
  if (action.type === "start") return {
    run: startSimulation(true, false),
    started: action.now,
    paused: false,
    events: [{ kind: "started", message: "Nine tiles queued across three example workers.", elapsed: 0 }],
  };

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
  const next = action.type === "disconnect" ? disconnectDesktop(run) : stepSimulation(run);
  if (next === run) return session;
  const events = [...session.events];
  next.tiles.forEach((tile, index) => {
    if (tile.state !== "done" || run.tiles[index].state === "done") return;
    const worker = devices.find(({ id }) => id === tile.device)?.name;
    events.push({ kind: "returned", message: `${worker} returned tile ${tileNumber(index)}.`, elapsed });
  });
  if (next.notice !== run.notice) {
    events.push({ kind: next.status === "complete" ? "complete" : "recovered", message: next.notice, elapsed });
  }
  return { ...session, run: next, events };
}

export function tileNumber(index: number) {
  return String(index + 1).padStart(2, "0");
}

type Rehearsal = {
  session: Session;
  simulation: Simulation;
  done: number;
  running: boolean;
  act: (type: Action["type"]) => void;
};

const RehearsalContext = createContext<Rehearsal | null>(null);

export function RehearsalProvider({ children }: { children: ReactNode }) {
  const [session, dispatch] = useReducer(reducer, initial);
  const running = session.run?.status === "running";
  const simulation = session.run ?? ready;

  useEffect(() => {
    if (!running || session.paused) return;
    let timer = 0;
    function sync() {
      window.clearInterval(timer);
      if (!document.hidden) {
        timer = window.setInterval(() => dispatch({ type: "step", now: performance.now() }), 650);
      }
    }
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [running, session.paused]);

  return (
    <RehearsalContext.Provider value={{
      session, simulation, running,
      done: simulation.tiles.filter(({ state }) => state === "done").length,
      act: (type) => dispatch({ type, now: performance.now() }),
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
