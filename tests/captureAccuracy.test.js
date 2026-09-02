import { describe, expect, it } from "vitest";
import { analyzeFrame, createDetector, RMS_THRESHOLD } from "@/lib/analyzeFrame";
import { createPitchTracker } from "@/lib/pitchTracker";
import { freqToMidi } from "@/lib/music";

const SAMPLE_RATE = 48000;
const BPM = 80;
const SEC_PER_BEAT = 60 / BPM;
const FRAME_SIZE = 2048;
const HOP = 2048;

// 40-note melody spanning two full octaves (C3=48 .. C6=84).
const MELODY_MIDI = [
  48, 50, 52, 53, 55, 57, 59, 60, 60, 59, 57, 55, 53, 52, 50, 48, 48, 52, 55, 60, 67, 72, 76, 79,
  84, 79, 76, 72, 67, 62, 60, 57, 55, 57, 60, 62, 64, 65, 67, 69,
];

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function buildReference() {
  const totalSamples = Math.ceil(MELODY_MIDI.length * SEC_PER_BEAT * SAMPLE_RATE);
  const buffer = new Float32Array(totalSamples);
  MELODY_MIDI.forEach((midi, idx) => {
    const start = Math.floor(idx * SEC_PER_BEAT * SAMPLE_RATE);
    const len = Math.floor(SEC_PER_BEAT * SAMPLE_RATE * 0.9);
    for (let i = 0; i < len; i++) {
      const t = start + i;
      buffer[t] = 0.5 * Math.sin((2 * Math.PI * midiToFreq(midi) * t) / SAMPLE_RATE);
    }
  });
  return buffer;
}

function runPipeline(buffer) {
  const detector = createDetector(SAMPLE_RATE);
  const committed = [];
  const tracker = createPitchTracker({ onPitchCaptured: (m) => committed.push(m) });

  for (let offset = 0; offset + FRAME_SIZE <= buffer.length; offset += HOP) {
    const frame = buffer.slice(offset, offset + FRAME_SIZE);
    const sumSq = frame.reduce((s, v) => s + v * v, 0);
    const level = Math.sqrt(sumSq / frame.length);
    if (level < RMS_THRESHOLD) {
      tracker.push({ frequency: null, probability: 0, rms: level, silent: true });
      continue;
    }
    tracker.push(analyzeFrame(frame, detector, null));
  }
  return committed;
}

// Match each committed note to an expected note within a small index window.
// The 4-frame stability gate introduces a bounded lag on each note onset, so
// allowing +-2 index slack measures *pitch* accuracy rather than the lag
// artifact. Each expected note is consumed once, in order.
function accuracy(actual, expected) {
  if (actual.length === 0) return 0;
  let correct = 0;
  let expectedIdx = 0;
  for (let i = 0; i < actual.length; i++) {
    for (let slack = 0; slack <= 2 && expectedIdx + slack < expected.length; slack++) {
      if (actual[i] === expected[expectedIdx + slack]) {
        correct++;
        expectedIdx += slack + 1;
        break;
      }
    }
  }
  return correct / expected.length;
}

describe("capture accuracy harness (Constraint D)", () => {
  it("achieves >= 85% pitch accuracy on the 40-note reference melody", () => {
    const buffer = buildReference();
    const committed = runPipeline(buffer);
    const score = accuracy(committed, MELODY_MIDI);
    expect(score * 100).toBeGreaterThanOrEqual(85);
  }, 30000);

  it("reports committed sequence length within one note of ground truth", () => {
    const committed = runPipeline(buildReference());
    expect(Math.abs(committed.length - MELODY_MIDI.length)).toBeLessThanOrEqual(1);
  }, 30000);

  it("ground-truth melody covers two octaves", () => {
    const min = Math.min(...MELODY_MIDI);
    const max = Math.max(...MELODY_MIDI);
    expect(max - min).toBeGreaterThanOrEqual(24);
  });

  it("freqToMidi round-trips the melody to its ground truth", () => {
    MELODY_MIDI.forEach((midi) => {
      const back = Math.round(freqToMidi(midiToFreq(midi)));
      expect(back).toBe(midi);
    });
  });
});
