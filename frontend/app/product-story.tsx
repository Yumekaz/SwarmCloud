import { SwarmLab } from "./swarm-lab";
import { DeviceArt } from "./device-art";
import { TileJourney } from "./tile-journey";
import "./story.css";
import "./tile-film.css";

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
          <a className="story-link" href="#tile-journey">Follow one tile <span aria-hidden="true">↘</span></a>
        </div>
        <figure className="story-opening__art">
          <DeviceArt />
          <figcaption>Open an invite <span aria-hidden="true">→</span> Opt in <span aria-hidden="true">→</span> Join the swarm</figcaption>
        </figure>
      </section>

      <TileJourney />
      <SwarmLab />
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
        <a href="#tile-journey">Tile journey</a>
        <a href="#swarm-lab">Simulation</a>
        <a href="#top">Back to top <span aria-hidden="true">↑</span></a>
      </nav>
    </footer>
  );
}
