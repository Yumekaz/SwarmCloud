import type { Metadata } from "next";
import { CraftFrame } from "./frame";
import "./world.css";

export const metadata: Metadata = { title: "SwarmCraft world", robots: { index: false, follow: false } };

export default function CraftWorld() {
  return <CraftFrame />;
}
