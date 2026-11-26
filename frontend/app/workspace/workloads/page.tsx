import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Workloads" };

export default function Workloads() {
  return (
    <>
      <header className="workspace-heading"><h1 data-workspace-title tabIndex={-1}>Workloads</h1><p>View the work submitted to your swarm.</p></header>
      <section className="workspace-surface workspace-empty" aria-labelledby="workloads-empty">
        <h2 id="workloads-empty">No workloads submitted</h2>
        <p>Submitting work requires a broker connection.</p>
        <Link href="/workspace" className="pill pill--outline">View network</Link>
      </section>
    </>
  );
}
