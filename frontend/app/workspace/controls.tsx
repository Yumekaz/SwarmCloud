"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import * as Tooltip from "@radix-ui/react-tooltip";
import { useId, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { WorkspaceIcon } from "./icons";

export function ControlScope({ children }: { children: ReactNode }) {
  return <Tooltip.Provider delayDuration={350} skipDelayDuration={220}>{children}</Tooltip.Provider>;
}

export function IconAction({ label, icon, ...props }: Omit<ComponentProps<"button">, "children" | "aria-label"> & {
  label: string; icon: ComponentProps<typeof WorkspaceIcon>["name"];
}) {
  return <Tooltip.Root>
    <Tooltip.Trigger asChild><button type="button" className="workspace-icon-button" aria-label={label} {...props}>
      <WorkspaceIcon name={icon} size={17} />
    </button></Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Content className="console-tooltip" sideOffset={6}>{label}</Tooltip.Content></Tooltip.Portal>
  </Tooltip.Root>;
}

export function ActionMenu({ label, children }: { label: string; children: ReactNode }) {
  return <Menu.Root modal={false}>
    <Menu.Trigger className="workspace-icon-button console-menu-trigger" aria-label={label} title={label}><WorkspaceIcon name="more" size={18} /></Menu.Trigger>
    <Menu.Portal><Menu.Content className="console-menu" align="end" sideOffset={7} collisionPadding={12}>{children}</Menu.Content></Menu.Portal>
  </Menu.Root>;
}

export const ActionItem = Menu.Item;

export function WorkspaceDialog({ title, description, onClose, returnFocusTo, children }: {
  title: string; description?: string; onClose: () => void; returnFocusTo?: HTMLElement | null; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const descriptionId = useId();
  useLayoutEffect(() => {
    const element = dialog.current;
    const previous = returnFocusTo ?? document.activeElement;
    element?.showModal();
    return () => {
      if (element?.open) element.close();
      queueMicrotask(() => {
        if (!element?.open && previous instanceof HTMLElement && previous.isConnected) previous.focus();
      });
    };
  }, [returnFocusTo]);
  return <dialog ref={dialog} className="workspace-dialog console-dialog" aria-label={title} aria-describedby={description ? descriptionId : undefined} onClose={onClose}
    onKeyDown={(event) => {
      if (event.key !== "Tab" || event.altKey || event.metaKey || event.ctrlKey) return;
      const tabStops = [...event.currentTarget.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex]")]
        .filter((item) => item.tabIndex >= 0 && !item.matches(":disabled") && item.getClientRects().length > 0);
      const edge = event.shiftKey ? tabStops[0] : tabStops.at(-1);
      const next = event.shiftKey ? tabStops.at(-1) : tabStops[0];
      if (!next || edge !== document.activeElement) return;
      event.preventDefault();
      next.focus();
    }}
    onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
    <div className="deck-bar"><h2>{title}</h2><IconAction label="Close dialog" icon="close" onClick={() => dialog.current?.close()} /></div>
    <div className="workspace-dialog__body">{description && <p id={descriptionId}>{description}</p>}{children}</div>
  </dialog>;
}
