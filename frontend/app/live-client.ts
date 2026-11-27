import type { Capability } from "../../shared/live-contract";
export type * from "../../shared/live-contract";

export class LiveError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function liveApi<T>(path: string, input?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/live" + path, input === undefined ? { cache: "no-store", signal } : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal,
  });
  const media = response.headers.get("content-type");
  if (!media?.includes("application/json")) throw new LiveError("Start the live gateway to use this workspace.", 503);
  const payload = await response.json();
  if (!response.ok) throw new LiveError(payload.error || "Live request failed.", response.status);
  return payload as T;
}

export function browserCapacity(): Pick<Capability, "threads" | "memoryGiB" | "kind"> {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    userAgentData?: { mobile?: boolean };
  };
  const mobile = nav.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(nav.userAgent) ||
    (/Macintosh/i.test(nav.userAgent) && nav.maxTouchPoints > 1);
  return {
    threads: nav.hardwareConcurrency || null,
    memoryGiB: nav.deviceMemory ?? null,
    kind: mobile ? "mobile" : /Windows NT|Macintosh|X11|CrOS/i.test(nav.userAgent) ? "computer" : "browser",
  };
}

export async function browserCapabilities(): Promise<Capability> {
  const nav = navigator as Navigator & {
    gpu?: { requestAdapter(): Promise<unknown> };
  };
  let webgpu: Capability["webgpu"] = "unknown";
  if (!nav.gpu) webgpu = "unavailable";
  else {
    try {
      webgpu = await Promise.race([
        nav.gpu.requestAdapter().then((adapter): Capability["webgpu"] => adapter ? "available" : "unavailable"),
        new Promise<"unknown">((resolve) => window.setTimeout(() => resolve("unknown"), 1400)),
      ]);
    } catch {}
  }
  return {
    ...browserCapacity(),
    webgpu,
    wasm: typeof WebAssembly === "object" && typeof Worker === "function",
  };
}
