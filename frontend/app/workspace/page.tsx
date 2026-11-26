import Link from "next/link";
import { NetworkField } from "./network-field";

export default function WorkspaceNetwork() {
  return (
    <>
      <header className="workspace-heading">
        <h1 data-workspace-title tabIndex={-1}>Network</h1>
      </header>
      <section className="workspace-surface" aria-labelledby="network-status">
        <div className="workspace-surface__head">
          <h2 id="network-status">Swarm topology</h2>
          <span className="workspace-offline"><i /> Offline</span>
        </div>
        <NetworkField />
        <div className="workspace-surface__foot">
          <div><h3>No swarm connected</h3><p>This workspace has no broker connection. You can try a workload in the public simulator.</p></div>
          <Link href="/#swarm-lab" className="pill pill--outline">Open simulator</Link>
        </div>
      </section>
    </>
  );
}
