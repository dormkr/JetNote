import { useCallback, useEffect, useRef, useState } from "react";
import { createPitchTracker } from "@/lib/pitchTracker";
import yinWorkletUrl from "@/worklets/yin-processor.js?worker&url";

export function usePitchDetection({ onPitchCaptured, onLivePitch, onConfidence }) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState(null);

  const callbacksRef = useRef({ onPitchCaptured, onLivePitch, onConfidence });
  callbacksRef.current = { onPitchCaptured, onLivePitch, onConfidence };

  const ctxRef = useRef(null);
  const workletNodeRef = useRef(null);
  const sourceRef = useRef(null);
  const streamRef = useRef(null);
  const trackerRef = useRef(null);
  const lastConfidenceAtRef = useRef(0);

  const stop = useCallback(() => {
    try {
      workletNodeRef.current?.disconnect();
    } catch {
      /* noop */
    }
    try {
      sourceRef.current?.disconnect();
    } catch {
      /* noop */
    }
    workletNodeRef.current?.port?.close?.();
    workletNodeRef.current = null;
    sourceRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (ctxRef.current) {
      ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
    trackerRef.current = null;
    setRecording(false);
    callbacksRef.current.onLivePitch?.(null, null);
    callbacksRef.current.onConfidence?.(0);
  }, []);

  const start = useCallback(async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          noiseSuppression: false,
          echoCancellation: false,
          autoGainControl: false,
        },
      });
      streamRef.current = stream;
      const ctx = new AudioContext();
      ctxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      sourceRef.current = source;
      await ctx.audioWorklet.addModule(yinWorkletUrl);

      const node = new AudioWorkletNode(ctx, "yin-processor", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
      });
      workletNodeRef.current = node;

      trackerRef.current = createPitchTracker({
        onPitchCaptured: (midi) => callbacksRef.current.onPitchCaptured?.(midi),
        onLivePitch: (midi, freq) => callbacksRef.current.onLivePitch?.(midi, freq),
        onConfidence: (value) => {
          // The worklet posts every quantum; throttle to ~20fps for the meter.
          const now = performance.now();
          if (now - lastConfidenceAtRef.current >= 50 || value === 0) {
            lastConfidenceAtRef.current = now;
            callbacksRef.current.onConfidence?.(value);
          }
        },
      });

      node.port.onmessage = (e) => {
        trackerRef.current?.push(e.data);
      };

      const muted = ctx.createGain();
      muted.gain.value = 0;
      node.connect(muted);
      muted.connect(ctx.destination);
      source.connect(node);

      setRecording(true);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Microphone access denied";
      setError(message);
      stop();
    }
  }, [stop]);

  useEffect(() => () => stop(), [stop]);

  return { recording, error, start, stop };
}
