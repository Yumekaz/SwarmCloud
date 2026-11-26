"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const sections = [
  { href: "/workspace", title: "Network", icon: "M12 12 5 5m7 7 7-7m-7 7v8M4 3h2v3H3V3h1m14 0h3v3h-3V3m-8 16h4v3h-4v-3m.4-8.6h3.2v3.2h-3.2z" },
  { href: "/workspace/workloads", title: "Workloads", icon: "m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5" },
  { href: "/workspace/activity", title: "Activity", icon: "M3 12h4l3-6 4 12 3-6h4" },
];

export function WorkspaceNavigation() {
  const current = usePathname();
  return (
    <nav className="workspace-nav" aria-label="Workspace">
      {sections.map(({ href, title, icon }) => (
        <Link key={href} href={href} aria-current={current === href ? "page" : undefined}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={icon} />
          </svg>
          {title}
        </Link>
      ))}
    </nav>
  );
}
