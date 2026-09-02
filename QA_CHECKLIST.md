# JetNote — Manual QA Checklist (prototype handover)

> Scope: verify the prototype is complete and correct *before/while* tuning pitch
> detection. Automated gates (unit tests, lint, build) cover DSP and logic; the
> items below need a real browser, microphone, or MIDI keyboard.
> Environment: `npm run dev` → http://localhost:3000 (desktop Chrome/Edge).

## 1. Capture flow (voice)
- [ ] Click **Record** → mic permission prompt appears; granting it shows a pulsing ● Recording badge.
- [ ] Sing a slow 4-note phrase at the set default rhythm → each pitch appears as a ghost note in the open trailing bar, then locks in as a real note.
- [ ] **Confidence meter** is green for a clear tone, red when silent, and does *not* turn green for loud unpitched noise (this is the DSP item you own).
- [ ] **Stop** ends capture, releases the mic, and the recording badge disappears.
- [ ] Denying mic permission shows a readable error, no crash.

## 2. Capture flow (MIDI)
- [ ] **Enable MIDI** shows the connected device badge.
- [ ] Pressing keys appends notes with the current default rhythm; repeated same pitch after release re-captures.
- [ ] While recording with the mic, **Enable MIDI is disabled**; starting Record with MIDI on switches MIDI off (no double capture).
- [ ] Sustain pedal / velocity behaviour is out of scope for the prototype (known).

## 3. Rhythm & bars
- [ ] Assign whole/half/quarter/eighth/16th to single notes and to a Shift-clicked **range**.
- [ ] Rhythm lock prevents overflowing a note's captured slot; un-locking allows it.
- [ ] Completed bars always sum to the time signature (4/4, 3/4, 6/8); the open trailing bar stays roomy.
- [ ] **Insert rest** adds a real rest at the current default rhythm.

## 4. Notation correctness (visual — needs eyes)
- [ ] A **note crossing a barline** (e.g. a half note starting on beat 3 of 4/4) renders as two noteheads **joined by a tie arc**.
- [ ] In **G major**, an F♯ has no accidental glyph; an F natural shows a ♮; a later F♯ in the same measure shows a ♯ again.
- [ ] In **C major**, a sung/pitched C♯ shows a ♯ (not a plain C).
- [ ] In **F major**, B♭ has no glyph and B natural shows ♮.
- [ ] Accidentals do not leak across barlines; octaves are independent within a measure.
- [ ] Dotted notes/rests display correctly and account for their beats.
- [ ] Change the key/clef/time signature via the toolbar → the score re-renders instantly.

## 5. Editing & undo
- [ ] Delete / Backspace removes the selection (single or range).
- [ ] ↑/↓ and the ▲/▼ buttons transpose the whole selection.
- [ ] **Ctrl/Cmd+Z** undoes note edits **and** parameter changes (BPM, clef, time signature, key) — including after changing a key by mistake.
- [ ] Redo (Ctrl/Cmd+Shift+Z) replays them; 50-step cap holds.
- [ ] Pitch-class change and rhythm assignment keep the expected octave/slots.

## 6. Playback
- [ ] Play sounds only the notes — **inserted rests are silent** and still hold their duration.
- [ ] Stop silences everything; changing BPM changes playback speed.
- [ ] Nothing plays for rests that auto-fill an empty bar's remainder (they're visual only).

## 7. Score management & persistence
- [ ] **New** creates a second score; switch between scores via the Score dropdown — each keeps its own notes and parameters.
- [ ] Title/Composer edits persist after a full page reload.
- [ ] Rename → switch → delete (with confirm) works; deleting the last score leaves a fresh blank one.
- [ ] Reload restores the most recently edited score.
- [ ] `createdAt` is not rewritten: two edits + reload keeps the original creation ordering intact.

## 8. Export
- [ ] **Export MIDI** downloads `<title>.mid`; open it in a DAW or MuseScore: pitches, durations, rests-as-gaps, tempo and time signature match the editor.
- [ ] Export is disabled until every note has an assigned rhythm.

## 9. Visual/graphics checks (known caveats — confirm no regression)
- [ ] After opening the app with a stored score, the canvas draws correctly (no blank score) — this exercises the new document-snapshot history refactor.
- [ ] Cross-barline tie arcs render (feature added in Step 1; logic is unit-tested, visuals need one glance).
- [ ] No console errors on load, record/stop, undo/redo, or score switching.

## 10. Regression (automated — run before shipping each change)
- [ ] `npm test` → 84 passing (incl. capture accuracy ≥85 % and capture regression gates).
- [ ] `npm run lint` → 0 errors (6 known `react-refresh` warnings).
- [ ] `npm run build` → succeeds.
- [ ] If you touch `usePitchDetection.js`, `useMidiInput.js`, or the AudioWorklet, re-run `tests/captureRegression.test.js` + `tests/captureAccuracy.test.js` before finishing (Constraint A).

---
*Known non-goals for this prototype:* CREPE/TF.js, count-in metronome, velocity→dynamics,
sustain pedal, soundfont playback, MusicXML/PDF export, mobile, dark-mode toggle, cloud.
