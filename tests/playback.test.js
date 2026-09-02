import { describe, expect, it } from "vitest";
import { planPlaybackEvents } from "@/lib/playbackPlan";

const note = (id, midi, value) => ({ id, midi, value, kind: "note" });
const rest = (id, value) => ({ id, midi: null, value, kind: "rest" });

describe("planPlaybackEvents", () => {
  it("schedules consecutive notes at cumulative beat offsets", () => {
    const { events, totalBeats } = planPlaybackEvents([
      note("a", 60, "q"),
      note("b", 62, "h"),
      note("c", 64, "q"),
    ]);
    expect(events).toEqual([
      { midi: 60, startBeats: 0, durBeats: 1 },
      { midi: 62, startBeats: 1, durBeats: 2 },
      { midi: 64, startBeats: 3, durBeats: 1 },
    ]);
    expect(totalBeats).toBe(4);
  });

  it("keeps rests silent while still occupying their time", () => {
    // Quarter, quarter-rest, quarter: the second note must start at beat 2
    // and no event may exist for the rest (previously a C-1 blip).
    const { events, totalBeats } = planPlaybackEvents([
      note("a", 60, "q"),
      rest("r", "q"),
      note("c", 62, "q"),
    ]);
    expect(events).toHaveLength(2);
    expect(events[1]).toEqual({ midi: 62, startBeats: 2, durBeats: 1 });
    expect(totalBeats).toBe(3);
  });

  it("treats legacy midi -1 sentinel notes as silent rests", () => {
    const { events, totalBeats } = planPlaybackEvents([
      note("a", 60, "q"),
      { id: "r", midi: -1, value: "q", kind: "note" },
    ]);
    expect(events).toHaveLength(1);
    expect(totalBeats).toBe(2);
  });

  it("skips notes without an assigned rhythm without advancing time", () => {
    const { events, totalBeats } = planPlaybackEvents([
      { id: "u", midi: 64, value: null },
      note("a", 60, "q"),
    ]);
    expect(events).toEqual([{ midi: 60, startBeats: 0, durBeats: 1 }]);
    expect(totalBeats).toBe(1);
  });

  it("returns an empty plan for an empty or all-rest sequence", () => {
    expect(planPlaybackEvents([]).events).toEqual([]);
    const { events, totalBeats } = planPlaybackEvents([rest("r", "w")]);
    expect(events).toEqual([]);
    expect(totalBeats).toBe(4);
  });
});
