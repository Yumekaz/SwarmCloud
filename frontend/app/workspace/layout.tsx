import type { Metadata } from "next";
import { NetworkLink } from "../arrival";
import { ThemeToggle } from "../theme";
import { WorkspaceNavigation } from "./navigation";
import "./workspace.css";

export const metadata: Metadata = {
  title: { default: "Network · SwarmCloud", template: "%s · SwarmCloud" },
  description: "SwarmCloud’s computing workspace.",
};

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="workspace">
      <a className="skip-link" href="#workspace-main">Skip to workspace</a>
      <header className="workspace-top">
        <NetworkLink className="wordmark" href="/" aria-label="SwarmCloud home">
          <img src="/swarm-mark.svg" alt="" width={40} height={40} />
          <span>SwarmCloud</span>
        </NetworkLink>
        <div className="workspace-top__actions">
          <ThemeToggle />
          <NetworkLink className="workspace-exit" href="/">Back to site</NetworkLink>
        </div>
      </header>
      <aside className="workspace-sidebar">
        <p className="workspace-sidebar__label">Workspace</p>
        <WorkspaceNavigation />
      </aside>
      <main className="workspace-main" id="workspace-main" tabIndex={-1}>{children}</main>
    </div>
  );
}
