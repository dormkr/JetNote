import { useCallback, useEffect, useRef, useState } from "react";
import { YIN } from "pitchfinder";
import { freqToMidi } from "@/lib/music";

const MIN_FREQ = 70;
const MAX_FREQ = 1100;
const RMS_THRESHOLD = 0.015;
const SMOOTHING_WINDOW = 7;
/** ~200ms stability window before committing a new pitch (~4 frames @ 46ms hop). */
const STABILITY_FRAMES = 4;
const FRAME_SIZE = 2048;

function median(values) {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function correctOctave(freq, reference) {
  if (!reference || reference <= 0) return freq;
  const ratio = freq / reference;
  if (ratio > 1.85 && ratio < 2.15) return freq / 2;
  if (ratio > 0.46 && ratio < 0.54) return freq * 2;
  return freq;
}

export function usePitchDetection({ onPitchCaptured, onLivePitch }) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState(null);
  const ctxRef = useRef(null);
  const streamRef = useRef(null);
  const processorRef = useRef(null);
  const sourceRef = useRef(null);

  const stop = useCallback(() => {
    try { processorRef.current?.disconnect(); } catch { /* noop */ }
    try { sourceRef.current?.disconnect(); } catch { /* noop */ }
    processorRef.current = null;
    sourceRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (ctxRef.current) {
      ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
    setRecording(false);
    onLivePitch?.(null, null);
  }, [onLivePitch]);

  const start = useCallback(async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          noiseSuppression: true,
          echoCancellation: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const ctx = new AudioContext();
      ctxRef.current = ctx;

      const source = ctx.createMediaStreamSource(stream);
      sourceRef.current = source;

      const processor = ctx.createScriptProcessor(FRAME_SIZE, 1, 1);
      processorRef.current = processor;

      const detector = YIN({
        sampleRate: ctx.sampleRate,
        threshold: 0.1,
        probabilityThreshold: 0.95,
      });

      const pitchHistory = [];
      let lastFreq = null;
      // Stability buffer: the last N detected MIDI values. We commit a new
      // pitch only when the dominant value across this buffer differs from
      // whatever we last emitted.
      const recentMidis = [];
      let lastEmittedMidi = null;

      setRecording(true);

      processor.onaudioprocess = (e) => {
        const buf = e.inputBuffer.getChannelData(0);

        let sumSq = 0;
        for (let i = 0; i < buf.length; i++) sumSq += buf[i] * buf[i];
        const rms = Math.sqrt(sumSq / buf.length);

        let detectedMidi = null;
        let liveFreq = null;

        if (rms > RMS_THRESHOLD) {
          const raw = detector(buf);
          if (raw && raw >= MIN_FREQ && raw <= MAX_FREQ) {
            const corrected = correctOctave(raw, lastFreq);
            pitchHistory.push(corrected);
            if (pitchHistory.length > SMOOTHING_WINDOW) pitchHistory.shift();
            const smoothed = median(pitchHistory);
            lastFreq = smoothed;
            detectedMidi = Math.round(freqToMidi(smoothed));
            liveFreq = smoothed;
          } else {
            pitchHistory.length = 0;
            lastFreq = null;
          }
        } else {
          pitchHistory.length = 0;
          lastFreq = null;
        }

        onLivePitch?.(detectedMidi, liveFreq);

        if (detectedMidi === null) {
          // Silence: don't drain the buffer immediately, but a sustained
          // gap should reset so the same pitch sung again counts as new.
          recentMidis.push(-1);
          if (recentMidis.length > STABILITY_FRAMES) recentMidis.shift();
          if (recentMidis.every((m) => m === -1)) {
            lastEmittedMidi = null;
          }
          return;
        }

        recentMidis.push(detectedMidi);
        if (recentMidis.length > STABILITY_FRAMES) recentMidis.shift();
        if (recentMidis.length < STABILITY_FRAMES) return;

        // Dominant (mode) of the recent buffer.
        const counts = new Map();
        for (const m of recentMidis) counts.set(m, (counts.get(m) ?? 0) + 1);
        let dominant = -1;
        let best = 0;
        for (const [m, c] of counts) {
          if (m !== -1 && c > best) { best = c; dominant = m; }
        }
        if (dominant === -1) return;
        // Require the dominant to actually be a majority of the buffer.
        if (best < Math.ceil(STABILITY_FRAMES * 0.75)) return;

        if (dominant !== lastEmittedMidi) {
          lastEmittedMidi = dominant;
          onPitchCaptured(dominant);
        }
      };

      source.connect(processor);
      const muted = ctx.createGain();
      muted.gain.value = 0;
      processor.connect(muted);
      muted.connect(ctx.destination);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Microphone access denied";
      setError(message);
      stop();
    }
  }, [onPitchCaptured, onLivePitch, stop]);

  useEffect(() => () => stop(), [stop]);

  return { recording, error, start, stop };
}
