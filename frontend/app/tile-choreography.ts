type Point = { x: number; y: number };
export type Curve = [Point, Point, Point, Point];

export const tileChapters = [
  { label: "Split", title: "One image. Nine independent tiles.", description: "The coordinator splits the image into pieces. Follow tile 06.", at: .116 },
  { label: "Dispatch", title: "Tile 06 goes to the desktop.", description: "An available browser worker takes the tile and starts processing.", at: .24 },
  { label: "Disconnect", title: "The desktop drops offline.", description: "The unfinished tile stops here. Its place in the image stays open.", at: .445 },
  { label: "Reroute", title: "The laptop picks up tile 06.", description: "The coordinator puts the same tile back in the queue. A remaining worker takes it.", at: .645 },
  { label: "Return", title: "Back where it belongs.", description: "The laptop returns tile 06. The coordinator slots it into the original image.", at: .81 },
  { label: "Result", title: "Make more of the compute we already have.", description: "Separate devices finish one job together. Rendering, parameter searches, and independent trials can all use idle capacity when the work splits cleanly.", at: .985 },
] as const;

const stops = [.14, .37, .52, .73, .89];
export const clamp = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (value: number) => 3 * value ** 2 - 2 * value ** 3;
const interpolate = (from: number, to: number, t: number) => from + (to - from) * t;
const portion = (progress: number, from: number, to: number) => clamp((progress - from) / (to - from));

export function pointAt([a, b, c, d]: Curve, t: number): Point {
  const u = 1 - t;
  return {
    x: u ** 3 * a.x + 3 * u ** 2 * t * b.x + 3 * u * t ** 2 * c.x + t ** 3 * d.x,
    y: u ** 3 * a.y + 3 * u ** 2 * t * b.y + 3 * u * t ** 2 * c.y + t ** 3 * d.y,
  };
}

export function tileGeometry(width: number, height: number) {
  const sheet = Math.min(width * .46, height * .70, 430);
  const board = { x: width * .30, y: height * .50 };
  const home = { x: board.x + sheet / 3, y: board.y };
  const offset = sheet / 6 + width * .052;
  const desktop = { x: width * .84, y: height * .24 };
  const laptop = { x: width * .84, y: height * .76 };
  const firstDock = { x: desktop.x - offset, y: desktop.y };
  const secondDock = { x: laptop.x - offset, y: laptop.y };
  const routes: [Curve, Curve, Curve] = [
    [home, { x: width * .62, y: home.y }, { x: width * .55, y: desktop.y }, firstDock],
    [firstDock, { x: width * .64, y: height * .27 }, { x: width * .64, y: height * .75 }, secondDock],
    [secondDock, { x: width * .58, y: laptop.y }, { x: width * .57, y: home.y }, home],
  ];
  return { board, home, desktop, laptop, routes, sheet, width, height };
}

export function tilePose(progress: number, geometry: ReturnType<typeof tileGeometry>) {
  const { board, home, routes, sheet, width, height } = geometry;
  const chapter = stops.filter((stop) => progress >= stop).length;
  const outbound = smooth(portion(progress, .14, .365));
  const retry = smooth(portion(progress, .52, .725));
  const inbound = smooth(portion(progress, .73, .855));
  const spread = smooth(portion(progress, .035, .125)) * (1 - smooth(portion(progress, .85, .905)));
  const finish = smooth(portion(progress, .89, 1));
  const sourcePosition = { x: home.x + spread * 6, y: home.y };
  const position = chapter === 0 ? sourcePosition
    : chapter <= 2 ? pointAt(routes[0], outbound)
      : chapter === 3 ? pointAt(routes[1], retry) : pointAt(routes[2], inbound);

  // Blend the lift into the same curve so reversing the scroll retraces every step.
  if (chapter === 1) position.x += spread * 6 * (1 - outbound);

  return {
    chapter, position, spread, finish,
    board: { x: interpolate(board.x, width * .55, finish), y: board.y },
    zoom: interpolate(1, Math.min(width * .8, height * .92, 630) / sheet, finish),
    assembled: progress >= .885,
    traces: [outbound, retry, inbound],
    offline: chapter >= 2 && chapter < 5,
  };
}
