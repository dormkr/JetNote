/**
 * A captured pitch from the input pipeline. Rhythm is assigned by the user
 * after capture; until `value` is set, the note has no temporal info at all.
 */

/**
 * Renderable note for the engraved view. Derived from CapturedNote once a
 * value has been assigned. midi=-1 represents a rest used to pad measures.
 */

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function freqToMidi(freq) {
  return 12 * Math.log2(freq / 440) + 69;
}

export function midiToName(midi) {
  const n = Math.round(midi);
  const name = NOTE_NAMES[((n % 12) + 12) % 12];
  const octave = Math.floor(n / 12) - 1;
  return `${name}${octave}`;
}

/** VexFlow key string e.g. "c#/4" */
export function midiToVexKey(midi) {
  const n = Math.round(midi);
  const name = NOTE_NAMES[((n % 12) + 12) % 12].toLowerCase();
  const octave = Math.floor(n / 12) - 1;
  return `${name}/${octave}`;
}

export function midiToToneNote(midi) {
  const n = Math.round(midi);
  const name = NOTE_NAMES[((n % 12) + 12) % 12];
  const octave = Math.floor(n / 12) - 1;
  return `${name}${octave}`;
}

// Beats are expressed in quarter-note units.
const NOTE_VALUES = [
  { value: "w.", beats: 6 },
  { value: "w", beats: 4 },
  { value: "h.", beats: 3 },
  { value: "h", beats: 2 },
  { value: "q.", beats: 1.5 },
  { value: "q", beats: 1 },
  { value: "8.", beats: 0.75 },
  { value: "8", beats: 0.5 },
  { value: "16", beats: 0.25 },
];

export function noteValueToBeats(v) {
  return NOTE_VALUES.find((n) => n.value === v).beats;
}

/**
 * Decompose a number of beats into a sequence of standard note/rest values.
 * Greedy from largest to smallest. Used for padding measures with rests.
 */
export function beatsToValues(beats) {
  const out = [];
  let remaining = beats;
  const SIZES = [
    { value: "w", beats: 4 },
    { value: "h", beats: 2 },
    { value: "q", beats: 1 },
    { value: "8", beats: 0.5 },
    { value: "16", beats: 0.25 },
  ];
  while (remaining > 1e-6) {
    const found = SIZES.find((s) => s.beats <= remaining + 1e-6);
    if (!found) break;
    out.push(found.value);
    remaining -= found.beats;
  }
  return out;
}

/** Quarter-note equivalents per measure: (numerator / denominator) * 4. */
export function beatsPerMeasure(ts) {
  const [n, d] = timeSigParts(ts);
  return (n / d) * 4;
}

export function timeSigParts(ts) {
  const [n, d] = ts.split("/").map(Number);
  return [n, d];
}

/**
 * Group fully-assigned captured notes into measures by greedy capacity fill.
 * Returns null if any note has no rhythm assigned yet.
 *
 * Notes that don't fit into the remaining bar are pushed whole into the next
 * bar (no automatic ties yet — keeps the renderer simple).
 */
export function groupIntoMeasures(
  captured,
  timeSig
) {
  if (captured.some((n) => n.value === null)) return null;
  const cap = beatsPerMeasure(timeSig);
  const measures = [];
  let current = [];
  let used = 0;
  for (const n of captured) {
    const b = noteValueToBeats(n.value);
    if (used + b > cap + 1e-6 && current.length > 0) {
      measures.push(current);
      current = [];
      used = 0;
    }
    current.push(n);
    used += b;
  }
  if (current.length > 0) measures.push(current);
  return measures.length > 0 ? measures : [[]];
}

/**
 * Split captured notes into completed (full-capacity) bars and a trailing
 * in-progress bar. A bar is "completed" only when its beats equal
 * `beatsPerMeasure(timeSig)` within epsilon. Any partial trailing bar is
 * returned as `open`. Notes with unassigned rhythm are treated as 0 beats
 * and land in `open`.
 */
export function splitCompletedAndOpen(
  captured,
  timeSig
) {
  const cap = beatsPerMeasure(timeSig);
  const completed = [];
  let current = [];
  let used = 0;
  for (const n of captured) {
    const b = n.value ? noteValueToBeats(n.value) : 0;
    if (used + b > cap + 1e-6 && current.length > 0) {
      completed.push(current);
      current = [];
      used = 0;
    }
    current.push(n);
    used += b;
    if (Math.abs(used - cap) < 1e-6) {
      completed.push(current);
      current = [];
      used = 0;
    }
  }
  return { completed, open: current };
}

/**
 * Keep measure boundaries based on the duration slots that existed when a
 * pitch was captured. Editing a note's displayed rhythm therefore cannot
 * pull an unrelated later note into an earlier measure.
 */
export function splitIntoProvisionalMeasures(captured, timeSig) {
  const cap = beatsPerMeasure(timeSig);
  const completed = [];
  let current = [];
  let used = 0;

  for (const n of captured) {
    const slotBeats = n.slotBeats ?? (n.value ? noteValueToBeats(n.value) : 0);
    if (used + slotBeats > cap + 1e-6 && current.length > 0) {
      completed.push(current);
      current = [];
      used = 0;
    }
    current.push(n);
    used += slotBeats;
    if (Math.abs(used - cap) < 1e-6) {
      completed.push(current);
      current = [];
      used = 0;
    }
  }

  return { completed, open: current };
}
