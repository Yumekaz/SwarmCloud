export const devices = [
  { id: "laptop", name: "Laptop", ticks: 3 },
  { id: "desktop", name: "Desktop", ticks: 2 },
  { id: "phone", name: "Phone", ticks: 4 },
] as const;

export type Device = (typeof devices)[number]["id"];
export type Chapter = "join" | "split" | "combine" | "recover";
type Tile = { state: "queued" | "running" | "done"; device?: Device; ticks?: number };

export type Simulation = {
  online: Device[];
  tiles: Tile[];
  retired: Device[];
  transferred: number[];
  status: "running" | "complete";
  notice: string;
  dropIn: number | null;
};

const tileCount = 9;
const allOnline = devices.map((device) => device.id);
const queued = (): Tile[] => Array.from({ length: tileCount }, () => ({ state: "queued" }));
const tileLabel = (index: number) => String(index + 1).padStart(2, "0");
const deviceName = (id: Device | undefined) => devices.find((device) => device.id === id)?.name;

function assign(tiles: Tile[], online: Device[]) {
  const next = [...tiles];
  for (const device of devices) {
    if (!online.includes(device.id) || next.some((tile) => tile.device === device.id && tile.state === "running")) {
      continue;
    }
    const index = next.findIndex((tile) => tile.state === "queued");
    if (index !== -1) next[index] = { state: "running", device: device.id, ticks: device.ticks };
  }
  return next;
}

export function startSimulation(phone: boolean, autoDrop: boolean): Simulation {
  const online = allOnline.filter((device) => device !== "phone" || phone);
  return {
    online, tiles: assign(queued(), online), retired: [], transferred: [],
    status: "running", notice: "Workload split into nine tiles. Workers are computing.", dropIn: autoDrop ? 3 : null,
  };
}

export function disconnectDesktop(sim: Simulation): Simulation {
  if (!sim.online.includes("desktop") || sim.status === "complete") return sim;
  const index = sim.tiles.findIndex((tile) => tile.state === "running" && tile.device === "desktop");
  const tiles = [...sim.tiles];
  if (index !== -1) tiles[index] = { state: "queued" };
  const online = sim.online.filter((device) => device !== "desktop");
  const reassigned = assign(tiles, online);
  const replacement = index === -1 ? undefined : deviceName(reassigned[index].device);
  return {
    ...sim, tiles: reassigned, online, retired: [...sim.retired, "desktop"], dropIn: null,
    transferred: index === -1 ? sim.transferred : [...sim.transferred, index],
    notice: index === -1
      ? "Desktop disconnected. The remaining workers continue."
      : replacement
        ? `Desktop disconnected. ${replacement} picked up tile ${tileLabel(index)}.`
        : `Desktop disconnected. Tile ${tileLabel(index)} is back in the queue.`,
  };
}

export function stepSimulation(sim: Simulation): Simulation {
  if (sim.status === "complete") return sim;
  if (sim.dropIn === 0) return disconnectDesktop(sim);
  const tiles = sim.tiles.map((tile): Tile => {
    if (tile.state !== "running") return tile;
    if ((tile.ticks ?? 1) <= 1) return { state: "done", device: tile.device };
    return { ...tile, ticks: (tile.ticks ?? 1) - 1 };
  });
  if (tiles.every((tile) => tile.state === "done")) {
    return { ...sim, tiles, status: "complete", notice: "All nine tiles returned. The image is assembled." };
  }
  const assigned = assign(tiles, sim.online);
  const resumed = sim.transferred.find((index) => sim.tiles[index].state === "queued" && assigned[index].state === "running");
  const notice = resumed === undefined
    ? sim.notice
    : `Tile ${tileLabel(resumed)} was reassigned to ${deviceName(assigned[resumed].device)}.`;
  return { ...sim, tiles: assigned, notice, dropIn: sim.dropIn === null ? null : sim.dropIn - 1 };
}

export function chapterPreview(chapter: Chapter, phone: boolean): Simulation {
  if (chapter === "join" || chapter === "split") return {
    ...startSimulation(chapter === "split" || phone, false),
    tiles: queued(),
    notice: chapter === "join"
      ? phone ? "Phone joined the private swarm." : "Laptop and desktop are ready. The phone is waiting to join."
      : "The workload is divided into nine independent tiles.",
  };
  let sample = startSimulation(true, false);
  for (let i = 0; i < 4; i++) sample = stepSimulation(sample);
  if (chapter === "combine") return { ...sample, notice: "Completed tiles are returning to the coordinator." };
  return disconnectDesktop(sample);
}
