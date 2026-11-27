"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { browserCapabilities, browserCapacity, liveApi, LiveError, type Capability, type DeviceStatus } from "../live-client";
import { ThemeToggle } from "../theme";
import { slotPolicy } from "../../../shared/capacity.mjs";

type ProviderModule = {
  startProvider(slots: number, signal: AbortSignal, onClose: () => void, gpuSlots?: number): Promise<void>;
};

let runtime: Promise<ProviderModule> | undefined;
function providerModule() {
  const url = "/live-runtime/provider.js";
  runtime ??= import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url).catch((error) => {
    runtime = undefined;
    throw error;
  });
  return runtime;
}

export function JoinWorker() {
  const [invite, setInvite] = useState("");
  const [name, setName] = useState("");
  const [device, setDevice] = useState<DeviceStatus | null>(null);
  const [capability, setCapability] = useState<Capability | null>(null);
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState(false);
  const [active, setActive] = useState(false);
  const [error, setError] = useState("");
  const [secure, setSecure] = useState(true);
  const [cpu, setCpu] = useState<{ browser: ReturnType<typeof browserCapacity>; maximum: number; recommended: number } | null>(null);
  const [slots, setSlots] = useState(1);
  const [gpuConsent, setGPUConsent] = useState(false);
  const [canTryGPU, setCanTryGPU] = useState(false);
  const worker = useRef<AbortController | null>(null);
  const retry = useRef(0);

  async function refresh() {
    const before = worker.current;
    try {
      const status = await liveApi<DeviceStatus>("/device");
      if (before && worker.current === before && (status.status === "admitted" || status.health?.blockedUntil > Date.now())) {
        before.abort();
        worker.current = null;
        setActive(false);
        setConsent(false);
        setGPUConsent(false);
        setError(status.status === "admitted" ? "The gateway restarted. Confirm consent to share again."
          : "Sharing is temporarily paused after repeated invalid results.");
      }
      setDevice(status);
    }
    catch (issue) {
      if (issue instanceof LiveError && issue.status === 401) {
        worker.current?.abort();
        worker.current = null;
        setActive(false);
        setConsent(false);
        setGPUConsent(false);
        setDevice(null);
      } else setError(issue instanceof Error ? issue.message : "Unable to reach the gateway.");
    }
  }

  useEffect(() => {
    const code = new URLSearchParams(location.hash.slice(1)).get("invite") ?? "";
    setInvite(code);
    setSecure(isSecureContext);
    setCanTryGPU("gpu" in navigator);
    const browser = browserCapacity();
    const policy = slotPolicy(browser);
    setCpu({ browser, ...policy });
    setSlots(policy.recommended);
    void refresh();
    const timer = window.setInterval(refresh, 1800);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(retry.current);
      worker.current?.abort();
    };
  }, []);

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await liveApi("/join", { invite, name });
      history.replaceState(null, "", location.pathname);
      setInvite("");
      setConsent(false);
      setGPUConsent(false);
      await refresh();
    } catch (issue) { setError((issue as Error).message); }
    finally { setPending(false); }
  }

  function connect(controller: AbortController, granted: number, grantedGPU: number) {
    let delay = 800;
    async function attempt() {
      if (controller.signal.aborted) return;
      let scheduled = false;
      const again = () => {
        if (controller.signal.aborted || scheduled) return;
        scheduled = true;
        retry.current = window.setTimeout(attempt, delay);
        delay = Math.min(delay * 2, 8000);
      };
      try {
        const provider = await providerModule();
        await provider.startProvider(granted, controller.signal, again, grantedGPU);
        if (!controller.signal.aborted) {
          delay = 800;
          setError("");
          void refresh();
        }
      } catch {
        if (!controller.signal.aborted) {
          setError("Worker connection interrupted. Retrying while sharing is enabled.");
          again();
        }
      }
    }
    void attempt();
  }

  async function share(action: "start" | "pause" | "stop") {
    setError("");
    setPending(true);
    window.clearTimeout(retry.current);
    if (action !== "start") {
      worker.current?.abort();
      worker.current = null;
      setActive(false);
      if (action === "stop") { setConsent(false); setGPUConsent(false); }
    }
    try {
      if (action === "start") {
        const caps = await browserCapabilities();
        const { slots: granted, gpuSlots } = await liveApi<{ slots: number; gpuSlots: number }>("/sharing", {
          action, consent, slots, capabilities: caps, gpuConsent, gpuSlots: gpuConsent ? 1 : 0,
        });
        const controller = new AbortController();
        worker.current = controller;
        setCapability(caps);
        setActive(true);
        connect(controller, granted, gpuSlots);
      } else await liveApi("/sharing", { action });
      await refresh();
    } catch (issue) { setError((issue as Error).message); }
    finally { setPending(false); }
  }

  return (
    <div className="workspace live-join">
      <header className="live-join__bar">
        <Link href="/" className="wordmark"><img src="/swarm-mark.svg" alt="" width={29} height={29} />SwarmCloud</Link>
        <ThemeToggle />
      </header>
      <main className="live-join__body">
        <div className="live-join__copy">
          <h1>{invite ? "Join a cluster" : device ? "Share compute" : "Join SwarmCloud"}</h1>
          <p>{invite ? "Give this browser a name so the cluster operator can recognize it."
            : device ? device.cluster : "Ask the cluster operator for a fresh invitation."}</p>
        </div>
        <section className="workspace-surface live-join__panel" aria-label="Device onboarding">
          {!secure && <p role="alert">Open this page over trusted HTTPS to share compute from another device.</p>}
          {invite ? <form onSubmit={join} className="live-form">
            <label className="workspace-field">Device name<input required maxLength={48} value={name} onChange={(event) => setName(event.target.value)} placeholder="My browser" /></label>
            <button type="submit" className="workspace-button workspace-button--primary" disabled={pending || !secure}>Join cluster</button>
          </form> : device ? <>
            <div className="live-device-heading"><div><h2>{device.name}</h2><p>{device.status === "admitted" ? "Ready to share" : device.status}</p></div>
              <span className="live-tag">Live cluster</span></div>
            <div className="live-slot-picker">
              <label className="workspace-field">CPU slots<select value={slots} disabled={!cpu || active || pending}
                onChange={(event) => { setSlots(Number(event.target.value)); setConsent(false); }} aria-describedby="cpu-sharing-note">
                {Array.from({ length: cpu?.maximum ?? 1 }, (_, index) => index + 1).map((count) =>
                  <option key={count} value={count}>{count}{count === cpu?.recommended ? " (recommended)" : ""}</option>)}
              </select></label>
              <p id="cpu-sharing-note">Each slot runs one task. {active ? "Pause sharing to change your limit." : cpu?.browser.kind === "mobile"
                ? "One slot uses less CPU and battery. You can pause or stop anytime." : "You can pause or stop anytime."}</p>
            </div>
            <label className="live-consent">
              <input type="checkbox" checked={consent} disabled={active || pending} onChange={(event) => setConsent(event.target.checked)} />
              <span>I agree to run trusted SwarmCloud WebAssembly workloads in up to {slots} browser {slots === 1 ? "worker" : "workers"} while this page is open.</span>
            </label>
            {canTryGPU && <label className="live-consent">
              <input type="checkbox" checked={gpuConsent} disabled={active || pending} onChange={(event) => setGPUConsent(event.target.checked)} />
              <span>Allow one WebGPU task at a time within this sharing limit. Run a short CPU/GPU check when sharing starts.</span>
            </label>}
            <div className="live-actions">
              <button className="workspace-button workspace-button--primary" type="button" disabled={!cpu || !consent || active || pending || !secure} onClick={() => void share("start")}>{device.status === "paused" ? "Resume sharing" : "Start sharing"}</button>
              <button className="workspace-button" type="button" disabled={!active || pending} onClick={() => void share("pause")}>Pause sharing</button>
              <button className="workspace-button" type="button" disabled={pending || (!active && (device.status === "admitted" || device.status === "stopped"))} onClick={() => void share("stop")}>Stop sharing</button>
            </div>
            <dl className="live-device-readings">
              <div><dt>Slots in use</dt><dd>{device.busy} / {device.slots}</dd></div>
              <div><dt>Gateway RTT</dt><dd>{device.rttMs === null ? "—" : device.rttMs + " ms"}</dd></div>
              <div><dt>Browser threads</dt><dd>{cpu?.browser.threads ?? "—"}</dd></div>
              <div><dt>WebGPU adapter</dt><dd>{capability?.webgpu ?? "—"}</dd></div>
              <div><dt>GPU sharing</dt><dd>{device.gpuStatus === "ready" ? "1 slot ready" : device.gpuStatus === "checking" ? "Benchmarking" : device.gpuStatus === "unavailable" ? "CPU fallback" : "Off"}</dd></div>
            </dl>
            {device.gpu && <p className="live-inline-note">{[device.gpu.adapter.vendor, device.gpu.adapter.architecture].filter(Boolean).join(" · ") || "WebGPU adapter"} · Long test {Math.round(device.gpu.samples[1].gpuMs)} ms GPU, {Math.round(device.gpu.samples[1].cpuMs)} ms CPU</p>}
          </> : <p>Scan a cluster QR code or open its invitation link to admit this browser.</p>}
          {error && <p className="live-error" role="alert">{error}</p>}
        </section>
      </main>
    </div>
  );
}
