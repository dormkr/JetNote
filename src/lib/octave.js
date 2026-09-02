/**
 * Octave correction for the pitch pipeline.
 *
 * A pitch detector sometimes returns an octave above or below the true
 * fundamental (harmonic/sub-harmonic lock). Given the last committed
 * frequency as a reference, fold detections that sit ~exactly one octave
 * away back onto the reference octave.
 *
 * Pure function — no DOM or browser API dependencies, safe for unit tests.
 */

export function correctOctave(freq, reference) {
  if (!reference || reference <= 0) return freq;
  const ratio = freq / reference;
  if (ratio > 1.85 && ratio < 2.15) return freq / 2;
  if (ratio > 0.46 && ratio < 0.54) return freq * 2;
  return freq;
}
