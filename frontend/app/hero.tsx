"use client";

import { useEffect, useRef, useState } from "react";
import { CloudStage } from "./cloud-stage";
import { ThemeToggle } from "./theme";
import { NetworkLink } from "./arrival";

type Panel = "Benchmarks" | "Docs" | "Menu";

const navigation = [
  { label: "Product", to: "#product" },
  { label: "Technology", to: "#tile-journey" },
  { label: "Benchmarks", panel: "Benchmarks" },
  { label: "Docs", panel: "Docs" },
] as const;
const information: Record<Exclude<Panel, "Menu">, { title: string; description: string }> = {
  Benchmarks: {
    title: "Engine acceptance trial",
    description: "Two browser providers on one laptop solved six independent travelling-salesman tasks. A separate solver verified every result. Multi-device performance measurements are pending.",
  },
  Docs: {
    title: "Execution engine docs",
    description: "Wasimoff’s documentation covers the broker, browser providers, WebAssembly workloads, and task submission interfaces.",
  },
};

const iconPaths = {
  arrow: "M3 12h17m-7-7 7 7-7 7",
  laptop: "M4 19V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12M2 19h20",
  layers: "m12 2 10 5-10 5L2 7l10-5Zm-10 10 10 5 10-5M2 17l10 5 10-5",
  menu: "M4 8h16M4 16h16",
  close: "m6 6 12 12M18 6 6 18",
};

function Icon({ name }: { name: keyof typeof iconPaths }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={iconPaths[name]} />
    </svg>
  );
}

export function Hero() {
  const [panel, setPanel] = useState<Panel | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  const detail = panel && panel !== "Menu" ? information[panel] : null;

  useEffect(() => {
    if (!panel) return;
    if (!dialog.current?.open) dialog.current?.showModal();
    close.current?.focus();
  }, [panel]);

  function openPanel(next: Panel, source: HTMLButtonElement) {
    trigger.current = source;
    setPanel(next);
  }

  function restoreFocus() {
    setPanel(null);
    trigger.current?.focus();
    trigger.current = null;
  }

  function followAnchor() {
    trigger.current = null;
    dialog.current?.close();
  }

  const action = (className: string) => (
    <NetworkLink className={className} href="/workspace/live">
      Enter the swarm <Icon name="arrow" />
    </NetworkLink>
  );

  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <div className="hero" id="top">
        <header className="masthead">
          <a className="wordmark intro" href="#top" aria-label="SwarmCloud home">
            <img src="/swarm-mark.svg" alt="" width="40" height="40" />
            <span>SwarmCloud</span>
          </a>
          <nav className="masthead__nav intro" aria-label="Main navigation">
            {navigation.map((item) => "to" in item
              ? <a key={item.label} href={item.to}>{item.label}</a>
              : <button key={item.label} type="button" aria-haspopup="dialog"
                onClick={(event) => openPanel(item.panel, event.currentTarget)}>{item.label}</button>
            )}
          </nav>
          <div className="masthead__actions intro">
            <ThemeToggle />
            {action("pill pill--outline")}
            <button className="menu-toggle" type="button" aria-label="Open menu" aria-haspopup="dialog"
              onClick={(event) => openPanel("Menu", event.currentTarget)}>
              <Icon name="menu" />
            </button>
          </div>
        </header>

        <div className="hero__main" id="main-content" tabIndex={-1}>
          <div className="hero__copy">
            <p className="eyebrow intro">Distributed computing platform</p>
            <h1 className="headline intro">
              <span>Compute</span>{" "}
              <span>without</span>{" "}
              <span>boundaries<span className="headline__period">.</span></span>
            </h1>
            <p className="lede intro">Turn idle devices into collective computing power.</p>
            <div className="hero__action intro">{action("pill pill--primary")}</div>
          </div>
        </div>

        <dl className="metrics intro" aria-label="Network telemetry preview">
          <div className="metric">
            <div className="metric__icon"><Icon name="laptop" /></div>
            <div>
              <dt>Connected devices</dt>
              <dd aria-label="Unavailable"><span aria-hidden="true">—</span></dd>
            </div>
          </div>
          <div className="metric">
            <div className="metric__icon"><Icon name="layers" /></div>
            <div>
              <dt>Active workloads</dt>
              <dd aria-label="Unavailable"><span aria-hidden="true">—</span></dd>
            </div>
          </div>
          <div className="metric">
            <div className="metric__icon"><span className="status-dot" /></div>
            <div>
              <dt>Network status</dt>
              <dd className="metric__status">Preview</dd>
            </div>
          </div>
        </dl>

        <div className="hero__scroll intro">
          <a href="#product" aria-label="Scroll to the product story">Scroll</a>
        </div>
        <CloudStage />
      </div>

      <dialog className="information" ref={dialog} onClose={restoreFocus} aria-labelledby="panel-title">
        <button className="information__close" ref={close} type="button" aria-label="Close dialog"
          onClick={() => dialog.current?.close()}><Icon name="close" /></button>
        {panel === "Menu" ? (
          <>
            <h2 id="panel-title">Explore SwarmCloud</h2>
            <nav aria-label="Mobile navigation" className="information__nav">
              {navigation.map((item) => "to" in item
                ? <a key={item.label} href={item.to} onClick={followAnchor}>{item.label}<Icon name="arrow" /></a>
                : <button key={item.label} type="button" onClick={() => setPanel(item.panel)}>{item.label}<Icon name="arrow" /></button>
              )}
              <NetworkLink href="/workspace/live" onClick={followAnchor}>Enter the swarm<Icon name="arrow" /></NetworkLink>
            </nav>
          </>
        ) : detail && (
          <>
            <h2 id="panel-title">{detail.title}</h2>
            <p>{detail.description}</p>
            {panel === "Docs" && (
              <a className="pill pill--outline" href="https://github.com/wasimoff/wasimoff#wasimoff">
                Wasimoff documentation <Icon name="arrow" />
              </a>
            )}
          </>
        )}
      </dialog>
    </>
  );
}
