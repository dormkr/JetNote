import { describe, expect, it } from "vitest";
import { spellMidi, resolveMeasureEngraving, letterSignature, keyAccidental } from "@/lib/notation";

const note = (id, midi, kind = "note") => ({ id, midi, kind });

describe("letterSignature", () => {
  it("maps key-signature accidentals onto their staff letters", () => {
    expect(letterSignature("C major").get("f")).toBeNull();
    expect(letterSignature("G major").get("f")).toBe("#");
    expect(letterSignature("G major").get("c")).toBeNull();
    expect(letterSignature("F major").get("b")).toBe("b");
    expect(letterSignature("D major").get("f")).toBe("#");
    expect(letterSignature("D major").get("c")).toBe("#");
  });
});

describe("spellMidi — diatonic spelling inside a key", () => {
  it("spells F# in G major as F with no printed accidental", () => {
    const s = spellMidi(66, "G major");
    expect(s.vexKey).toBe("f/4");
    expect(s.accidental).toBeNull();
    expect(s.sig).toBe("#");
  });

  it("spells Bb in F major as B with no printed accidental", () => {
    const s = spellMidi(70, "F major");
    expect(s.vexKey).toBe("b/4");
    expect(s.accidental).toBeNull();
  });

  it("spells a whole diatonic scale in C major with no accidentals", () => {
    const scale = [60, 62, 64, 65, 67, 69, 71, 72];
    for (const midi of scale) {
      expect(spellMidi(midi, "C major").accidental, `midi ${midi}`).toBeNull();
    }
  });

  it("keeps the derived octave so noteheads land on the right staff line", () => {
    expect(spellMidi(73, "C major").vexKey).toBe("c/5");
    expect(spellMidi(61, "C major").octave).toBe(4);
  });
});

describe("spellMidi — chromatic spelling", () => {
  it("prints a natural when the key already alters the letter (F natural in G major)", () => {
    const s = spellMidi(65, "G major");
    expect(s.vexKey).toBe("f/4");
    expect(s.accidental).toBe("n");
  });

  it("prints a natural for B natural in F major", () => {
    const s = spellMidi(71, "F major");
    expect(s.vexKey).toBe("b/4");
    expect(s.accidental).toBe("n");
  });

  it("prints a sharp for C# in C major (no contour hint, sharp-leaning)", () => {
    const s = spellMidi(61, "C major");
    expect(s.vexKey).toBe("c/4");
    expect(s.accidental).toBe("#");
  });

  it("prints a sharp for F# in C major", () => {
    expect(spellMidi(66, "C major").vexKey).toBe("f/4");
    expect(spellMidi(66, "C major").accidental).toBe("#");
  });

  it("leans flat in flat-signature keys", () => {
    const s = spellMidi(61, "F major"); // Db in a flat key, not C#
    expect(s.vexKey).toBe("d/4");
    expect(s.accidental).toBe("b");
  });

  it("uses melodic contour: approached from above spells flat", () => {
    const s = spellMidi(70, "C major", 72); // descending Bb
    expect(s.vexKey).toBe("b/4");
    expect(s.accidental).toBe("b");
  });

  it("uses melodic contour: approached from below spells sharp", () => {
    const s = spellMidi(70, "C major", 69); // ascending A#
    expect(s.vexKey).toBe("a/4");
    expect(s.accidental).toBe("#");
  });

  it("never produces double accidentals or octave-crossing wrappers", () => {
    // Exhaustive over a 2-octave chromatic sweep in hard keys: every spelling
    // is a plain letter with a single #/b/n glyph (or none).
    for (const key of ["C major", "C# major", "Cb major", "F# major", "Gb major"]) {
      for (let midi = 48; midi <= 84; midi++) {
        const s = spellMidi(midi, key);
        expect(["c", "d", "e", "f", "g", "a", "b"]).toContain(s.letter);
        expect([null, "#", "b", "n"]).toContain(s.accidental);
        expect(s.vexKey).toBe(`${s.letter}/${s.octave}`);
      }
    }
  });
});

describe("resolveMeasureEngraving — accidental memory inside a measure", () => {
  it("repeats the same diatonic pitch with no extra glyph", () => {
    const map = resolveMeasureEngraving([note("a", 66), note("b", 66)], "G major");
    expect(map.get("a").accidental).toBeNull();
    expect(map.get("b").accidental).toBeNull();
  });

  it("F# -> F natural -> F# prints nothing, a natural, then a re-asserting sharp", () => {
    const map = resolveMeasureEngraving([note("a", 66), note("b", 65), note("c", 66)], "G major");
    expect(map.get("a").accidental).toBeNull();
    expect(map.get("b").accidental).toBe("n");
    expect(map.get("c").accidental).toBe("#");
  });

  it("C -> C# -> C prints nothing, a sharp, then a natural", () => {
    const map = resolveMeasureEngraving([note("a", 60), note("b", 61), note("c", 60)], "C major");
    expect(map.get("a").accidental).toBeNull();
    expect(map.get("b").accidental).toBe("#");
    expect(map.get("c").accidental).toBe("n");
  });

  it("Bb -> B natural -> Bb re-asserts the key's flat", () => {
    const map = resolveMeasureEngraving([note("a", 70), note("b", 71), note("c", 70)], "F major");
    expect(map.get("a").accidental).toBeNull();
    expect(map.get("b").accidental).toBe("n");
    expect(map.get("c").accidental).toBe("b");
  });

  it("rests do not reset or update accidental memory", () => {
    const map = resolveMeasureEngraving(
      [note("a", 66), { id: "r", midi: null, value: "q", kind: "rest" }, note("b", 65)],
      "G major",
    );
    expect(map.get("a").accidental).toBeNull();
    expect(map.get("b").accidental).toBe("n");
  });

  it("keeps accidental memory per octave", () => {
    const map = resolveMeasureEngraving([note("a", 61), note("b", 72)], "C major");
    expect(map.get("a").accidental).toBe("#"); // C#4
    expect(map.get("b").accidental).toBeNull(); // C5 unaffected
  });

  it("skips legacy rest sentinels (midi -1)", () => {
    const map = resolveMeasureEngraving([note("a", 66), note("r", -1), note("b", 65)], "G major");
    expect(map.has("r")).toBe(false);
    expect(map.get("a").accidental).toBeNull();
    expect(map.get("b").accidental).toBe("n");
  });
});

describe("keyAccidental (legacy, frozen behaviour)", () => {
  it("still reports membership of the signature for compatibility", () => {
    expect(keyAccidental(66, "G major")).toBe("#");
    expect(keyAccidental(60, "G major")).toBeNull();
  });
});
