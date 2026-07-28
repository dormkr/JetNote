import * as Tone from "tone";
import { midiToToneNote, noteValueToBeats } from "./music";

let synth = null;

function getSynth() {
  if (!synth) {
    synth = new Tone.PolySynth(Tone.Synth).toDestination();
  }
  return synth;
}

/** Plays the captured sequence. Notes without an assigned rhythm are skipped. */
export async function playScore(notes, bpm) {
  await Tone.start();
  Tone.getTransport().stop();
  Tone.getTransport().cancel();
  Tone.getTransport().bpm.value = bpm;
  const s = getSynth();

  const secPerBeat = 60 / bpm;
  let cursor = 0;
  for (const n of notes) {
    if (n.value === null) continue;
    const beats = noteValueToBeats(n.value);
    const dur = beats * secPerBeat;
    s.triggerAttackRelease(midiToToneNote(n.midi), dur, `+${cursor}`);
    cursor += dur;
  }
  return cursor;
}

export function stopPlayback() {
  Tone.getTransport().stop();
  Tone.getTransport().cancel();
  if (synth) synth.releaseAll();
}
