import { YIN } from "./yin";
import { correctOctave } from "./octave";

/**
 * Frame-level pitch analysis — the pure composition of the capture pipeline.
 *
 * This is the shared brains between the AudioWorklet, the main-thread message
 * handler, and the unit/regression test harness. It has zero DOM or Web Audio
 * dependencies, so it can run anywhere a Float32Array exists.
 *
 *   - RMS gate: reject frames below RMS_THRESHOLD as silence
 *   - YIN frequency estimate with probability gate
 *   - Band limit: only accept fundamentals within [MIN_FREQ, MAX_FREQ]
 *   - Octave correction against the last committed frequency
 */

export const MIN_FREQ = 70;
export const MAX_FREQ = 1100;
export const RMS_THRESHOLD = 0.015;

export const DETECTOR_DEFAULTS = {
  threshold: 0.1,
  probabilityThreshold: 0.95,
};

export function rms(buffer) {
  let sumSq = 0;
  for (let i = 0; i < buffer.length; i++) sumSq += buffer[i] * buffer[i];
  return Math.sqrt(sumSq / buffer.length);
}

export function createDetector(sampleRate, opts = {}) {
  return YIN({
    sampleRate,
    threshold: opts.threshold ?? DETECTOR_DEFAULTS.threshold,
    probabilityThreshold: opts.probabilityThreshold ?? DETECTOR_DEFAULTS.probabilityThreshold,
  });
}

/**
 * Analyze a single frame of audio.
 *
 * @param {Float32Array} buffer       Input frame (e.g. 2048 samples).
 * @param {(buf: Float32Array) => number|null} detector  YIN-style pure detector.
 * @param {number|null} lastFreq      Last committed smoothed frequency (for octave correction).
 * @returns {{ frequency: number|null, probability: number, rms: number, silent: boolean }}
 */
export function analyzeFrame(buffer, detector, lastFreq) {
  const level = rms(buffer);
  if (level < RMS_THRESHOLD) {
    return { frequency: null, probability: 0, rms: level, silent: true };
  }

  const raw = detector(buffer);
  if (raw === null) {
    return { frequency: null, probability: 0, rms: level, silent: false };
  }
  if (raw < MIN_FREQ || raw > MAX_FREQ) {
    return { frequency: null, probability: 0, rms: level, silent: false };
  }

  const corrected = correctOctave(raw, lastFreq);

  // Signal-strength confidence: ramps from ~0.55 (amber) at the RMS gate
  // toward 1.0 (green) as input level grows. Silence is 0 (red).
  const probability = Math.max(0, Math.min(1, 1 - Math.exp(-(level / RMS_THRESHOLD) * 0.8)));

  return { frequency: corrected, probability, rms: level, silent: false };
}
