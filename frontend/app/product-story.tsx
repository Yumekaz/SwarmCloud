import { SwarmLab } from "./swarm-lab";
import "./story.css";

export function ProductStory() {
  return (
    <div className="product-story">
      <section className="story-opening story-wrap" id="product" aria-labelledby="product-title" tabIndex={-1}>
        <div className="story-opening__copy story-reveal">
          <p className="story-label">Collective computing</p>
          <h2 className="story-title" id="product-title">Many devices.<br />One workload.</h2>
          <p className="story-copy">
            SwarmCloud pools spare computing power from ordinary devices. Each browser takes on a piece of a shared job.
          </p>
          <a className="story-link" href="#swarm-lab">See how a device joins <span aria-hidden="true">↘</span></a>
        </div>
        <figure className="story-opening__art">
          <img src="/images/swarm-devices.webp" alt="A laptop, desktop, and phone together in a dark studio"
            width={1200} height={800} loading="lazy" decoding="async" />
          <figcaption>Open an invite <span aria-hidden="true">→</span> Opt in <span aria-hidden="true">→</span> Join the swarm</figcaption>
        </figure>
      </section>

      <SwarmLab />

      <section className="story-finale" id="why" aria-labelledby="why-title">
        <div className="story-wrap story-finale__grid">
          <div className="story-finale__art" aria-hidden="true">
            <img src="/images/swarm-fractal.webp" alt="" width={740} height={740} loading="lazy" decoding="async" />
          </div>
          <div className="story-finale__copy story-reveal">
            <p className="story-label">Why it matters</p>
            <h2 className="story-title" id="why-title">Make more of the compute we already have.</h2>
            <p className="story-copy">
              Rendering frames, testing parameters, and running independent trials can all use spare capacity. The gains depend on how easily the work splits and how much data has to move.
            </p>
            <a href="#swarm-lab" className="pill pill--outline">Revisit the simulation <span aria-hidden="true">↑</span></a>
          </div>
        </div>
      </section>
    </div>
  );
}

export function LandingFooter() {
  return (
    <footer className="story-footer story-wrap">
      <a href="#top" className="wordmark" aria-label="SwarmCloud, back to top">
        <img src="/swarm-mark.svg" alt="" width="40" height="40" />
        <span>SwarmCloud</span>
      </a>
      <nav aria-label="Footer">
        <a href="#product">Product</a>
        <a href="#swarm-lab">Simulation</a>
        <a href="#top">Back to top <span aria-hidden="true">↑</span></a>
      </nav>
    </footer>
  );
}
