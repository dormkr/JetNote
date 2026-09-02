/**
 * Notation model helpers — key signatures, spelling and accidental engraving.
 * Pure module — no DOM deps.
 *
 * `spellMidi` maps a MIDI note to a staff letter/spelling inside a key and
 * `resolveMeasureEngraving` applies measure-local accidental memory
 * (octave-aware) the way an engraver would.
 */

export const NOTE_VALUE_OPTIONS = [
  { value: "w", label: "Whole" },
  { value: "h.", label: "Dotted half" },
  { value: "h", label: "Half" },
  { value: "q.", label: "Dotted quarter" },
  { value: "q", label: "Quarter" },
  { value: "8.", label: "Dotted eighth" },
  { value: "8", label: "Eighth" },
  { value: "16", label: "Sixteenth" },
  { value: "32", label: "Thirty-second" },
];

// Keys: [label, vex, '#'|'b'|null, sharpPcs[], flatPcs[]]
const KEYS = [
  ["C major", "C", null],
  ["G major", "G", "#", [6]],
  ["D major", "D", "#", [6, 1]],
  ["A major", "A", "#", [6, 1, 8]],
  ["E major", "E", "#", [6, 1, 8, 3]],
  ["B major", "B", "#", [6, 1, 8, 3, 10]],
  ["F# major", "F#", "#", [6, 1, 8, 3, 10, 5]],
  ["C# major", "C#", "#", [6, 1, 8, 3, 10, 5, 0]],
  ["F major", "F", "b", null, [11]],
  ["Bb major", "Bb", "b", null, [11, 6]],
  ["Eb major", "Eb", "b", null, [11, 6, 1]],
  ["Ab major", "Ab", "b", null, [11, 6, 1, 8]],
  ["Db major", "Db", "b", null, [11, 6, 1, 8, 3]],
  ["Gb major", "Gb", "b", null, [11, 6, 1, 8, 3, 10]],
  ["Cb major", "Cb", "b", null, [11, 6, 1, 8, 3, 10, 5]],
  ["A minor", "Am", null],
  ["E minor", "Em", "#", [6]],
  ["B minor", "Bm", "#", [6, 1]],
  ["F# minor", "F#m", "#", [6, 1, 8]],
  ["C# minor", "C#m", "#", [6, 1, 8, 3]],
  ["G# minor", "G#m", "#", [6, 1, 8, 3, 10]],
  ["D# minor", "D#m", "#", [6, 1, 8, 3, 10, 5]],
  ["A# minor", "A#m", "#", [6, 1, 8, 3, 10, 5, 0]],
  ["D minor", "Dm", "b", null, [11]],
  ["G minor", "Gm", "b", null, [11, 6]],
  ["C minor", "Cm", "b", null, [11, 6, 1]],
  ["F minor", "Fm", "b", null, [11, 6, 1, 8]],
  ["Bb minor", "Bbm", "b", null, [11, 6, 1, 8, 3]],
  ["Eb minor", "Ebm", "b", null, [11, 6, 1, 8, 3, 10]],
  ["Ab minor", "Abm", "b", null, [11, 6, 1, 8, 3, 10, 5]],
];

export const KEY_SIGNATURES = KEYS.map(([label, vex, accidental, sharps, flats]) => ({
  label,
  vex,
  accidental,
  sharps: sharps ?? [],
  flats: flats ?? [],
}));

export function resolveKey(label) {
  return KEY_SIGNATURES.find((k) => k.label === label) ?? KEY_SIGNATURES[0];
}

/**
 * Legacy helper — DANGER: returns an accidental for pitch classes that are
 * already IN the key signature, and nothing for true chromatic notes.
 * Superseded by spellMidi / resolveMeasureEngraving. Kept only until all
 * callers migrate; do not use in new rendering code.
 */
export function keyAccidental(midi, keyLabel) {
  if (midi == null || midi < 0) return null;
  const pc = ((midi % 12) + 12) % 12;
  const { sharps, flats } = resolveKey(keyLabel);
  if (sharps.includes(pc)) return "#";
  if (flats.includes(pc)) return "b";
  return null;
}

