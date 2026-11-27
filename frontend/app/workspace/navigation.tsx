"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { WorkspaceIcon } from "./icons";

const sections = [
  { href: "/workspace", title: "Network", icon: "network" },
  { href: "/workspace/workloads", title: "Workloads", icon: "layers" },
  { href: "/workspace/activity", title: "Activity", icon: "activity" },
] as const;

export function WorkspaceNavigation() {
  const current = usePathname();
  return (
    <nav className="workspace-nav" aria-label="Workspace">
      {sections.map(({ href, title, icon }) => (
        <Link key={href} href={href} aria-current={current === href ? "page" : undefined}>
          <WorkspaceIcon name={icon} size={17} />
          {title}
        </Link>
      ))}
    </nav>
  );
}
