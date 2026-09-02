import { freqToMidi } from "./music";

/**
 * Pitch tracker — pure stateful reducer for the capture stability gate.
 *
 * Consumes per-frame analysis results (`{ frequency, probability, rms, silent }`
 * from `analyzeFrame`) and produces:
 *   - `liveMidi` / `liveFreq`  — per-frame smoothed value for the UI
 *   - `confidence`             — 0..1 scalar for the confidence meter
 *   - `committed`              — a new pitched note id (midi int) when the
 *                                stability gate passes and the pitch differs
 *                                from the last committed one
 *
 * Replaces the inline logic that lived in usePitchDetection.js's
 * ScriptProcessor onaudioprocess handler, so it can be unit-tested and shared
 * between the main-thread message handler and the offline accuracy harness.
 *
 * Behaviour preserved from the original:
 *   - median smoothing over SMOOTHING_WINDOW frames
 *   - STABILITY_FRAMES window with a 75% dominant-majority commit gate
 *   - octave reference tracking via lastFreq (octave correction lives in
 *     analyzeFrame)
 *   - reset of the last-committed pitch after sustained silence
 *
 * Behaviour change mandated by the spec: the silence reset threshold is
 * SILENCE_RESET_FRAMES = 3 (was 4) so a repeated pitch after a ~150ms gap is
 * re-captured as a new note.
 */

export const SMOOTHING_WINDOW = 7;
export const STABILITY_FRAMES = 4;
export const SILENCE_RESET_FRAMES = 3;

export function median(values) {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Create a fresh tracker instance.
 *
 * @param {{ onPitchCaptured?: (midi:number)=>void, onLivePitch?: (midi:number|null, freq:number|null)=>void, onConfidence?: (value:number)=>void }} callbacks
 */
export function createPitchTracker({ onPitchCaptured, onLivePitch, onConfidence } = {}) {
  const pitchHistory = [];
  let lastFreq = null;
  const recentMidis = [];
  let lastEmittedMidi = null;

  return {
    /**
     * Push one frame analysis result through the tracker.
     *
     * @param {{ frequency: number|null, probability: number, rms: number, silent: boolean }} frame
     * @returns {{ liveMidi: number|null, liveFreq: number|null, confidence: number, committed: number|null }}
     */
    push(frame) {
      let detectedMidi = null;
      let liveFreq = null;
      let committed = null;

      // --- Smoothing + octave reference ---
      if (!frame.silent && frame.frequency != null) {
        pitchHistory.push(frame.frequency);
        if (pitchHistory.length > SMOOTHING_WINDOW) pitchHistory.shift();
        const smoothed = median(pitchHistory);
        lastFreq = smoothed;
        detectedMidi = Math.round(freqToMidi(smoothed));
        liveFreq = smoothed;
      } else {
        pitchHistory.length = 0;
        lastFreq = null;
      }

      // --- Stability gate ---
      if (detectedMidi === null) {
        recentMidis.push(-1);
        if (recentMidis.length > STABILITY_FRAMES) recentMidis.shift();
        // Reset after SILENCE_RESET_FRAMES *consecutive* silent frames so a
        // repeated pitch after a short gap is re-captured as a new note.
        if (recentMidis.slice(-SILENCE_RESET_FRAMES).every((m) => m === -1)) {
          lastEmittedMidi = null;
        }
      } else {
        recentMidis.push(detectedMidi);
        if (recentMidis.length > STABILITY_FRAMES) recentMidis.shift();

        if (recentMidis.length >= STABILITY_FRAMES) {
          const counts = new Map();
          for (const m of recentMidis) counts.set(m, (counts.get(m) ?? 0) + 1);
          let dominant = -1;
          let best = 0;
          for (const [m, c] of counts) {
            if (m !== -1 && c > best) {
              best = c;
              dominant = m;
            }
          }
          // Require the dominant to actually be a majority of the buffer.
          if (best >= Math.ceil(STABILITY_FRAMES * 0.75) && dominant !== lastEmittedMidi) {
            lastEmittedMidi = dominant;
            committed = dominant;
          }
        }
      }

      // --- Callbacks ---
      const liveMidi = detectedMidi;
      const confidence = frame.silent || frame.frequency == null ? 0 : frame.probability;
      if (committed !== null) onPitchCaptured?.(committed);
      onLivePitch?.(liveMidi, liveFreq);
      onConfidence?.(confidence);

      return { liveMidi, liveFreq, confidence, committed };
    },

    /** Current last committed pitch (used by tests and teardown sanity). */
    get lastCommitted() {
      return lastEmittedMidi;
    },
  };
}
