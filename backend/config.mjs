import { createHash } from "node:crypto";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { kernelInputText, kernelRef } from "../shared/reference.mjs";
export { expectedDistance, kernelArgs, kernelRef } from "../shared/reference.mjs";

export const projectRoot = fileURLToPath(new URL("../", import.meta.url));
export const frontend = resolve(projectRoot, "frontend");
export const gatewayEntry = resolve(projectRoot, "backend/server.mjs");
export const revision = "e6c01d2afd2b7c5527d0e966f1be72aaf9f68581";
export const runtime = resolve(frontend, ".live");
export const dataDirectory = () => resolve(frontend, process.env.SWARMCLOUD_DATA_DIR || runtime);
const legacySource = resolve(frontend, "../research/wasimoff");
export const preparedSource = resolve(runtime, "wasimoff");
export const upstream = existsSync(preparedSource) || !existsSync(legacySource) ? preparedSource : legacySource;
export const preparedBroker = resolve(runtime, "bin", process.platform === "win32" ? "wasimoff-broker.exe" : "wasimoff-broker");
const legacyBroker = resolve(frontend, "../research/phase0/wasimoff-broker.exe");
export const brokerBinary = existsSync(preparedBroker) || process.platform !== "win32" || !existsSync(legacyBroker) ? preparedBroker : legacyBroker;
export const kernelInput = Buffer.from(kernelInputText).toString("base64");
export const hash = (data) => createHash("sha256").update(data).digest("hex");

export async function loadKernel(source = upstream) {
  const data = await readFile(resolve(source, "wasi-apps/travelling_salesman/tsp.wasm"));
  if ("sha256:" + hash(data) !== kernelRef) throw new Error("Pinned Wasimoff kernel checksum mismatch.");
  return data;
}

export async function configuration() {
  const data = dataDirectory();
  await mkdir(data, { recursive: true, mode: 0o700 });
  const origin = new URL(process.env.SWARMCLOUD_ORIGIN || "http://127.0.0.1:3000");
  const cert = process.env.SWARMCLOUD_TLS_CERT;
  const key = process.env.SWARMCLOUD_TLS_KEY;
  const host = process.env.SWARMCLOUD_BIND || "127.0.0.1";
  const operatorPort = Number(process.env.SWARMCLOUD_OPERATOR_LOOPBACK_PORT || 0);
  const proxyPort = Number(process.env.SWARMCLOUD_PROXY_PORT || 0);
  if (origin.pathname !== "/" || origin.username || origin.password || origin.search || origin.hash || !["http:", "https:"].includes(origin.protocol)) {
    throw new Error("SWARMCLOUD_ORIGIN must be a bare HTTP or HTTPS origin.");
  }
  const secure = origin.protocol === "https:";
  if (!Number.isInteger(proxyPort) || proxyPort < 0 || proxyPort > 65535 ||
      (proxyPort && (!secure || cert || key || host !== "127.0.0.1" || !operatorPort || proxyPort === operatorPort))) {
    throw new Error("Proxy mode requires an HTTPS public origin, separate loopback operator port, and no gateway TLS keypair.");
  }
  if ((secure && !proxyPort && (!cert || !key)) || (!secure && (cert || key || host !== "127.0.0.1" || origin.hostname !== "127.0.0.1"))) {
    throw new Error("HTTP is loopback-only. LAN service requires an HTTPS origin and a TLS keypair.");
  }
  if (!Number.isInteger(operatorPort) || operatorPort < 0 || operatorPort > 65535 || (!secure && operatorPort)) {
    throw new Error("The optional operator loopback port requires an HTTPS gateway.");
  }
  return {
    data, origin, secure, host, port: proxyPort || Number(origin.port || (secure ? 443 : 80)),
    proxied: Boolean(proxyPort),
    operatorOrigin: operatorPort ? new URL("http://127.0.0.1:" + operatorPort) : null,
    tls: secure && !proxyPort ? { cert: await readFile(cert), key: await readFile(key) } : null,
  };
}
