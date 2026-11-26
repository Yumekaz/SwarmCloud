const contours = Array.from({ length: 7 }, (_, index) => 77 + index * 25);
const grains = ["", "", "", "", "", ""];
for (let index = 0; index < 224; index++) {
  const angle = index * 2.399963;
  const distance = 65 + ((index * .618034) % 1) * 260;
  const ripple = Math.sin(angle * 3 + distance * .025) * 19;
  const x = 400 + Math.cos(angle) * (distance + ripple);
  const y = 204 + Math.sin(angle) * (distance + ripple) * .48;
  const band = index % 13 === 0 ? 5 : index % 5;
  grains[band] += `M${x.toFixed(2)} ${y.toFixed(2)}h.01`;
}

export function NetworkField() {
  return (
    <div className="network-field" role="img" aria-label="Local browser. No peers connected.">
      <svg className="network-field__map" viewBox="0 0 800 408" fill="none" aria-hidden="true">
        {contours.map((radius, i) => (
          <ellipse key={radius} cx="400" cy="204" rx={radius} ry={radius * .5}
            transform={`rotate(${-13 + i * 3} 400 204)`} stroke="currentColor"
            strokeOpacity={.20 - i * .016} strokeDasharray={i % 2 ? "3 7" : undefined} />
        ))}
        {grains.map((path, band) => (
          <path key={band} d={path} stroke="currentColor" strokeLinecap="round"
            strokeWidth={band === 5 ? 3.3 : 1.28} opacity={band === 5 ? .69 : .17 + band * .048} />
        ))}
      </svg>
      <div className="network-field__origin" data-network-origin aria-hidden="true">
        <img src="/swarm-mark.svg" alt="" width={38} height={38} />
      </div>
      <p className="network-field__caption" aria-hidden="true">Local browser</p>
    </div>
  );
}
