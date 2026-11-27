import type { Metadata } from "next";
import { NetworkLink } from "../arrival";
import { ThemeToggle } from "../theme";
import { WorkspaceIcon } from "./icons";
import { ClusterControl, ConnectionStatus } from "./cluster-control";
import { WorkspaceBreadcrumb, WorkspaceNavigation, WorkspaceScroll } from "./navigation";
import { ControlScope } from "./controls";
import { RehearsalProvider } from "./rehearsal";
import "./workspace.css";
import "./live.css";
import "./console.css";

export const metadata: Metadata = {
  title: { default: "Network · SwarmCloud", template: "%s · SwarmCloud" },
  description: "SwarmCloud’s computing workspace.",
};

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="workspace console-shell">
      <a className="skip-link" href="#workspace-main">Skip to workspace</a>
      <RehearsalProvider><ControlScope>
        <header className="workspace-top">
          <div className="workspace-bar">
            <NetworkLink className="wordmark" href="/" aria-label="SwarmCloud home">
              <img src="/swarm-mark.svg" alt="" width={32} height={32} />
              <span>SwarmCloud</span>
            </NetworkLink>
            <WorkspaceBreadcrumb />
            <div className="workspace-top__actions">
              <ConnectionStatus />
              <ThemeToggle />
              <NetworkLink className="workspace-exit" href="/" aria-label="Back to site">
                <WorkspaceIcon name="globe" size={16} /><span>Back to site</span>
              </NetworkLink>
            </div>
          </div>
        </header>
        <div className="workspace-frame">
          <aside className="workspace-rail">
            <ClusterControl />
            <WorkspaceNavigation />
          </aside>
          <WorkspaceScroll>{children}</WorkspaceScroll>
        </div>
      </ControlScope></RehearsalProvider>
    </div>
  );
}
