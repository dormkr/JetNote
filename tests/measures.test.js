import { describe, expect, it } from "vitest";
import { beatsToValues, quantize, splitWithTies, fillWithRests } from "@/lib/measures";

const note = (id, midi, value) => ({ id, midi, value, kind: "note" });

describe("beatsToValues", () => {
  it("fills 4/4 as a whole note", () => {
    expect(beatsToValues(4, "4/4")).toEqual(["w"]);
  });
  it("prefers dotted quarter for 1.5 beats", () => {
    expect(beatsToValues(1.5, "4/4")).toEqual(["q."]);
  });
  it("fills 6/8 space with a dotted half", () => {
    expect(beatsToValues(3, "6/8")).toEqual(["h."]);
  });
  it("decomposes 5 beats as whole + quarter", () => {
    expect(beatsToValues(5, "4/4")).toEqual(["w", "q"]);
  });
});

describe("quantize", () => {
  it("maps exact beats to themselves", () => {
    expect(quantize(1, "4/4")).toBe("q");
    expect(quantize(2, "4/4")).toBe("h");
    expect(quantize(3, "6/8")).toBe("h.");
  });
});

describe("fillWithRests", () => {
  it("leaves full-capacity bars unchanged", () => {
    const bar = [note("a", 60, "w")];
    expect(fillWithRests(bar, "4/4")).toHaveLength(1);
  });
  it("fills a 2-beat gap with a rest", () => {
    const filled = fillWithRests([note("a", 60, "h")], "4/4");
    expect(filled.length).toBe(2);
    expect(filled[1].kind).toBe("rest");
    expect(filled[1].autoRest).toBe(true);
  });
});

describe("splitWithTies", () => {
  it("keeps whole-note bars intact", () => {
    const { measures, open } = splitWithTies([note("a", 60, "w"), note("b", 64, "q")], "4/4");
    expect(measures.length).toBe(2);
    expect(measures[0][0].id).toBe("a");
    expect(measures[0][0].tieNext).toBe(false);
    expect(open.length).toBe(1);
    expect(open[0].id).toBe("b");
  });
  it("creates tieNext/tiePrev on a barline split", () => {
    const { measures } = splitWithTies([note("a", 60, "h."), note("b", 62, "h")], "4/4");
    expect(measures.length).toBe(2);
    const lastOfBar0 = measures[0][measures[0].length - 1];
    expect(lastOfBar0.id).toBe("b");
    expect(lastOfBar0.tieNext).toBe(true);
    expect(measures[1][0].id).toBe("b-t");
    expect(measures[1][0].tiePrev).toBe(true);
  });
  it("every completed bar sums exactly to capacity", () => {
    const { measures } = splitWithTies(
      [
        note("a", 60, "q"),
        note("b", 62, "q"),
        note("c", 64, "h"),
        note("d", 65, "h"),
        note("e", 67, "q"),
      ],
      "4/4",
    );
    for (let i = 0; i < measures.length - 1; i++) {
      const sum = measures[i].reduce((s, n) => s + (n.value === "q" ? 1 : 2), 0);
      expect(sum).toBe(4);
    }
  });
});
