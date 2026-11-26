export function CloudStage() {
  return (
    <div className="hero__visual" aria-hidden="true">
      <div className="hero__stage">
        <picture className="hero__plate">
          <source media="(max-width: 700px)" srcSet="/images/swarm-cloud-small.webp" />
          <img src="/images/swarm-cloud.webp" alt="" width={1586} height={992} fetchPriority="high" />
        </picture>
      </div>
    </div>
  );
}
