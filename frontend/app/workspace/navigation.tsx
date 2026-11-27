"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { WorkspaceIcon } from "./icons";

const sections = [
  { href: "/workspace", title: "Network", icon: "network" },
  { href: "/workspace/devices", title: "Devices", icon: "devices" },
  { href: "/workspace/workloads", title: "Workloads", icon: "layers" },
  { href: "/workspace/performance", title: "Performance", icon: "chart" },
  { href: "/workspace/activity", title: "Activity", icon: "activity" },
  { href: "/workspace/playground", title: "Playground", icon: "cube" },
] as const;

export function WorkspaceScroll({ children }: { children: ReactNode }) {
  const path = usePathname();
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => { main.current?.scrollTo(0, 0); }, [path]);
  return <main ref={main} className="workspace-main" id="workspace-main" tabIndex={-1}>
    <div className="workspace-content">{children}</div>
  </main>;
}

export function WorkspaceBreadcrumb() {
  const path = usePathname().replace("/workspace/live", "/workspace");
  const section = sections.find(({ href }) => href === path)?.title ?? "Network";
  return <div className="workspace-context-name">Workspace <WorkspaceIcon name="chevron" size={12} /> <strong>{section}</strong></div>;
}

export function WorkspaceNavigation() {
  const current = usePathname();
  const live = current === "/workspace/playground" || current === "/workspace/live" || current.startsWith("/workspace/live/");
  return (
    <>
      <nav className="workspace-mode-switch" aria-label="Workspace mode">
        <Link href="/workspace/live" aria-current={live ? "true" : undefined}>Live</Link>
        <Link href="/workspace" aria-current={!live ? "true" : undefined}>Rehearsal</Link>
      </nav>
      <nav className="workspace-nav" aria-label="Workspace">
        {sections.map(({ href, title, icon }) => {
          const target = live && href !== "/workspace/playground" ? href.replace("/workspace", "/workspace/live") : href;
          return <Link key={href} href={target} aria-current={current === target ? "page" : undefined}>
            <WorkspaceIcon name={icon} size={17} />
            <span>{title}</span>
          </Link>;
        })}
      </nav>
      <p className="workspace-rail-note"><WorkspaceIcon name={live ? "shield" : "layers"} size={15} />{live ? "Private cluster access" : "Simulated workloads"}</p>
    </>
  );
}
