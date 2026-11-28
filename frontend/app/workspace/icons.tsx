const paths = {
  browser: "M4 4h16v16H4zm0 5h16m-12-2h.01m3 0h.01",
  devices: "M4 4h13v10H4zm0 13h8m-4-3v3m8-4h5v8h-5z",
  chart: "M4 4v16h16M8 16v-4m4 4V8m4 8v-6m4 6V6",
  sliders: "M5 4v4m0 4v8M12 4v9m0 4v3m7-16v3m0 4v9M2 8h6m1 9h6m1-10h6",
  chevrons: "m8 9 4-4 4 4m-8 6 4 4 4-4",
  close: "m6 6 12 12m0-12L6 18",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  expand: "M9 4H4v5m11-5h5v5m0 6v5h-5M4 15v5h5",
  collapse: "M4 9h5V4m11 5h-5V4m0 16v-5h5M4 15h5v5",
  plus: "M12 5v14m-7-7h14",
  link: "M10 14l4-4m-5 7-2 2a4 4 0 0 1-6-6l4-4m10-2 2-2a4 4 0 0 1 6 6l-4 4",
  shield: "M12 22c5-2 8-5 8-11V5l-8-3-8 3v6c0 6 3 9 8 11zm-3-10 2 2 4-4",
  chevron: "m9 6 6 6-6 6",
  logout: "M10 4H4v16h6m-1-8h12m-4-4 4 4-4 4",
  download: "M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4",
  archive: "M4 4h16v4H4zm1 4v12h14V8m-9 4h4",
  search: "M16 16l4 4m-2-9a7 7 0 1 0-14 0 7 7 0 0 0 14 0Z",
  network: "M9 10 5.6 6.2m8.4 3.8 3.4-3.8M12 14v4m-7.5-12.5a2 2 0 1 0 0 .01Zm15 0a2 2 0 1 0 0 .01ZM12 22a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0-8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  layers: "m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5",
  cube: "m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm-8 4.5 8 4.5 8-4.5M12 12v9",
  activity: "M3 12h4l3-6 4 12 3-6h4",
  laptop: "M5 5h14a1 1 0 0 1 1 1v10H4V6a1 1 0 0 1 1-1ZM2 19h20M8 19h8",
  desktop: "M4 4h16a1 1 0 0 1 1 1v11H3V5a1 1 0 0 1 1-1ZM12 16v4m-4 0h8",
  phone: "M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm3 15h2",
  play: "m9 5 11 7-11 7V5Z",
  pause: "M9 5v14m6-14v14",
  reset: "M4 11a8 8 0 1 1 2.8 7M4 5v6h6",
  check: "m5 12 4 4 10-9",
  unlink: "m9 15-2 2a3.5 3.5 0 0 1-5-5l3-3m10 0 2-2a3.5 3.5 0 0 1 5 5l-3 3M3 3l18 18",
  globe: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM2 12h20m-10 10c2.8-3.1 4-6.4 4-10s-1.2-6.9-4-10c-2.8 3.1-4 6.4-4 10s1.2 6.9 4 10Z",
};

export function WorkspaceIcon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
