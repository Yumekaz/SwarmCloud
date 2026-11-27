import type { Metadata } from "next";
import { Playground } from "./playground";
import "./playground.css";

export const metadata: Metadata = { title: "Compute playground" };

export default function PlaygroundPage() {
  return <Playground />;
}
