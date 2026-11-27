type Point = readonly [x: number, y: number];

// Coordinates follow the lit folds in each art crop, in image percentages.
const desktopJunction: Point = [53.8, 46.4];
const desktopFinish: Point = [63, 23];
const desktopRoutes: Point[][] = [
  [[22, 59], [29, 55], [36, 50.3], [41.7, 50], [48, 43.6], desktopJunction],
  [desktopJunction, [60, 42], [68, 38], [76, 41], [81, 37], [88, 44], [97, 48]],
  [desktopJunction, [54.2, 39.4], [57.2, 34.2], [60, 26.4], desktopFinish],
  [[38, 70], [47.6, 74], [56, 76], [66, 72.5], [73.5, 69.5], [84, 67.8], [98, 63.5]],
];

const mobileJunction: Point = [55.1, 38];
const mobileFinish: Point = [65.5, 25.8];
const mobileRoutes: Point[][] = [
  [[4, 75], [12, 68], [19.7, 58.5], [30.5, 46.4], [42, 40.3], mobileJunction],
  [mobileJunction, [61, 28], mobileFinish, [70.2, 32.5], [74.2, 38.7], [83.5, 41.1], [91.9, 47.4]],
  [mobileJunction, [54.2, 46.5], [52.8, 51], [48.5, 55.5], [59, 60.8], [65, 62.2], [76.1, 57.8]],
  [[11, 75], [22.5, 77.9], [39, 80.8], [54, 77.8], [67, 73.5], [81, 71.3], [93, 67.6]],
];

export function cloudRoutes(width: number, height: number, mobile: boolean) {
  return (mobile ? mobileRoutes : desktopRoutes).map((waypoints) => {
    const points = waypoints.map(([x, y]) => ({ x: x * width / 100, y: y * height / 100 }));
    const samples = [{ ...points[0], distance: 0 }];
    // Catmull–Rom interpolation through the hand-placed waypoints. Resample by
    // distance below so the signal doesn't lurch between short and long segments.
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[Math.max(0, i - 1)];
      const b = points[i];
      const c = points[i + 1];
      const d = points[Math.min(points.length - 1, i + 2)];
      for (let j = 1; j <= 16; j++) {
        const t = j / 16;
        const blend = (key: "x" | "y") => b[key] + .5 * t * (c[key] - a[key] + t *
          (2 * a[key] - 5 * b[key] + 4 * c[key] - d[key] + t * (3 * b[key] - a[key] - 3 * c[key] + d[key])));
        const x = blend("x");
        const y = blend("y");
        const last = samples[samples.length - 1];
        samples.push({ x, y, distance: last.distance + Math.hypot(x - last.x, y - last.y) });
      }
    }
    const total = samples[samples.length - 1].distance;
    return Array.from({ length: 129 }, (_, i) => {
      const distance = i * total / 128;
      if (i === 128) return points[points.length - 1];
      const endIndex = samples.findIndex((sample) => sample.distance >= distance);
      if (endIndex <= 0) return points[0];
      const end = samples[endIndex];
      const start = samples[endIndex - 1];
      const t = (distance - start.distance) / (end.distance - start.distance || 1);
      return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
    });
  });
}
