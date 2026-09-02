import { describe, expect, it } from "vitest";
import { encodeSMF, varLen, beatToTick, noteEvents, PPQ } from "@/lib/midi-file";

describe("varLen", () => {
  it("encodes 0 and small values directly", () => {
    expect([...varLen(0)]).toEqual([0]);
    expect([...varLen(127)]).toEqual([127]);
  });
  it("encodes 128 as two bytes", () => {
    expect([...varLen(128)]).toEqual([0x81, 0x00]);
  });
});

describe("encodeSMF", () => {
  it("writes a valid MThd header (format 1, PPQ division)", () => {
    const buf = encodeSMF({ tempoBpm: 120, timeSig: "4/4", tracks: [] });
    const b = new Uint8Array(buf);
    expect(String.fromCharCode(...b.slice(0, 4))).toBe("MThd");
    expect(b[8]).toBe(0); // format high byte
    expect(b[9]).toBe(1); // format = 1 (multi-track)
    expect(b[12]).toBe((PPQ >>> 8) & 0xff);
    expect(b[13]).toBe(PPQ & 0xff);
  });

  it("emits the tempo track with time signature meta", () => {
    const buf = encodeSMF({ tempoBpm: 120, timeSig: "6/8", tracks: [] });
    const b = new Uint8Array(buf);
    const text = [...b].map((x) => x.toString(16).padStart(2, "0")).join(" ");
    expect(text).toContain("ff 58 04 06 03 18 08"); // 6/8 meta
    expect(text).toContain("ff 51 03"); // tempo meta present
  });

  it("serializes note-on/note-off events in a track", () => {
    const track = noteEvents({ midi: 60, onTick: 0, durTicks: beatToTick(1) });
    const buf = encodeSMF({ tempoBpm: 120, timeSig: "4/4", tracks: [track] });
    const b = new Uint8Array(buf);
    const text = [...b].map((x) => x.toString(16)).join(" ");
    expect(text).toContain("90 3c 40"); // note-on C4, velocity 64
    expect(text).toContain("80 3c 40"); // note-off C4
  });
});