// ---------------------------------------------------------------------------
// Spelling & accidental engraving (key-aware, octave-aware)
// ---------------------------------------------------------------------------

/** Natural-letter pitch classes (staff positions are fixed to these letters). */
const NATURAL_LETTERS = [
  { letter: "c", pc: 0 },
  { letter: "d", pc: 2 },
  { letter: "e", pc: 4 },
  { letter: "f", pc: 5 },
  { letter: "g", pc: 7 },
  { letter: "a", pc: 9 },
  { letter: "b", pc: 11 },
];

// Circle-of-fifths letter order — the i-th accidental in a key's pcs list
// belongs to the i-th letter of this order (sharps: F C G D A E B).
const SHARP_ORDER = ["f", "c", "g", "d", "a", "e", "b"];
const FLAT_ORDER = ["b", "e", "a", "d", "g", "c", "f"];

/**
 * Per-letter signature accidental for a key, e.g. G major -> { f: "#" },
 * F major -> { b: "b" }, C major -> all null.
 * @returns {Map<string, "#"|"b"|null>}
 */
export function letterSignature(keyLabel) {
  const key = resolveKey(keyLabel);
  const sig = new Map(NATURAL_LETTERS.map(({ letter }) => [letter, null]));
  key.sharps.forEach((pc, i) => {
    const letter = SHARP_ORDER[i];
    if (letter) sig.set(letter, "#");
  });
  key.flats.forEach((pc, i) => {
    const letter = FLAT_ORDER[i];
    if (letter) sig.set(letter, "b");
  });
  return sig;
}

/**
 * Spell a MIDI note inside a key.
 *
 * Returns the staff letter (plain VexFlow key, e.g. "f/4") plus the
 * accidental glyph that must be DRAWN if this is the note's first appearance
 * in a measure:
 *   - null          — diatonic in this key (the key signature implies it)
 *   - "#" | "b"     — chromatic alteration of an unaltered letter
 *   - "n"           — a natural cancelling a letter altered by the key sig
 *                     (e.g. F natural in G major)
 *
 * Enharmonic direction is resolved with a melodic-contour hint: a chromatic
 * pitch approached from above spells flat (Bb after B), from below spells
 * sharp (C# after C). Without a hint, flat-signature keys lean flat and all
 * other keys lean sharp. Octave is derived from the MIDI value so the
 * notehead sits on the correct staff line.
 *
 * @param {number} midi
 * @param {string} keyLabel
 * @param {number|null} [prevMidi] previous sounding pitch, for contour hints
 * @returns {{ vexKey: string, letter: string, octave: number,
 *             accidental: "#"|"b"|"n"|null, sig: "#"|"b"|null }}
 */
