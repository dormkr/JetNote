import { describe, expect, it } from "vitest";
import { createPitchTracker, SILENCE_RESET_FRAMES } from "@/lib/pitchTracker";

function frame(freq, { probability = 0.8, rms = 0.1, silent = false } = {}) {
  return { frequency: silent ? null : freq, probability, rms, silent };
}
function silentFrame() {
  return frame(null, { probability: 0, rms: 0, silent: true });
}

describe("createPitchTracker", () => {
  it("commits a pitch after 4 dominant frames fill the gate", () => {
    const committed = [];
    const tracker = createPitchTracker({ onPitchCaptured: (m) => committed.push(m) });
    for (let i = 0; i < 4; i++) tracker.push(frame(440));
    expect(committed).toEqual([69]); // A4
  });

  it("does not commit before the gate fills", () => {
    const committed = [];
    const tracker = createPitchTracker({ onPitchCaptured: (m) => committed.push(m) });
    tracker.push(frame(440));
    tracker.push(frame(440));
    tracker.push(frame(440));
    expect(committed).toEqual([]);
  });

  it("requires a 75% majority — contested split does not commit", () => {
    const committed = [];
    const tracker = createPitchTracker({ onPitchCaptured: (m) => committed.push(m) });
    tracker.push(frame(440));
    tracker.push(frame(440));
    tracker.push(frame(440));
    tracker.push(frame(523.25));
    expect(committed).toEqual([69]);

    const tracker2 = createPitchTracker({ onPitchCaptured: (m) => committed.push(m) });
    tracker2.push(frame(523.25));
    tracker2.push(frame(440));
    tracker2.push(frame(523.25));
    tracker2.push(frame(440));
    expect(committed).toEqual([69]); // unchanged
  });

  it("re-captures a repeated pitch after silence resets it", () => {
    const committed = [];
    const tracker = createPitchTracker({ onPitchCaptured: (m) => committed.push(m) });
    for (let i = 0; i < 4; i++) tracker.push(frame(440));
    expect(committed).toEqual([69]);

    // Holding the same pitch does not re-commit.
    for (let i = 0; i < 8; i++) tracker.push(frame(440));
    expect(committed).toEqual([69]);

    // Silence resets the gate.
    for (let i = 0; i < SILENCE_RESET_FRAMES; i++) tracker.push(silentFrame());

    // Same pitch again is a NEW committed note.
    for (let i = 0; i < 4; i++) tracker.push(frame(440));
    expect(committed).toEqual([69, 69]);
  });

  it("emits live pitch, frequency, and confidence per frame", () => {
    const live = [];
    const conf = [];
    const tracker = createPitchTracker({
      onLivePitch: (m, f) => live.push([m, f]),
      onConfidence: (c) => conf.push(c),
    });
    tracker.push(frame(440, { probability: 0.9 }));
    tracker.push(silentFrame());

    expect(live[0][0]).toBe(69);
    expect(live[0][1]).toBeCloseTo(440, 0);
    expect(live[1][0]).toBeNull();
    expect(conf[0]).toBe(0.9);
    expect(conf[1]).toBe(0);
  });

  it("reports 0 confidence and null live pitch when silent", () => {
    const tracker = createPitchTracker();
    const result = tracker.push(silentFrame());
    expect(result.confidence).toBe(0);
    expect(result.liveMidi).toBeNull();
    expect(result.committed).toBeNull();
  });
});
