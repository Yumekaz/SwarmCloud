import { execFileSync } from "node:child_process";
import { mkdir, writeFile, access } from "node:fs/promises";
import { isIPv4 } from "node:net";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import { runtime } from "./config.mjs";

const ip = process.argv[2];
const prepareOnly = process.argv.includes("--prepare");
const privateAddress = /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/;
const addresses = Object.values(networkInterfaces()).flat().filter((entry) => entry?.family === "IPv4" && !entry.internal);
const loopbackTest = prepareOnly && ip === "127.0.0.1";
if (!loopbackTest && (!ip || !isIPv4(ip) || !privateAddress.test(ip) || !addresses.some(({ address }) => address === ip))) {
  throw new Error("Pass this laptop’s assigned private IPv4 address. Check ipconfig.");
}
const directory = resolve(runtime, "lan", ip);
const ca = resolve(directory, "swarmcloud-ca.crt");
const caKey = resolve(directory, "ca.key");
const certificate = resolve(directory, "gateway.crt");
const privateKey = resolve(directory, "gateway.key");
const csr = resolve(directory, "gateway.csr");
const extensions = resolve(directory, "gateway.ext");
const openssl = process.env.SWARMCLOUD_OPENSSL || "openssl";
const run = (args) => execFileSync(openssl, args, { cwd: directory, windowsHide: true, stdio: "pipe" });
await mkdir(directory, { recursive: true });

let reusable = false;
try {
  await Promise.all([access(ca), access(caKey), access(certificate), access(privateKey)]);
  run(["x509", "-in", certificate, "-noout", "-checkend", "86400"]);
  run(["verify", "-CAfile", ca, certificate]);
  reusable = true;
} catch {}
if (!reusable) {
  run(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "14", "-sha256", "-keyout", caKey, "-out", ca,
    "-subj", "/CN=SwarmCloud LAN Development CA", "-addext", "basicConstraints=critical,CA:true,pathlen:0",
    "-addext", "keyUsage=critical,keyCertSign,cRLSign"]);
  run(["req", "-new", "-newkey", "rsa:2048", "-nodes", "-sha256", "-keyout", privateKey, "-out", csr, "-subj", "/CN=" + ip]);
  await writeFile(extensions, [
    "basicConstraints=critical,CA:false", "keyUsage=critical,digitalSignature,keyEncipherment",
    "extendedKeyUsage=serverAuth", "subjectAltName=IP:" + ip,
  ].join("\n"));
  run(["x509", "-req", "-in", csr, "-CA", ca, "-CAkey", caKey, "-CAcreateserial",
    "-days", "12", "-sha256", "-extfile", extensions, "-out", certificate]);
}
console.log("Public development CA certificate: " + ca);
console.log("Use a browser that trusts this CA for https://" + ip + ":3443.");
if (!prepareOnly) {
  Object.assign(process.env, {
    SWARMCLOUD_ORIGIN: "https://" + ip + ":3443", SWARMCLOUD_BIND: ip,
    SWARMCLOUD_TLS_CERT: certificate, SWARMCLOUD_TLS_KEY: privateKey,
    SWARMCLOUD_OPERATOR_LOOPBACK_PORT: process.env.SWARMCLOUD_OPERATOR_LOOPBACK_PORT || "3000",
  });
  await import("./server.mjs");
}
