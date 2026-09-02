export const PPQ = 480;

export function varLen(n) {
  const out = [n & 0x7f];
  let v = Math.floor(n) >> 7;
  while (v > 0) {
    out.unshift((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  return out;
}

function writeTrack(events) {
  const chunk = [];
  let cursor = 0;
  for (const ev of events) {
    const delta = Math.max(0, ev.tick - cursor);
    cursor = ev.tick;
    chunk.push(...varLen(delta), ev.status & 0xff, ...ev.data.map((b) => b & 0xff));
  }
  chunk.push(0x00, 0xff, 0x2f, 0x00);
  const n = chunk.length;
  return Uint8Array.from([
    0x4d,
    0x54,
    0x72,
    0x6b,
    (n >>> 24) & 0xff,
    (n >>> 16) & 0xff,
    (n >>> 8) & 0xff,
    n & 0xff,
    ...chunk,
  ]);
}

export function encodeSMF({ tempoBpm = 120, timeSig = "4/4", tracks = [] }) {
  const ntrks = Math.max(1, tracks.length + 1);
  const header = Uint8Array.from([
    0x4d,
    0x54,
    0x68,
    0x64,
    0,
    0,
    0,
    6,
    0,
    1,
    (ntrks >>> 8) & 0xff,
    ntrks & 0xff,
    (PPQ >>> 8) & 0xff,
    PPQ & 0xff,
  ]);
  const [num, den] = timeSig.split("/").map(Number);
  const tempo = Math.round(60000000 / tempoBpm);
  const meta = [
    { tick: 0, status: 0xff, data: [0x58, 0x04, num, Math.round(Math.log2(den)), 24, 8] },
    {
      tick: 0,
      status: 0xff,
      data: [0x51, 0x03, (tempo >>> 16) & 0xff, (tempo >>> 8) & 0xff, tempo & 0xff],
    },
  ];
  const parts = [header, writeTrack(meta)];
  for (const t of tracks) parts.push(writeTrack(t));
  const total = parts.reduce((s, p) => s + p.length, 0);
  const b = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    b.set(p, off);
    off += p.length;
  }
  return b.buffer;
}

export function noteEvents({ midi, onTick, durTicks, velocity = 64 }) {
  return [
    { tick: onTick, status: 0x90, data: [midi, velocity] },
    { tick: onTick + Math.max(1, durTicks), status: 0x80, data: [midi, 64] },
  ];
}

export function beatToTick(beats) {
  return Math.round(beats * PPQ);
}
