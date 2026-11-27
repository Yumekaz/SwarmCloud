import type { Metadata } from "next";
import { JoinWorker } from "./worker";
import "../workspace/workspace.css";
import "../workspace/live.css";
import "../workspace/console.css";

export const metadata: Metadata = { title: "Share compute · SwarmCloud", robots: { index: false, follow: false } };

export default function JoinPage() {
  return <JoinWorker />;
}
