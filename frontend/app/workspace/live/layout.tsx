import type { Metadata } from "next";
import { LiveWorkspace } from "./view";

export const metadata: Metadata = { title: "Live clusters", robots: { index: false, follow: false } };

export default function LiveLayout({ children }: { children: React.ReactNode }) {
  return <><LiveWorkspace />{children}</>;
}
