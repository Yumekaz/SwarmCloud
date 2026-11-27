import { WebSocket, WebSocketServer } from "ws";
import { kernelArgs, kernelInput, kernelRef } from "./config.mjs";
import { fractalRef } from "./mandelbrot.mjs";
import { simulationRef } from "./queue-simulation.mjs";
import { rayRef } from "./ray-scene.mjs";
import { maxBrowserSlots } from "./capacity.mjs";
import { decodeEnvelope, taskPayload, taskReplyMatches, resources, types, replies, Replies, providerProtocol as protocol } from "./wasimoff-wire.mts";

export function workerSockets({ device, sessions, brokers, changed, record, jobs, renders, registered, eligible }) {
  const server = new WebSocketServer({
    noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false,
    handleProtocols: (offered) => offered.has(protocol) ? protocol : false,
  });

  function accept(req, socket, head, origin) {
    const member = device(req);
    const session = member && sessions.get(member.id);
    if (!member || !session?.sharing || !eligible(member.cluster, member.id) || session.socket || req.headers.origin !== origin.origin ||
        !req.headers["sec-websocket-protocol"]?.split(/\s*,\s*/).includes(protocol)) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    server.handleUpgrade(req, socket, head, (browser) => connect(browser, req, member, session));
  }

  function connect(browser, req, member, session) {
    const { id, cluster, name } = member;
    session.socket = browser;
    session.registered = false;
    session.slots = 0;
    session.busy = 0;
    session.rttMs = null;
    const assignments = new Map();
    session.assignments = assignments;
    const pending = new Replies();
    let hasTrustedFiles = false;
    let broker;
    let deadline;
    let ping;
    let pingSent = null;
    let latestResources;

    function close() {
      browser.terminate();
      broker?.terminate();
    }
    function forward(target, bytes) {
      if (target?.readyState !== WebSocket.OPEN || target.bufferedAmount > (maxBrowserSlots + 2) * 64 * 1024) return close();
      target.send(bytes, { binary: false }, (error) => { if (error) close(); });
    }

    function publishCapacity() {
      if (!latestResources || broker?.readyState !== WebSocket.OPEN) return;
      const limit = renders.limit(cluster, id);
      const slots = Math.min(session.slots, limit ?? session.slots);
      latestResources.payload.concurrency = slots;
      latestResources.payload.tasks = Math.min(session.busy, slots);
      forward(broker, JSON.stringify(latestResources));
    }
    session.publishCapacity = publishCapacity;

    browser.once("close", () => {
      clearInterval(ping);
      clearTimeout(deadline);
      broker?.terminate();
      if (session.socket !== browser) return;
      session.socket = null;
      const wasRegistered = session.registered;
      session.registered = false;
      session.slots = 0;
      session.busy = 0;
      session.rttMs = null;
      session.gpuStatus = session.gpuSlots ? "checking" : "off";
      session.gpu = null;
      session.publishCapacity = undefined;
      if (wasRegistered) {
        renders.disconnected(cluster, id, new Set([...assignments.values()].map(({ reference }) => reference)));
        record(cluster, { kind: "disconnect", worker: id, text: name + " disconnected." });
      }
      else changed(cluster);
      assignments.clear();
      if (!device(req)) sessions.delete(id);
    });
    browser.on("error", close);
    const beat = () => {
      if (pingSent !== null || !session.sharing || !eligible(cluster, id)) return close();
      pingSent = performance.now();
      browser.ping();
    };
    browser.on("pong", () => {
      if (pingSent === null) return;
      session.rttMs = Math.round((performance.now() - pingSent) * 10) / 10;
      pingSent = null;
      changed(cluster);
    });
    ping = setInterval(beat, 5000);
    beat();
    deadline = setTimeout(() => { if (!session.registered || !session.slots) close(); }, 10_000);

    browser.on("message", (bytes, binary) => {
      try {
        if (binary || !session.sharing || member.expires <= Date.now()) return close();
        const message = decodeEnvelope(bytes.toString());
        if (!message) return close();
        if (message.type === "Event" && message.name === types.resources) {
          const capacity = resources(message.payload, session.slotLimit);
          if (!capacity) return close();
          const { slots, busy } = capacity;
          session.slots = slots;
          session.busy = busy;
          changed(cluster);
          latestResources = JSON.parse(bytes.toString());
          return publishCapacity();
        }
        const result = pending.take(message);
        if (result.kind === "duplicate") return;
        if (result.kind !== "accepted") return close();
        const entry = result.entry;
        if (entry.response === types.files && !message.error) {
          const files = message.payload?.files;
          if (!Array.isArray(files) || files.length !== 4 || ![kernelRef, fractalRef, simulationRef, rayRef].every((hash) => files.includes(hash))) return close();
          hasTrustedFiles = true;
        }
        if (entry.assignment) {
          if (!taskReplyMatches(message, entry.assignment)) return close();
          renders.returned(entry.assignment.reference, id, bytes.length);
          assignments.delete(message.sequence);
          changed(cluster);
        }
        forward(broker, bytes);
      } catch { close(); }
    });

    changed(cluster);
    brokers.get(cluster).then(({ address }) => {
      if (browser.readyState !== WebSocket.OPEN || !session.sharing) return close();
      broker = new WebSocket("ws://" + address + "/api/provider/ws?id=" + id, protocol, {
        origin: "http://" + address, headers: { "user-agent": "SwarmCloud admitted provider" },
        maxPayload: 64 * 1024, perMessageDeflate: false, handshakeTimeout: 3000,
      });
      broker.on("error", close);
      broker.once("close", close);
      broker.once("open", publishCapacity);
      broker.on("message", (bytes, binary) => {
        try {
          if (binary) return close();
          const message = decodeEnvelope(bytes.toString());
          if (!message) return close();
          if (message.type === "Event") {
            if (message.name === types.cluster && hasTrustedFiles && Number.isSafeInteger(message.payload?.providers) &&
              message.payload.providers > 0) registered(cluster, id);
            return;
          }
          const response = replies.get(message.name);
          if (message.type !== "Request" || !response) return close();
          const entry = { response };
          if (message.name === types.run) {
            if (assignments.size >= session.slotLimit) return close();
            const limit = renders.limit(cluster, id);
            if (limit !== undefined && assignments.size >= limit) {
              // The broker can race a capacity update across its client and provider sockets.
              return forward(broker, JSON.stringify({ sequence: message.sequence, type: "Response", error: "Provider capacity changed." }));
            }
            const payload = taskPayload(message.payload);
            if (!payload) return close();
            const { params, info } = payload;
            let number;
            if ([fractalRef, simulationRef, rayRef].includes(params.binary.ref)) {
              number = renders.assigned(cluster, payload, { id, name, booked: assignments.size + 1,
                gpu: session.gpuSlots === 1 && session.gpuStatus === "ready" }, () => {
                if (pending.has(message.sequence, entry)) close();
              });
              if (number === null) {
                return forward(broker, JSON.stringify({
                  sequence: message.sequence, type: "Response", error: "This workload assignment is no longer authorized.",
                }));
              }
            } else {
              const job = jobs.get(cluster);
              if (!job || info?.reference !== job.reference || params.binary.ref !== kernelRef ||
                JSON.stringify(params.args) !== JSON.stringify(kernelArgs) || params.stdin !== kernelInput) return close();
              const retry = job.dispatched;
              job.dispatched = true;
              number = job.number;
              record(cluster, { kind: "dispatch", worker: id, tile: job.number, retry,
                text: (retry ? "Reassigned" : "Dispatched") + " reference route to " + name + "." });
            }
            entry.assignment = { number, reference: info.reference, brokerTask: info.id };
          }
          if (!pending.open(message.sequence, entry)) return close();
          if (entry.assignment) {
            assignments.set(message.sequence, entry.assignment);
            renders.sent(entry.assignment.reference, bytes.length);
            changed(cluster);
          }
          forward(browser, bytes);
        } catch { close(); }
      });
    }).catch(close);
  }

  return {
    accept,
    close() { for (const socket of server.clients) socket.terminate(); server.close(); },
  };
}
