import type { Metadata } from "next";
import { WorkloadView } from "../workload-view";

export const metadata: Metadata = { title: "Workloads" };

export default function Workloads() {
  return <WorkloadView />;
}
