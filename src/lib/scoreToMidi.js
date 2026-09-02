import { encodeSMF, noteEvents, beatToTick, varLen } from "./midi-file";
import { noteValueToBeats } from "./music";

/**
 * Pure score → Standard MIDI File (format 1) builder.
 *
 * Consumes the flat captured-note list exactly as the editor stores it:
 *   - notes with an assigned rhythm become note-on/note-off pairs at their
 *     absolute beat position (PPQ 480);
 *   - rests (kind "rest", midi null/undefined or negative) occupy time but
 *     produce no events — this is how rests become silence in a DAW;
 *   - notes without a rhythm (`value === null`) are skipped entirely;
 *   - a long note that visually crosses a barline exports as one note of its
 *     full duration (the rendering layer's tie-stubs never reach this code).
 *
 * @param {{ notes: Array<{value?:string|null, midi?:number|null, kind?:string}>,
 *           bpm?: number, timeSig?: string, title?: string }} input
 * @returns {ArrayBuffer}
 */
export function buildMidiFile({ notes, bpm = 120, timeSig = "4/4", title = "" }) {
  const events = [];
  let cursorBeats = 0;

  for (const n of notes ?? []) {
    if (!n || !n.value) continue;
    const beats = noteValueToBeats(n.value);
    const isRest = n.kind === "rest" || n.midi === null || n.midi === undefined || n.midi < 0;

    if (!isRest) {
      events.push(
        ...noteEvents({
          midi: Math.round(n.midi),
          onTick: beatToTick(cursorBeats),
          durTicks: beatToTick(beats),
          velocity: 64,
        }),
      );
    }
    cursorBeats += beats;
  }

  // Conductor-style metadata lives in the track: title meta on the note track.
  const track = [];
  if (title) {
    const name = [...new TextEncoder().encode(title)];
    track.push({ tick: 0, status: 0xff, data: [0x03, ...varLen(name.length), ...name] });
  }
  track.push(...events);

  return encodeSMF({ tempoBpm: bpm, timeSig, tracks: [track] });
}
