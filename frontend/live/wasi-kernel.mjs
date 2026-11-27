// Minimal WASI host for our pinned, runtime-free kernels. Full Wasimoff providers use the upstream WASI host.
export function openWasiKernel(module) {
  let input;
  let output;
  let written;
  const memory = () => instance.exports.memory.buffer;
  const instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: {
    fd_read(fd, iov, length, read) {
      const view = new DataView(memory());
      if (fd !== 0 || length !== 1 || view.getUint32(iov + 4, true) !== input.length) return 28;
      new Uint8Array(memory(), view.getUint32(iov, true), input.length).set(input);
      view.setUint32(read, input.length, true);
      return 0;
    },
    fd_write(fd, iov, length, count) {
      const view = new DataView(memory());
      if (fd !== 1 || length !== 1 || view.getUint32(iov + 4, true) !== output.length) return 28;
      output.set(new Uint8Array(memory(), view.getUint32(iov, true), output.length));
      written = true;
      view.setUint32(count, output.length, true);
      return 0;
    },
    proc_exit(code) { throw new Error("WASM exit " + code); },
  } });
  return (bytes, size) => {
    input = bytes;
    output = new Uint8Array(size);
    written = false;
    instance.exports._start();
    if (!written) throw new Error("WASM kernel did not produce a result.");
    return output;
  };
}
