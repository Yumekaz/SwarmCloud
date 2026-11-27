import { execFileSync } from "node:child_process";
import { mkdir, writeFile, access, chmod } from "node:fs/promises";
import { isIPv4 } from "node:net";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import { runtime } from "./config.mjs";

import { assertPrepared, checkTool } from "./preflight.mjs";

const privateAddress = /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/;

export async function startLan(args) {
  const addresses = Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
    (entries ?? []).filter(({ family, internal, address }) =>
      family === "IPv4" && !internal && privateAddress.test(address)).map(({ address }) => ({ name, address })));
  const list = () => {
    if (!addresses.length) console.log("No private IPv4 addresses found. Connect to your trusted LAN.");
    else for (const { name, address } of addresses) console.log(name + "  " + address);
  };
  if (args.length === 1 && args[0] === "--list") { list(); return; }
  const prepareOnly = args.includes("--prepare");
  const options = args.filter((arg) => arg !== "--prepare");
  const ip = options[0] ?? (addresses.length === 1 ? addresses[0].address : null);
  const loopbackTest = prepareOnly && ip === "127.0.0.1";
  if (options.length > 1 || (!loopbackTest && (!ip || !isIPv4(ip) || !addresses.some(({ address }) => address === ip)))) {
    list();
    throw new Error("Select your assigned private IPv4 address. Run `lan --list` and choose the interface used by guests.");
  }
  if (!prepareOnly) await assertPrepared();
  const directory = resolve(runtime, "lan", ip);
  const ca = resolve(directory, "swarmcloud-ca.crt");
  const caKey = resolve(directory, "ca.key");
  const certificate = resolve(directory, "gateway.crt");
  const privateKey = resolve(directory, "gateway.key");
  const csr = resolve(directory, "gateway.csr");
  const extensions = resolve(directory, "gateway.ext");
  const openssl = process.env.SWARMCLOUD_OPENSSL || "openssl";
  checkTool(openssl, ["version"], "Install OpenSSL or set SWARMCLOUD_OPENSSL to its executable path.");
  const run = (args) => execFileSync(openssl, args, { cwd: directory, windowsHide: true, stdio: "pipe" });
  const matchesKey = (cert, key) => run(["x509", "-in", cert, "-pubkey", "-noout"])
    .equals(run(["pkey", "-in", key, "-pubout"]));
  await mkdir(directory, { recursive: true, mode: 0o700 });

  let reusable = false;
  try {
    await Promise.all([access(ca), access(caKey), access(certificate), access(privateKey)]);
    run(["x509", "-in", certificate, "-noout", "-checkend", "86400"]);
    run(["verify", "-CAfile", ca, "-verify_ip", ip, certificate]);
    reusable = matchesKey(certificate, privateKey);
  } catch {}
  if (!reusable) {
    let reuseCA = false;
    try {
      run(["x509", "-in", ca, "-noout", "-checkend", "7862400"]);
      reuseCA = matchesKey(ca, caKey);
    } catch {}
    if (!reuseCA) {
      run(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "365", "-sha256", "-keyout", caKey, "-out", ca,
        "-subj", "/CN=SwarmCloud Local LAN CA", "-addext", "basicConstraints=critical,CA:true,pathlen:0",
        "-addext", "keyUsage=critical,keyCertSign,cRLSign"]);
      console.log("Generated a local CA. Guests using an earlier CA must trust the replacement.");
    }
    run(["req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", privateKey, "-out", csr, "-subj", "/CN=" + ip]);
    await writeFile(extensions, [
      "basicConstraints=critical,CA:false", "keyUsage=critical,digitalSignature,keyEncipherment",
      "extendedKeyUsage=serverAuth", "subjectAltName=IP:" + ip,
    ].join("\n"));
    run(["x509", "-req", "-in", csr, "-CA", ca, "-CAkey", caKey, "-CAcreateserial",
      "-days", "90", "-sha256", "-extfile", extensions, "-out", certificate]);
  }
  if (process.platform !== "win32") await Promise.all([chmod(caKey, 0o600), chmod(privateKey, 0o600)]);
  console.log("Guest CA certificate to trust: " + ca);
  console.log(run(["x509", "-in", ca, "-noout", "-fingerprint", "-sha256"]).toString().trim());
  console.log("Guest HTTPS address: https://" + ip + ":3443");
  if (!prepareOnly) {
    Object.assign(process.env, {
      SWARMCLOUD_ORIGIN: "https://" + ip + ":3443", SWARMCLOUD_BIND: ip,
      SWARMCLOUD_TLS_CERT: certificate, SWARMCLOUD_TLS_KEY: privateKey, SWARMCLOUD_PROXY_PORT: "0",
      SWARMCLOUD_OPERATOR_LOOPBACK_PORT: process.env.SWARMCLOUD_OPERATOR_LOOPBACK_PORT || "3000",
    });
    await import("./server.mjs");
  }
}
