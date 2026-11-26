"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CloudStage } from "./cloud-stage";

type Panel = "Product" | "Technology" | "Benchmarks" | "Docs" | "Enter the swarm" | "Menu";

const navigation = ["Product", "Technology", "Benchmarks", "Docs"] as const;
const information: Record<Exclude<Panel, "Menu">, { title: string; description: string }> = {
  Product: {
    title: "Collective computing",
    description: "SwarmCloud pools spare computing capacity from ordinary devices. Work is divided into independent tasks, sent to participating browser workers, and assembled when they return.",
  },
  Technology: {
    title: "Compute in the browser",
    description: "SwarmCloud’s selected engine, Wasimoff, sends WebAssembly tasks over WebSockets to browser workers. The local engine trial verified concurrent execution and task reassignment.",
  },
  Benchmarks: {
    title: "Engine acceptance trial",
    description: "Two browser providers on one laptop solved six independent travelling-salesman tasks. A separate solver verified every result. Multi-device performance measurements are pending.",
  },
  Docs: {
    title: "Execution engine docs",
    description: "Wasimoff’s documentation covers the broker, browser providers, WebAssembly workloads, and task submission interfaces.",
  },
  "Enter the swarm": {
    title: "The swarm is in preview",
    description: "The browser workspace is still in development. Explore how the network will bring idle devices together.",
  },
};

function Icon({ name, children }: { name: string; children?: ReactNode }) {
  const paths: Record<string, ReactNode> = {
    arrow: <path d="M3 12h17m-7-7 7 7-7 7" />,
    laptop: <path d="M4 19V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12M2 19h20" />,
    layers: <path d="m12 2 10 5-10 5L2 7l10-5Zm-10 10 10 5 10-5M2 17l10 5 10-5" />,
    menu: <path d="M4 8h16M4 16h16" />,
    close: <path d="m6 6 12 12M18 6 6 18" />,
  };

  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children ?? paths[name]}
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

  const action = (className: string) => (
    <button className={className} type="button" aria-haspopup="dialog"
      onClick={(event) => openPanel("Enter the swarm", event.currentTarget)}>
      Enter the swarm <Icon name="arrow" />
    </button>
  );

  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <div className="hero" id="top">
        <CloudStage />

        <header className="masthead">
          <a className="wordmark intro" href="#top" aria-label="SwarmCloud home">
            <img src="/swarm-mark.svg" alt="" width="40" height="40" />
            <span>SwarmCloud</span>
          </a>
          <nav className="masthead__nav intro" aria-label="Main navigation">
            {navigation.map((item) => (
              <button key={item} type="button" aria-haspopup="dialog"
                onClick={(event) => openPanel(item, event.currentTarget)}>{item}</button>
            ))}
          </nav>
          <div className="masthead__actions intro">
            {action("pill pill--outline")}
            <button className="menu-toggle" type="button" aria-label="Open menu" aria-haspopup="dialog"
              onClick={(event) => openPanel("Menu", event.currentTarget)}>
              <Icon name="menu" />
            </button>
          </div>
        </header>

        <main className="hero__main" id="main-content">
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
        </main>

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
          <a href="#network-preview" aria-label="Scroll to network preview details">Scroll</a>
        </div>
      </div>

      <footer className="preview-note" id="network-preview" tabIndex={-1}>
        <p><span className="status-dot" /> Network telemetry will appear when the broker is connected.</p>
      </footer>

      <dialog className="information" ref={dialog} onClose={restoreFocus} aria-labelledby="panel-title">
        <button className="information__close" ref={close} type="button" aria-label="Close dialog"
          onClick={() => dialog.current?.close()}><Icon name="close" /></button>
        {panel === "Menu" ? (
          <>
            <h2 id="panel-title">Explore SwarmCloud</h2>
            <nav aria-label="Mobile navigation" className="information__nav">
              {[...navigation, "Enter the swarm" as const].map((item) => (
                <button key={item} type="button" onClick={() => setPanel(item)}>{item}<Icon name="arrow" /></button>
              ))}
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
            {panel === "Enter the swarm" && (
              <button className="pill pill--outline" type="button" onClick={() => setPanel("Product")}>
                Explore the product <Icon name="arrow" />
              </button>
            )}
          </>
        )}
      </dialog>
    </>
  );
}
