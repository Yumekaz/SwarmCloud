import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Activity" };

export default function Activity() {
  return (
    <>
      <header className="workspace-heading"><h1 data-workspace-title tabIndex={-1}>Activity</h1><p>Track connections and workload events.</p></header>
      <section className="workspace-surface workspace-empty" aria-labelledby="activity-empty">
        <h2 id="activity-empty">No network events yet</h2>
        <p>Activity appears here when a swarm connects.</p>
        <Link href="/workspace" className="pill pill--outline">View network</Link>
      </section>
    </>
  );
}
