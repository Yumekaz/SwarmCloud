const paths = {
  network: "M9 10 5.6 6.2m8.4 3.8 3.4-3.8M12 14v4m-7.5-12.5a2 2 0 1 0 0 .01Zm15 0a2 2 0 1 0 0 .01ZM12 22a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0-8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  layers: "m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5",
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
