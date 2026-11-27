export const maxBrowserSlots = 12;
export const maxRenderFanout = 24;

export function slotPolicy({ kind, threads, memoryGiB }) {
  const cores = Number.isSafeInteger(threads) && threads > 0 ? threads : 1;
  const limitedMemory = memoryGiB != null && memoryGiB < 4;
  const limit = kind === "computer" ? Math.min(maxBrowserSlots, cores - 1, limitedMemory ? 2 : maxBrowserSlots)
    : kind === "mobile" && cores >= 4 && !limitedMemory ? 2 : 1;
  return { maximum: Math.max(1, limit), recommended: kind === "computer" && cores >= 8 && !limitedMemory ? 2 : 1 };
}
