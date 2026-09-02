import { describe, expect, it } from "vitest";
import { buildMidiFile } from "@/lib/scoreToMidi";
import { PPQ } from "@/lib/midi-file";

const note = (id, midi, value) => ({ id, midi, value, kind: "note" });
const rest = (id, value) => ({ id, midi: null, value, kind: "rest" });

function bytes(buf) {
  return [...new Uint8Array(buf)];
}

function hasSequence(haystack, seq) {
  for (let i = 0; i <= haystack.length - seq.length; i++) {
    let ok = true;
    for (let j = 0; j < seq.length; j++) {
      if (haystack[i + j] !== seq[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function countOf(haystack, byte) {
  return haystack.filter((b) => b === byte).length;
}

describe("buildMidiFile", () => {
  it("writes a valid format-1 SMF header with the configured PPQ", () => {
    const b = bytes(buildMidiFile({ notes: [], bpm: 120, timeSig: "4/4" }));
    expect(String.fromCharCode(...b.slice(0, 4))).toBe("MThd");
    expect(String.fromCharCode(...b.slice(14, 18))).toBe("MTrk"); // first track chunk
    expect(b[8]).toBe(0);
    expect(b[9]).toBe(1); // format 1
    expect(b[12]).toBe((PPQ >>> 8) & 0xff);
    expect(b[13]).toBe(PPQ & 0xff);
  });

  it("places a quarter note on beat 1 and releases it one beat later", () => {
    const b = bytes(buildMidiFile({ notes: [note("a", 60, "q")], bpm: 120 }));
    expect(hasSequence(b, [0x00, 0x90, 0x3c, 0x40])).toBe(true); // C4 note-on
    expect(hasSequence(b, [0x80, 0x3c, 0x40])).toBe(true); // C4 note-off
  });

  it("rests keep silence but occupy their time on the timeline", () => {
    // q, q-rest, q: C4 at beat 0, E4 must start at beat 2 (tick 960).
    const b = bytes(
      buildMidiFile({ notes: [note("a", 60, "q"), rest("r", "q"), note("c", 64, "q")] }),
    );
    expect(countOf(b, 0x90)).toBe(2); // exactly two note-ons, rest is silent
    expect(hasSequence(b, [0x83, 0x60, 0x90, 0x40, 0x40])).toBe(true); // E4 at 960
  });

  it("exports a barline-crossing long note as a single full-duration note", () => {
    // One half-note (2 beats) = note-on at 0, note-off at tick 960.
    const b = bytes(buildMidiFile({ notes: [note("a", 60, "h")] }));
    expect(countOf(b, 0x90)).toBe(1);
    expect(hasSequence(b, [0x87, 0x40, 0x80, 0x3c, 0x40])).toBe(true);
  });

  it("skips notes without an assigned rhythm without advancing the timeline", () => {
    const b = bytes(
      buildMidiFile({ notes: [{ id: "u", midi: 64, value: null }, note("a", 60, "q")] }),
    );
    expect(countOf(b, 0x90)).toBe(1);
    expect(hasSequence(b, [0x00, 0x90, 0x3c, 0x40])).toBe(true); // starts on beat 1
  });

  it("embeds the score title as track-name meta", () => {
    const b = bytes(buildMidiFile({ notes: [], title: "My Song" }));
    // ff 03 <len=7> "My Song"
    expect(hasSequence(b, [0xff, 0x03, 0x07, 0x4d, 0x79, 0x20, 0x53, 0x6f, 0x6e, 0x67])).toBe(true);
  });

  it("exports dotted rhythms at the correct tick lengths", () => {
    const b = bytes(buildMidiFile({ notes: [note("a", 60, "q.")] })); // 1.5 beats = 720
    expect(hasSequence(b, [0x90, 0x3c, 0x40])).toBe(true);
    // release delta 720 -> varLen(720): 0x85 0x50
    expect(hasSequence(b, [0x85, 0x50, 0x80, 0x3c, 0x40])).toBe(true);
  });
});
