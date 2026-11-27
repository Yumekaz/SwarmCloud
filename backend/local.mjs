import { spawnSync } from "node:child_process";
import { checkBuildTools, checkNode, assertPrepared, checkTool } from "./preflight.mjs";
import { projectRoot, dataDirectory } from "./config.mjs";

const [command = "help", ...args] = process.argv.slice(2);
try {
  if (command === "help" || command === "--help") {
    console.log("SwarmCloud operator commands\n  install\n  doctor\n  start\n  lan [--list | PRIVATE_IP]\n  backup OUTPUT.sqlite\n  restore BACKUP.sqlite NEW_DATA_DIRECTORY");
  } else if (command === "install") {
    if (args.length) throw new Error("Install takes no arguments.");
    checkBuildTools();
    const windows = process.platform === "win32";
    for (const args of [["ci", "--no-audit", "--no-fund"], ["run", "live:setup"], ["run", "build"]]) {
      const result = spawnSync(windows ? "npm.cmd" : "npm", args, { cwd: projectRoot, stdio: "inherit", shell: windows });
      if (result.error || result.status !== 0) throw new Error("Installation stopped at npm " + args.join(" ") + ". Correct the error above and rerun install.");
    }
    console.log("Installation complete. Use the start command for the private loopback workspace.");
  } else if (command === "doctor") {
    console.log(checkBuildTools());
    try {
      const openssl = checkTool(process.env.SWARMCLOUD_OPENSSL || "openssl", ["version"], "OpenSSL is needed to create LAN certificates.");
      console.log("LAN certificate tool: " + openssl);
    } catch (error) { console.log("LAN note: " + error.message); }
    await assertPrepared();
    console.log("Release artifacts ready. Data directory: " + dataDirectory());
  } else if (command === "start") {
    if (args.length) throw new Error("Start takes no arguments. Configure the origin with environment variables.");
    await assertPrepared();
    await import("./server.mjs");
  } else if (command === "lan") {
    checkNode();
    const { startLan } = await import("./lan-config.mjs");
    await startLan(args);
  } else if (command === "backup" || command === "restore") {
    checkNode();
    const { databaseCommand } = await import("./database-tools.mjs");
    await databaseCommand(command, args);
  } else {
    throw new Error("Unknown command " + command + ". Use help for supported commands.");
  }
} catch (error) {
  console.error("SwarmCloud: " + error.message);
  process.exitCode = 1;
  if (command === "start" || command === "lan") process.exit(1);
}
