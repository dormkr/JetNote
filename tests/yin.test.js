import { describe, expect, it } from "vitest";
import { YIN } from "@/lib/yin";
import { correctOctave } from "@/lib/octave";
import { analyzeFrame, createDetector, rms } from "@/lib/analyzeFrame";

const SAMPLE_RATE = 48000;
const FRAME_SIZE = 2048;

/** Build a synthetic mono frame of a sine wave at the given frequency. */
function sineFrame(freq, sampleRate = SAMPLE_RATE, size = FRAME_SIZE) {
  const buf = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    buf[i] = Math.sin((2 * Math.PI * freq * i) / sampleRate);
  }
  return buf;
}

describe("YIN pitch detection", () => {
  const detector = YIN({
    sampleRate: SAMPLE_RATE,
    threshold: 0.1,
    probabilityThreshold: 0.95,
  });

  it("detects 440 Hz (A4) within ±2 Hz", () => {
    const freq = detector(sineFrame(440));
    expect(freq).not.toBeNull();
    expect(Math.abs(freq - 440)).toBeLessThanOrEqual(2);
  });

  it("detects 261.63 Hz (middle C) within ±2 Hz", () => {
    const freq = detector(sineFrame(261.63));
    expect(freq).not.toBeNull();
    expect(Math.abs(freq - 261.63)).toBeLessThanOrEqual(2);
  });

  it("detects 880 Hz (A5) within ±2 Hz", () => {
    const freq = detector(sineFrame(880));
    expect(freq).not.toBeNull();
    expect(Math.abs(freq - 880)).toBeLessThanOrEqual(2);
  });

  it("returns null for silence (all zeros)", () => {
    const result = detector(new Float32Array(FRAME_SIZE));
    expect(result).toBeNull();
  });
});

describe("analyzeFrame — capture pipeline gate", () => {
  const pipelineDetector = createDetector(SAMPLE_RATE);

  it("rejects frames below the RMS threshold as silent", () => {
    const quiet = sineFrame(440);
    for (let i = 0; i < quiet.length; i++) quiet[i] *= 0.0005;
    expect(rms(quiet)).toBeLessThan(0.015);
    const result = analyzeFrame(quiet, pipelineDetector, null);
    expect(result.frequency).toBeNull();
    expect(result.silent).toBe(true);
  });

  it("accepts frames above the RMS threshold with a frequency", () => {
    const frame = sineFrame(440);
    expect(rms(frame)).toBeGreaterThan(0.015);
    const result = analyzeFrame(frame, pipelineDetector, null);
    expect(result.frequency).not.toBeNull();
    expect(Math.abs(result.frequency - 440)).toBeLessThanOrEqual(2);
  });

  it("applies octave correction against the reference frequency", () => {
    // Harmonic-locked detection: analyzeFrame(880, ref=440) should fold to 440
    const frame = sineFrame(880);
    const result = analyzeFrame(frame, pipelineDetector, 440);
    expect(Math.abs(result.frequency - 440)).toBeLessThanOrEqual(2);
  });

  it("reports a scalar confidence value 0..1", () => {
    const frame = sineFrame(440);
    const result = analyzeFrame(frame, pipelineDetector, null);
    expect(result.probability).toBeGreaterThan(0);
    expect(result.probability).toBeLessThanOrEqual(1);
  });
});

describe("correctOctave", () => {
  it("folds a doubled detection back down one octave", () => {
    expect(correctOctave(880, 440)).toBe(440);
  });

  it("folds a halved detection back up one octave", () => {
    expect(correctOctave(220, 440)).toBe(440);
  });

  it("leaves in-octave frequencies untouched", () => {
    expect(correctOctave(523.25, 440)).toBe(523.25);
  });

  it("returns the raw frequency when there is no reference yet", () => {
    expect(correctOctave(523.25, null)).toBe(523.25);
    expect(correctOctave(523.25, 0)).toBe(523.25);
  });
});