export function spellMidi(midi, keyLabel, prevMidi) {
  const n = Math.round(midi);
  const pc = ((n % 12) + 12) % 12;
  const octave = Math.floor(n / 12) - 1;
  const key = resolveKey(keyLabel);
  const sig = letterSignature(keyLabel);

  let best = null;
  let bestScore = Infinity;
  let flatCandidate = null;
  let sharpCandidate = null;

  for (const { letter, pc: naturalPc } of NATURAL_LETTERS) {
    const sigAcc = sig.get(letter);
    const sigVal = sigAcc === "#" ? 1 : sigAcc === "b" ? -1 : 0;
    // Pitch class this letter SOUNDS as in this key (key signature applied).
    const keyPc = naturalPc + sigVal;
    let diff = pc - keyPc;
    if (diff > 6) diff -= 12;
    else if (diff < -6) diff += 12;
    // Only single-accidental spellings (no double sharps/flats) and no
    // octave-crossing wrappers (no B#/Cb — the octave is fixed by MIDI).
    if (diff < -1 || diff > 1) continue;

    // Letter proximity dominates; accidental count only breaks ties.
    const score = Math.abs(naturalPc - pc) * 2 + Math.abs(diff);
    if (score < bestScore) {
      bestScore = score;
      best = { letter, octave, diff, sigAcc };
      // Keep the winning spelling as its side's candidate so an equally good
      // enharmonic partner (flat vs sharp) can be found for the tie-break.
      flatCandidate = diff < 0 ? best : null;
      sharpCandidate = diff > 0 ? best : null;
    } else if (score === bestScore) {
      if (diff === 0) best = { letter, octave, diff, sigAcc };
      else if (diff < 0) flatCandidate = { letter, octave, diff, sigAcc };
      else sharpCandidate = { letter, octave, diff, sigAcc };
    }
  }

  if (!best) {
    // Unreachable for normal input; fall back to the closest natural letter
    // with no printed accidental.
    const nearest = NATURAL_LETTERS.reduce((a, b) =>
      Math.abs(b.pc - pc) < Math.abs(a.pc - pc) ? b : a,
    );
    return {
      vexKey: `${nearest.letter}/${octave}`,
      letter: nearest.letter,
      octave,
      accidental: null,
      sig: sig.get(nearest.letter) ?? null,
    };
  }

  // Tie-break between enharmonic spellings when both are plausible.
  if (best.diff !== 0 && flatCandidate && sharpCandidate) {
    const prevN = prevMidi == null ? null : Math.round(prevMidi);
    let direction = 0;
    if (prevN === null) {
      direction = key.accidental === "b" ? -1 : 1;
    } else if (prevN !== n) {
      direction = prevN > n ? -1 : 1; // approached from above -> flat
    }
    if (direction < 0) best = flatCandidate;
    else if (direction > 0) best = sharpCandidate;
  }

  let accidental = null;
  if (best.diff !== 0) {
    // A letter already altered by the key signature can only move one step
    // away as a natural; an unaltered letter moves to # or b.
    accidental = best.sigAcc ? "n" : best.diff > 0 ? "#" : "b";
  }
  return {
    vexKey: `${best.letter}/${best.octave}`,
    letter: best.letter,
    octave: best.octave,
    accidental,
    sig: best.sigAcc,
  };
}

/**
 * Resolve which accidental glyph each note in a measure actually needs,
 * applying standard engraving memory within the measure:
 *   - the same staff position sounding the same pitch needs no glyph;
 *   - a changed pitch on the same staff position prints the spelling sign,
 *     or the key signature's sign when returning to the key pitch
 *     (e.g. after F natural in G major, a later F# prints a sharp);
 *   - rests never update the memory;
 *   - octaves are independent (memory key includes letter + octave);
 *   - enharmonic spelling follows melodic contour through the bar.
 *
 * @param {Array<{id?:string, midi?:number|null, kind?:string}>} notes
 * @param {string} keyLabel
 * @returns {Map<string, {vexKey:string, letter:string, octave:number,
 *                        accidental:"#"|"b"|"n"|null}>}
 */
export function resolveMeasureEngraving(notes, keyLabel) {
  const out = new Map();
  const memory = new Map(); // `${letter}${octave}` -> sounding midi in force
  let lastSoundingMidi = null;

  for (const n of notes) {
    if (!n || !n.id || n.kind === "rest" || n.midi == null || n.midi < 0) continue;
    const midi = Math.round(n.midi);
    const spell = spellMidi(midi, keyLabel, lastSoundingMidi);
    const memKey = `${spell.letter}${spell.octave}`;
    const prev = memory.get(memKey);

    let accidental = null;
    if (prev === undefined) {
      accidental = spell.accidental;
    } else if (prev !== midi) {
      // Same staff position, different sounding pitch this measure.
      accidental =
        spell.accidental === null ? (spell.sig === null ? "n" : spell.sig) : spell.accidental;
    }

    memory.set(memKey, midi);
    lastSoundingMidi = midi;
    out.set(n.id, {
      vexKey: spell.vexKey,
      letter: spell.letter,
      octave: spell.octave,
      accidental,
    });
  }
  return out;
}
