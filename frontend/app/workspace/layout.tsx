import type { Metadata } from "next";
import { NetworkLink } from "../arrival";
import { ThemeToggle } from "../theme";
import { WorkspaceIcon } from "./icons";
import { WorkspaceNavigation } from "./navigation";
import { RehearsalProvider } from "./rehearsal";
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
        <div className="workspace-bar">
          <NetworkLink className="wordmark" href="/" aria-label="SwarmCloud home">
            <img src="/swarm-mark.svg" alt="" width={40} height={40} />
            <span>SwarmCloud</span>
          </NetworkLink>
          <WorkspaceNavigation />
          <div className="workspace-top__actions">
            <ThemeToggle />
            <NetworkLink className="workspace-exit" href="/" aria-label="Back to site">
              <WorkspaceIcon name="globe" size={16} /><span>Back to site</span>
            </NetworkLink>
          </div>
        </div>
      </header>
      <RehearsalProvider>
        <main className="workspace-main" id="workspace-main" tabIndex={-1}>{children}</main>
      </RehearsalProvider>
    </div>
  );
}
