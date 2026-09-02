import * as Tone from "tone";
import { midiToToneNote } from "./music";
import { planPlaybackEvents } from "./playbackPlan";

let synth = null;

function getSynth() {
  if (!synth) {
    synth = new Tone.PolySynth(Tone.Synth).toDestination();
  }
  return synth;
}

/**
 * Plays the captured sequence. Rests are silent but still occupy time;
 * notes without an assigned rhythm are skipped.
 * @returns {Promise<number>} duration of the sequence in seconds.
 */
export async function playScore(notes, bpm) {
  await Tone.start();
  Tone.getTransport().stop();
  Tone.getTransport().cancel();
  Tone.getTransport().bpm.value = bpm;
  const s = getSynth();

  const { events, totalBeats } = planPlaybackEvents(notes);
  const secPerBeat = 60 / bpm;

  for (const ev of events) {
    const dur = ev.durBeats * secPerBeat;
    s.triggerAttackRelease(midiToToneNote(ev.midi), dur, `+${ev.startBeats * secPerBeat}`);
  }

  return totalBeats * secPerBeat;
}

export function stopPlayback() {
  Tone.getTransport().stop();
  Tone.getTransport().cancel();
  if (synth) synth.releaseAll();
}
