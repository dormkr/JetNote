import { useEffect, useRef, useState } from "react";

export function useMidiInput({ enabled, onPitchCaptured, onLivePitch }) {
  const [connected, setConnected] = useState(false);
  const [deviceName, setDeviceName] = useState(null);
  const [error, setError] = useState(null);
  const lastEmittedRef = useRef(null);
  const activeRef = useRef(new Set());

  useEffect(() => {
    if (!enabled) return;
    if (typeof navigator === "undefined" || !("requestMIDIAccess" in navigator)) {
      setError("Web MIDI not supported in this browser");
      return;
    }
    let access = null;
    let cancelled = false;

    const handle = (event) => {
      if (!event.data) return;
      const [command, note, velocity] = event.data;
      const status = command & 0xf0;
      if (status === 0x90 && velocity > 0) {
        activeRef.current.add(note);
        onLivePitch?.(note);
        if (note !== lastEmittedRef.current) {
          lastEmittedRef.current = note;
          onPitchCaptured(note);
        }
      } else if (status === 0x80 || (status === 0x90 && velocity === 0)) {
        activeRef.current.delete(note);
        if (activeRef.current.size === 0) {
          onLivePitch?.(null);
          lastEmittedRef.current = null;
        }
      }
    };

    const attach = (a) => {
      let any = false;
      let name = null;
      a.inputs.forEach((input) => {
        any = true;
        name = input.name ?? "MIDI Device";
        input.onmidimessage = handle;
      });
      setConnected(any);
      setDeviceName(name);
    };

    navigator
      .requestMIDIAccess()
      .then((a) => {
        if (cancelled) return;
        access = a;
        attach(a);
        a.onstatechange = () => attach(a);
      })
      .catch((e) => {
        const msg = e instanceof Error ? e.message : "MIDI access denied";
        setError(msg);
      });

    return () => {
      cancelled = true;
      if (access) {
        access.inputs.forEach((i) => (i.onmidimessage = null));
        access.onstatechange = null;
      }
      setConnected(false);
    };
  }, [enabled, onPitchCaptured, onLivePitch]);

  return { connected, deviceName, error };
}
