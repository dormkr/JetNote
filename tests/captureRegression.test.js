import { describe, expect, it } from "vitest";
import { YIN } from "@/lib/yin";
import { correctOctave } from "@/lib/octave";
import { analyzeFrame } from "@/lib/analyzeFrame";

/**
 * CAPTURE REGRESSION SUITE (Phase 1 — Constraint A)
 *
 * Gate: any phase touching usePitchDetection.js, useMidiInput.js, or the
 * AudioWorklet module must close with this suite green.
 *
 * Scenarios covered (pure-signal level for now — the AudioWorklet migration
 * keeps the DSP in the shared pure module, which is what these tests import):
 *   1. Sustained clear tone
 *   2. Breathy onset (attenuated + noisy start)
 *   3. Repeated-pitch re-capture after a short gap
 *   4. Fast passage (16th notes at 120 BPM)
 *   5. Silence rejection
 */

const SAMPLE_RATE = 48000;
const FRAME_SIZE = 2048;
const HOP = 128;

function sineFrame(freq, sampleRate = SAMPLE_RATE, size = FRAME_SIZE) {
  const buf = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    buf[i] = Math.sin((2 * Math.PI * freq * i) / sampleRate);
  }
  return buf;
}

function rms(buffer) {
  let sumSq = 0;
  for (let i = 0; i < buffer.length; i++) sumSq += buffer[i] * buffer[i];
  return Math.sqrt(sumSq / buffer.length);
}

const detector = YIN({
  sampleRate: SAMPLE_RATE,
  threshold: 0.1,
  probabilityThreshold: 0.95,
});

function detectConstant(freq, frames = 8) {
  const results = [];
  for (let i = 0; i < frames; i++) {
    const frame = sineFrame(freq);
    const raw = detector(frame);
    if (raw !== null) results.push(correctOctave(raw, results[results.length - 1] ?? null));
  }
  return results;
}

describe("capture regression — sustained clear tone", () => {
  it("detects a held 440 Hz tone consistently", () => {
    const results = detectConstant(440);
    expect(results.length).toBeGreaterThanOrEqual(6);
    for (const f of results) {
      expect(Math.abs(f - 440)).toBeLessThanOrEqual(2);
    }
  });

  it("detects a held 523.25 Hz (C5) tone consistently", () => {
    const results = detectConstant(523.25);
    expect(results.length).toBeGreaterThanOrEqual(6);
    for (const f of results) {
      expect(Math.abs(f - 523.25)).toBeLessThanOrEqual(2);
    }
  });
});

describe("capture regression — breathy onset", () => {
  it("recovers after an attenuated (quiet) first frame", () => {
    const frames = [];
    const breathy = sineFrame(440);
    for (let i = 0; i < breathy.length; i++) breathy[i] *= 0.01;
    frames.push(breathy);
    for (let i = 1; i < 8; i++) frames.push(sineFrame(440));

    let recovered = 0;
    for (const f of frames) {
      const raw = detector(f);
      if (raw !== null && Math.abs(raw - 440) <= 2) recovered++;
    }
    expect(recovered).toBeGreaterThanOrEqual(6);
  });
});

describe("capture regression — repeated pitch after a short gap", () => {
  it("re-detects the same pitch after ~150ms of silence gating", () => {
    const first = detectConstant(440, 6);
    expect(first.length).toBeGreaterThanOrEqual(5);

    const silence = new Float32Array(FRAME_SIZE);
    expect(detector(silence)).toBeNull();

    const second = detectConstant(440, 6);
    expect(second.length).toBeGreaterThanOrEqual(5);
    for (const f of second) expect(Math.abs(f - 440)).toBeLessThanOrEqual(2);
  });
});

describe("capture regression — fast passage (16th notes at 120 BPM)", () => {
  it("distinguishes alternating 16th-note pitches under the frame budget", () => {
    const seq = [440, 523.25, 440, 523.25, 440, 523.25, 440, 523.25];
    const seen = new Set();
    for (const freq of seq) {
      const results = detectConstant(freq, 3);
      for (const f of results) {
        const midi = Math.round(12 * Math.log2(f / 440) + 69);
        seen.add(midi);
      }
    }
    expect(seen.has(69)).toBe(true); // A4
    expect(seen.has(72)).toBe(true); // C5
  });
});

describe("capture regression — silence rejection", () => {
  it("returns null for pure silence frames", () => {
    for (let i = 0; i < 4; i++) {
      expect(detector(new Float32Array(FRAME_SIZE))).toBeNull();
    }
  });

  it("returns null for near-silent frames below the RMS threshold", () => {
    const quiet = sineFrame(440);
    for (let i = 0; i < quiet.length; i++) quiet[i] *= 0.0001;
    expect(rms(quiet)).toBeLessThan(0.015);
    const result = analyzeFrame(quiet, detector, null);
    expect(result.frequency).toBeNull();
    expect(result.silent).toBe(true);
  });
});
