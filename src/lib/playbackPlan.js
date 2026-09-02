import { noteValueToBeats } from "./music";

/**
 * Pure playback scheduling planner.
 *
 * Turns the flat captured-note list into ordered events with absolute
 * start times measured in beats. Rests (kind "rest", or midi null/negative)
 * occupy time on the timeline but never produce a sounding event — the old
 * behaviour triggered a C-1 blip for every rest.
 *
 * Notes with no assigned rhythm (`value === null`) are skipped entirely and
 * do not advance the timeline, matching the historical behaviour.
 *
 * @param {Array<{value?: string|null, midi?: number|null, kind?: string}>} notes
 * @returns {{ events: Array<{midi:number, startBeats:number, durBeats:number}>,
 *             totalBeats: number }}
 */
export function planPlaybackEvents(notes) {
  const events = [];
  let cursor = 0;

  for (const n of notes) {
    if (!n.value) continue;
    const beats = noteValueToBeats(n.value);
    const isRest = n.kind === "rest" || n.midi === null || n.midi === undefined || n.midi < 0;
    if (!isRest) {
      events.push({ midi: Math.round(n.midi), startBeats: cursor, durBeats: beats });
    }
    cursor += beats;
  }

  return { events, totalBeats: cursor };
}
