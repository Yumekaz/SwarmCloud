"use client";

import { useEffect, useRef, useState } from "react";
import { buildingMaterials, materialName, terrainMaterials } from "./materials";
import type { launchCraft } from "./engine";
import type { FrameInput, FrameOutput } from "./wire";

function post(message: FrameOutput) {
  window.parent.postMessage(message, location.origin);
}

export function CraftFrame() {
  const mount = useRef<HTMLDivElement>(null);
  const game = useRef<ReturnType<typeof launchCraft> | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState(0);
  const [target, setTarget] = useState(0);
  const [saved, setSaved] = useState<boolean | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (window.parent === window) return;
    let starting = false;
    let closed = false;
    let visible = true;
    function receive(event: MessageEvent<FrameInput>) {
      if (event.origin !== location.origin || event.source !== window.parent || !event.data) return;
      const message = event.data;
      if (message.type === "configure" && !starting) {
        starting = true;
        void import("./engine").then(({ launchCraft }) => {
          if (closed || !mount.current) return;
          game.current = launchCraft(mount.current, message, (item) => {
            if (item.type === "first-scene") setReady(true);
            if (item.type === "problem") setError(item.text);
            post(item);
          }, { locked: setPlaying, select: setSelected, target: setTarget, saved: setSaved });
          game.current.display(visible);
        }).catch((issue) => {
          console.error(issue);
          const text = "SwarmCraft could not start the WebGL renderer. Check graphics acceleration and relaunch.";
          setError(text);
          post({ type: "problem", text });
        });
      } else if (message.type === "column") game.current?.column(message);
      else if (message.type === "options") game.current?.options(message);
      else if (message.type === "display") { visible = message.visible; game.current?.display(visible); }
      else if (message.type === "reset-position") game.current?.reset();
    }
    window.addEventListener("message", receive);
    post({ type: "frame-ready" });
    return () => { closed = true; window.removeEventListener("message", receive); };
  }, []);

  return <main className="craft-frame" aria-label="SwarmCraft game">
    <div className="craft-frame__canvas" ref={mount} />
    <div className="craft-frame__shade" aria-hidden="true" />
    {error && <div className="craft-frame__notice" role="alert">{error}</div>}
    {!ready && !error && <div className="craft-frame__notice" role="status">Assembling the terrain…</div>}
    {ready && !playing && !error && <button type="button" className="craft-frame__enter" onClick={() => game.current?.play()}>
      <span aria-hidden="true">↗</span> Explore world
      <small className="craft-desktop-hint">Click to capture the mouse · Esc to release</small>
      <small className="craft-touch-hint">Drag to look · Hold arrows to walk</small>
    </button>}
    {ready && !error && <>
      <span className="craft-crosshair" aria-hidden="true" />
      <div className="craft-hotbar" role="group" aria-label="Building materials">
        {buildingMaterials.map((id, i) => <button key={id} type="button" aria-label={materialName(id)}
          title={materialName(id)} aria-pressed={i === selected} onClick={() => game.current?.select(i)}>
          <small>{i + 1}</small><i style={{ background: terrainMaterials[id - 1][1] }} aria-hidden="true" />
        </button>)}
      </div>
      <p className="craft-frame__target">{target ? materialName(target) + " · " : ""}{materialName(buildingMaterials[selected])} selected</p>
      {saved !== null && <span className="craft-frame__saved">{saved ? "Edits saved here" : "Edits could not be saved"}</span>}
    </>}
    {ready && playing && <div className="craft-touch-actions">
      <div className="craft-dpad" aria-label="Movement">
        {([["forward", "↑"], ["left", "←"], ["backward", "↓"], ["right", "→"], ["jump", "↥"]] as const).map(([action, name]) =>
          <button key={action} type="button" aria-label={action} onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            game.current?.move(action, true);
          }} onLostPointerCapture={() => game.current?.move(action, false)}>{name}</button>)}
      </div>
      <div className="craft-touch-edit"><button type="button" onClick={() => game.current?.edit("mine")}>Break</button>
        <button type="button" onClick={() => game.current?.edit("place")}>Place</button></div>
    </div>}
  </main>;
}
