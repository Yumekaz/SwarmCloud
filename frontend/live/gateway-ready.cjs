// Require readiness from the spawned process rather than from whoever owns its port.
module.exports = function gatewayReady(child, timeout = 25_000) {
  return new Promise((resolve, reject) => {
    function clean() {
      clearTimeout(timer);
      child.off("message", ready).off("exit", exited).off("error", failed);
    }
    function ready(message) {
      if (message?.type !== "swarmcloud-ready") return;
      clean();
      resolve();
    }
    function exited(code, signal) {
      clean();
      reject(new Error("The isolated gateway exited before listening (" + (code ?? signal) + ")."));
    }
    function failed(error) {
      clean();
      reject(error);
    }
    const timer = setTimeout(() => {
      clean();
      child.kill();
      reject(new Error("The isolated gateway did not report that its listener was ready."));
    }, timeout);
    child.on("message", ready).once("exit", exited).once("error", failed);
  });
};
