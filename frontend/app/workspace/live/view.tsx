"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { liveApi, LiveError, type LiveCluster, type LiveSnapshot, type LiveWorker } from "../../live-client";
import { TopologyViewport } from "../topology-viewport";
import type { TopologyEvent, TopologyHandoff, TopologyNode } from "../topology-model";
import { WorkspaceIcon } from "../icons";
import { LiveRenderActivity, LiveRenderPerformance, LiveWorkloads, RenderRecovery } from "./render-panel";
import { BenchmarkComparisons } from "./benchmarks";
import { JobTraffic } from "./job-traffic";
import { ActionItem, ActionMenu, WorkspaceDialog } from "../controls";
import { DevicePanel, WorkerDetails } from "./device-panel";
import { rayScenes } from "../../../../shared/ray-scene.mjs";
import { scenes } from "../../../../shared/mandelbrot.mjs";

type ClusterList = { clusters: LiveCluster[]; archivedClusters: LiveCluster[]; phoneReachable: boolean };
type Invitation = { link: string; localLink?: string | null; expires: number; qr: string };

export function LiveWorkspace() {
  const [access, setAccess] = useState<"loading" | "locked" | "ready" | "offline">("loading");
  const [clusters, setClusters] = useState<LiveCluster[]>([]);
  const [archivedClusters, setArchivedClusters] = useState<LiveCluster[]>([]);
  const [current, setCurrent] = useState("");
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [selected, setSelected] = useState("host");
  const [phoneReachable, setPhoneReachable] = useState(false);
  const [stream, setStream] = useState<"connecting" | "connected" | "interrupted">("connecting");
  const [invite, setInvite] = useState<Invitation | null>(null);
  const inviteTrigger = useRef<HTMLButtonElement>(null);
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [creating, setCreating] = useState(false);
  const [archiving, setArchiving] = useState<LiveCluster | null>(null);
  const [revoke, setRevoke] = useState<LiveWorker | null>(null);
  const [allNodes, setAllNodes] = useState(false);
  const [copied, setCopied] = useState(false);
  const path = usePathname();
  const view = path.slice("/workspace/live".length);
  const [renderId, setRenderId] = useState("");

  async function load(preferred?: string) {
    try {
      const list = await liveApi<ClusterList>("/clusters");
      setAccess("ready");
      setClusters(list.clusters);
      setArchivedClusters(list.archivedClusters);
      setPhoneReachable(list.phoneReachable);
      const remembered = sessionStorage.getItem("swarmcloud-live-cluster");
      setCurrent((id) => {
        const target = preferred || id || remembered;
        return [...list.clusters, ...list.archivedClusters].some((cluster) => cluster.id === target)
          ? target! : list.clusters[0]?.id ?? "";
      });
    } catch (issue) {
      setAccess(issue instanceof LiveError && issue.status === 401 ? "locked" : "offline");
    }
  }

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!current || access !== "ready") return;
    sessionStorage.setItem("swarmcloud-live-cluster", current);
    setStream("connecting");
    let archiveObserved = false;
    const source = new EventSource("/api/live/clusters/" + current + "/events");
    source.onmessage = ({ data }) => {
      const next = JSON.parse(data) as LiveSnapshot;
      setSnapshot(next);
      setStream("connected");
      if (next.cluster.archivedAt != null && !archiveObserved) {
        archiveObserved = true;
        setInvite(null);
        void load(current);
      }
    };
    source.onerror = () => setStream("interrupted");
    return () => source.close();
  }, [current, access]);

  async function perform(work: () => Promise<void>) {
    setError("");
    setPending(true);
    try { await work(); }
    catch (issue) { setError((issue as Error).message); }
    finally { setPending(false); }
  }
  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void perform(async () => {
      await liveApi("/owner", { key });
      setKey("");
      await load();
    });
  }
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void perform(async () => {
      const cluster = await liveApi<{ id: string }>("/clusters", { name });
      setName("");
      setCreating(false);
      setSelected("host");
      setRenderId("");
      setInvite(null);
      await load(cluster.id);
    });
  }

  const live = snapshot?.cluster.id === current ? snapshot : null;
  const archived = live?.cluster.archivedAt != null || archivedClusters.some(({ id }) => id === current);
  const member = live?.workers.find(({ id }) => id === selected);
  const ready = live?.workers.filter(({ slots }) => slots > 0) ?? [];
  const free = ready.reduce((count, worker) => count + worker.slots - worker.busy, 0);
  const endpoint = "/clusters/" + current;
  const render = live?.renders.find(({ id }) => id === renderId) ?? live?.renders[0];
  const latestDispatches = new Map<string, { kind: string; tile?: number; retry?: boolean }>();
  for (const event of live?.events ?? []) {
    if (event.worker && ["dispatch", "return", "disconnect"].includes(event.kind)) latestDispatches.set(event.worker, event);
  }
  const latestJob = live?.renders[0];
  const recovery = latestJob?.recovery;
  let handoff: TopologyHandoff | undefined;
  if (recovery && latestJob) {
    const events = live?.events.filter((event) => event.job === latestJob.id && event.tile === recovery.tile) ?? [];
    const replacement = events.findLast((event) => event.kind === "dispatch" && event.retry);
    const loss = events.findLast((event) => event.kind === "retry" && event.worker && (!replacement || event.id < replacement.id));
    function uniqueWorker(name: string | null) {
      const matches = live?.workers.filter((worker) => worker.name === name) ?? [];
      return matches.length === 1 ? matches[0].id : undefined;
    }
    handoff = { ...recovery, unit: latestJob.kind === "queue-risk" ? "Batch" : "Tile",
      fromId: recovery.fromId ?? loss?.worker ?? uniqueWorker(recovery.from),
      toId: recovery.to ? recovery.toId ?? replacement?.worker ?? uniqueWorker(recovery.to) : undefined };
  }
  const nodes: TopologyNode[] = (live?.workers ?? []).filter((worker) => allNodes || worker.slots || worker.status === "connecting" || worker.id === selected || worker.id === handoff?.fromId || worker.id === handoff?.toId).map((worker) => ({
    id: worker.id, name: worker.name, preview: false,
    type: worker.capability?.kind === "mobile" ? "phone" : "browser",
    status: worker.slots ? (worker.busy || worker.assignments.length
      ? (latestDispatches.get(worker.id)?.retry ? "recovering" : "computing") : "idle")
      : worker.status === "disconnected" ? "disconnected" : "standby",
    tile: worker.assignments.length ? worker.assignments[0] - 1 : null,
  }));
  const traffic: TopologyEvent[] = (live?.events ?? []).flatMap((event): TopologyEvent[] => {
    if (event.kind === "dispatch" && event.worker && event.tile) {
      return [{ kind: "dispatch", worker: event.worker, tile: event.tile - 1, retry: Boolean(event.retry), sequence: event.id }];
    }
    if (event.kind === "return" && event.worker && event.tile) {
      return [{ kind: "return", worker: event.worker, tile: event.tile - 1, sequence: event.id }];
    }
    return [];
  });
  const result = live?.events.findLast(({ kind, distance }) => kind === "return" && distance !== undefined);
  const title = ({ "/devices": "Devices", "/workloads": "Workloads", "/performance": "Performance", "/activity": "Activity" } as Record<string, string>)[view] ?? "Network";
  const description = ({ Network: "Monitor your cluster topology and task traffic.", Devices: "Manage admitted browsers and their sharing access.",
    Workloads: "Configure a job and inspect its progressive result.", Performance: "Compare measured execution and worker contributions.",
    Activity: "Trace dispatch, verification, and recovery." } as Record<string, string>)[title];
  const jobPicker = live && live.renders.length > 0 && <label className="console-performance-run workspace-field">Run to inspect
    <select value={render?.id ?? ""} onChange={(event) => setRenderId(event.target.value)}>{live.renders.map((job) => <option key={job.id} value={job.id}>
      {job.kind === "ray-trace" ? rayScenes[job.parameters.scene as keyof typeof rayScenes]
        : job.kind === "queue-risk" ? "Queue risk" : scenes[job.parameters.scene as keyof typeof scenes]?.label ?? "Mandelbrot"}{" · "}{new Date(job.created).toLocaleTimeString()} {" · "}{job.status}
    </option>)}</select></label>;
  function createInvite() {
    void perform(async () => { setCopied(false); setInvite(await liveApi<Invitation>(endpoint + "/invite", {})); });
  }

  return <>
    <header className="workspace-heading">
      <div><h1 data-workspace-title tabIndex={-1}>{title}</h1><p>{description}</p></div>
      {access === "ready" && <div className="workspace-actions">
        {live && !archived && (view === "" || view === "/devices") && <button ref={inviteTrigger} className="workspace-button workspace-button--primary" type="button" disabled={pending} onClick={createInvite}><WorkspaceIcon name="plus" size={16} />Create invite</button>}
        <ActionMenu label="Workspace actions"><ActionItem className="console-menu-item" disabled={pending} onSelect={() => { setError(""); setCreating(true); }}><WorkspaceIcon name="plus" size={16} />New cluster</ActionItem>
        {live && !archived && <ActionItem className="console-menu-item" disabled={pending} onSelect={() => { setError(""); setArchiving(live.cluster); }}>
          <WorkspaceIcon name="archive" size={16} />Archive cluster
        </ActionItem>}
        <ActionItem className="console-menu-item" disabled={pending} onSelect={() => void perform(async () => {
        await liveApi("/owner/signout", {});
        setAccess("locked");
        setCurrent("");
        setSnapshot(null);
        setInvite(null);
        setRenderId("");
      })}><WorkspaceIcon name="logout" size={16} />Sign out</ActionItem></ActionMenu></div>}
    </header>
    {access === "loading" && <section className="workspace-surface live-card console-state" role="status"><span className="workspace-device-icon"><WorkspaceIcon name="network" /></span><h2>Checking the live gateway…</h2></section>}
    {access === "offline" && <section className="workspace-surface live-card console-state">
      <h2>Live gateway offline</h2><p>Start the SwarmCloud live gateway to manage real workers.</p>
      <button className="workspace-button" type="button" onClick={() => void load()}>Retry connection</button>
    </section>}
    {access === "locked" && <section className="workspace-surface live-card live-sign-in console-state">
      <span className="workspace-device-icon"><WorkspaceIcon name="shield" /></span>
      <h2>Operator sign-in</h2>
      <p>Use the key file printed by the live gateway at startup.</p>
      <form className="live-form" onSubmit={signIn}>
        <label className="workspace-field">Operator key<input type="password" value={key} onChange={(event) => setKey(event.target.value)} required autoComplete="current-password" /></label>
        <button type="submit" className="workspace-button workspace-button--primary" disabled={pending}>Sign in</button>
      </form>
    </section>}
    {access === "ready" && <>
      <section className="console-cluster-bar" aria-label="Cluster management">
        <label className="console-cluster-select"><WorkspaceIcon name="network" size={16} /><span>{archived ? "Cluster" : "Active cluster"}</span>
          <select value={current} onChange={(event) => { setCurrent(event.target.value); setSelected("host"); setRenderId(""); setAllNodes(false); setInvite(null); setError(""); }}>
            {!clusters.length && <option value="">Create a cluster to begin</option>}
            <optgroup label="Active">{clusters.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}</optgroup>
            {archivedClusters.length > 0 && <optgroup label="Archived">
              {archivedClusters.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
            </optgroup>}
          </select>
        </label>
        <div className="console-connection" role="status" data-state={current && !archived ? stream : "connecting"}><i />{archived ? "Archived" : !current ? "No active cluster" : stream === "connected" ? "Connected" : stream === "interrupted" ? "Reconnecting…" : "Connecting…"}</div>
      </section>
      {archived && <p className="workspace-inline-note">This cluster is read-only. Its workload history and downloads are still available.</p>}
      {!current && <section className="workspace-surface live-card console-state"><h2>Create your first cluster</h2><p>Invite browsers to share CPU or GPU capacity.</p><button className="workspace-button workspace-button--primary" onClick={() => setCreating(true)}>New cluster</button></section>}
      {current && !live && <p role="status" className="workspace-inline-note">{stream === "interrupted" ? "Waiting for the gateway to reconnect." : "Loading cluster state…"}</p>}
      {live && stream === "interrupted" && <p className="live-error" role="status">Connection interrupted. Displaying the last received cluster state.</p>}
      {creating && <WorkspaceDialog title="New cluster" description="Create a private cluster for browser workers." onClose={() => setCreating(false)}>
        <form className="console-dialog-form" onSubmit={create}>
          <label className="workspace-field">New cluster name
            <input autoFocus placeholder="e.g. Studio devices" value={name} onChange={(event) => setName(event.target.value)} required maxLength={48} />
          </label>
          {error && <p role="alert" className="live-error">{error}</p>}
          <button type="submit" className="workspace-button workspace-button--primary" disabled={pending}>Create cluster</button>
        </form>
      </WorkspaceDialog>}
      {live && view === "" && <dl className="workspace-stat-strip console-network-stats">
        <div><dt>Sharing browsers</dt><dd>{live ? ready.length : "—"}</dd></div>
        <div><dt>Available slots</dt><dd>{live ? free : "—"}</dd></div>
        <div><dt>Wasimoff broker</dt><dd className="workspace-stat-state">{live?.broker === "running" ? "Running" : live ? "Standby" : "—"}</dd></div>
      </dl>}
      {live && view === "/workloads" && <LiveWorkloads endpoint={endpoint} jobs={live.renders} selected={render} select={setRenderId} archived={archived}
        currentRender={live.currentRender}
        running={live.running} pending={pending} connected={stream === "connected"} free={free} perform={perform} referenceResult={result} />}
      {live && view === "/performance" && <div className="console-performance">
        {jobPicker}
        <LiveRenderPerformance job={render} endpoint={endpoint} />
        <BenchmarkComparisons />
      </div>}
      {live && view === "/activity" && <LiveRenderActivity endpoint={endpoint} events={live.events} job={render} picker={jobPicker} />}
      {live && view === "/devices" && <DevicePanel key={current} workers={live.workers} selected={member ?? live.workers[0]} onSelect={setSelected} onRevoke={setRevoke} />}
      {live && view === "" && <>
        <div className="network-deck live-network console-network" data-running={live.running || undefined}>
          <section aria-labelledby="live-map" className="network-map">
            <div className="deck-bar"><h2 id="live-map"><WorkspaceIcon name="network" size={17} />Cluster topology</h2>
              <button className="workspace-button workspace-button--quiet" type="button" aria-pressed={allNodes} onClick={() => setAllNodes(!allNodes)}>{allNodes ? "All devices" : "Connected only"}</button></div>
            <TopologyViewport key={current} workers={nodes} selected={member?.id ?? "host"} onSelect={setSelected} reveal={0}
              run={1} paused={stream !== "connected"} events={traffic} handoff={handoff} coordinator="Wasimoff broker" empty="Share compute on an invited browser to see it here." />
            {live.renders[0] && <JobTraffic job={live.renders[0]} events={live.events} streaming={stream === "connected"} />}
            <RenderRecovery job={live.renders[0]} />
            {!archived && <div className="live-map-foot">
              <Link className="workspace-button" href="/workspace/live/devices"><WorkspaceIcon name="devices" size={16} />Manage devices</Link>
              <button className="workspace-button workspace-button--primary" type="button" disabled={!free || pending || live.running || stream !== "connected"}
                onClick={() => void perform(async () => { await liveApi(endpoint + "/run", {}); })}>{live.referenceRunning ? "Running reference task…" : "Run reference task"}</button>
            </div>}
          </section>
          <aside className="network-inspector" aria-label="Live node details">
            <div className="deck-bar"><h2>Node details</h2></div>
            <WorkerDetails worker={member} />
          </aside>
        </div>

        <div className="console-recent">
          <section className="workspace-surface" aria-labelledby="live-activity-title">
            <div className="deck-bar"><h2 id="live-activity-title">Live activity</h2></div>
            {result && <div className="live-result">
              <strong>Verified distance {result.distance?.toFixed(8)}</strong>
              <small>{result.totalMs} ms end to end{result.workerMs == null ? "" : " · " + result.workerMs.toFixed(1) + " ms worker execution"}</small>
            </div>}
            {live.events.length ? <ol className="live-event-list">
              {live.events.slice(-12).reverse().map(({ id, at, text }) => <li key={id}>
                <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleTimeString()}</time><span>{text}</span>
              </li>)}
            </ol> : <p className="workspace-inline-note">Worker registration and reference tasks will appear here.</p>}
          </section>
        </div>
      </>}
    </>}
    {invite && <WorkspaceDialog title="Device invitation" description={"Single use · Expires at " + new Date(invite.expires).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
      onClose={() => setInvite(null)} returnFocusTo={inviteTrigger.current}>
      <div className="console-invite">
        <img src={invite.qr} width={148} height={148} alt="Single-use cluster invitation QR code" />
        <p>{phoneReachable ? "Scan this code from the browser you want to add, or share the invitation link." : "This address is loopback-only. Use an HTTPS LAN origin or guest proxy for another device."}</p>
      </div>
      <div className="live-actions">
        <button type="button" className="workspace-button workspace-button--primary" onClick={() => void perform(async () => { await navigator.clipboard.writeText(invite.link); setCopied(true); })}>{copied ? "Copied" : "Copy link"}</button>
        <a className="workspace-button" href={invite.link} target="_blank" rel="noreferrer">{invite.localLink ? "Open phone link" : "Open invite"}</a>
        {invite.localLink && <a className="workspace-button" href={invite.localLink} target="_blank" rel="noreferrer">Open on this laptop</a>}
        <button type="button" className="workspace-button workspace-button--quiet" onClick={() => setInvite(null)}>Hide invite</button>
        <button type="button" className="workspace-button workspace-button--quiet" disabled={pending} onClick={() => void perform(async () => {
          await liveApi(endpoint + "/clear-invites", {}); setInvite(null);
        })}>Revoke unused invites</button>
      </div>
      {error && <p className="live-error" role="alert">{error}</p>}
    </WorkspaceDialog>}
    {revoke && <WorkspaceDialog title="Revoke device access?" description={revoke.name + " will need a new invitation to join again."} onClose={() => setRevoke(null)}>
      <div className="live-actions"><button autoFocus className="workspace-button" onClick={() => setRevoke(null)}>Cancel</button>
        <button className="workspace-button console-danger" disabled={pending} onClick={() => void perform(async () => { await liveApi(endpoint + "/revoke", { worker: revoke.id }); setRevoke(null); })}>Revoke access</button></div>
      {error && <p className="live-error" role="alert">{error}</p>}
    </WorkspaceDialog>}
    {archiving && <WorkspaceDialog title="Archive cluster?"
      description={`Archive ${archiving.name} to free an active cluster slot. Its workload history stays available. Device access and unused invitations will be revoked.`}
      onClose={() => setArchiving(null)}>
      <div className="live-actions">
        <button autoFocus className="workspace-button" disabled={pending} onClick={() => setArchiving(null)}>Cancel</button>
        <button className="workspace-button console-danger" disabled={pending} onClick={() => void perform(async () => {
          await liveApi("/clusters/" + archiving.id + "/archive", {});
          setArchiving(null);
          setInvite(null);
          setSelected("host");
          await load(archiving.id);
        })}>Archive cluster</button>
      </div>
      {error && <p className="live-error" role="alert">{error}</p>}
    </WorkspaceDialog>}
    {error && !creating && !invite && !revoke && !archiving && <p className="live-error" role="alert">{error}</p>}
  </>;
}
