export const tileBatchType = "application/vnd.swarmcloud.tiles.v1";
const headerBytes = 8;

export function packTileBatch(rows) {
  const bytes = new Uint8Array(rows.reduce((size, row) => size + headerBytes + row.counts.byteLength, 0));
  const view = new DataView(bytes.buffer);
  let offset = 0;
  for (const { number, ordinal, counts } of rows) {
    view.setUint16(offset, number, true);
    view.setUint16(offset + 2, ordinal, true);
    view.setUint32(offset + 4, counts.byteLength, true);
    offset += headerBytes;
    bytes.set(counts, offset);
    offset += counts.byteLength;
  }
  return bytes;
}

export function unpackTileBatch(buffer, after) {
  const view = new DataView(buffer);
  const rows = [];
  let offset = 0;
  while (offset < view.byteLength) {
    if (view.byteLength - offset < headerBytes) throw new Error("Truncated tile batch header.");
    const number = view.getUint16(offset, true);
    const ordinal = view.getUint16(offset + 2, true);
    const size = view.getUint32(offset + 4, true);
    offset += headerBytes;
    if (!number || ordinal !== after + rows.length + 1 || !size || size % 2 || size > view.byteLength - offset) {
      throw new Error("Invalid tile batch entry.");
    }
    rows.push({ number, ordinal, counts: new Uint8Array(buffer, offset, size) });
    offset += size;
  }
  return rows;
}
