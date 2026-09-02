import { useEffect, useRef } from "react";
import {
  Renderer,
  Stave,
  StaveNote,
  Voice,
  Formatter,
  Accidental,
  Dot,
  Barline,
  Beam,
  StaveTie,
} from "vexflow";
import { beatsPerMeasure, timeSigParts } from "@/lib/music";
import { splitWithTies, fillWithRests } from "@/lib/measures";
import { resolveKey, spellMidi, resolveMeasureEngraving } from "@/lib/notation";

function splitDot(v) {
  if (v.endsWith(".")) {
    return { base: v.slice(0, -1), dotted: true };
  }
  return { base: v, dotted: false };
}

const SELECTED_COLOR = "#6366f1";
const GHOST_COLOR = "rgba(99,102,241,0.45)";

const COMPLETED_WIDTH = 240;
const OPEN_MIN_WIDTH = 240;
const OPEN_PER_NOTE = 70;
const STAVE_Y = 40;
const STAVE_HEIGHT = 240;
const HIT_TARGET_PADDING = 10;

const REST_KEY = "b/4";

/** Normalise legacy captured notes (midi -1) to first-class rests. */
function resolveRest(note) {
  return note.kind === "rest" || note.midi === -1 || note.midi == null;
}

export function ScoreCanvas({
  notes,
  clef,
  timeSig,
  keySig = "C major",
  selectedIds,
  onSelect,
  liveMidi,
}) {
  const containerRef = useRef(null);
  const noteHitMapRef = useRef([]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.innerHTML = "";
    noteHitMapRef.current = [];

    try {
      const { measures, open } = splitWithTies(notes, timeSig);

      const firstExtras = 80; // clef + key sig + time sig space on first stave
      const openWidth = Math.max(
        OPEN_MIN_WIDTH,
        (open.length + (liveMidi != null ? 1 : 0)) * OPEN_PER_NOTE + 40,
      );
      const totalWidth = firstExtras + measures.length * COMPLETED_WIDTH + openWidth + 20;

      const containerWidth = Math.max(el.clientWidth || 900, totalWidth);
      const renderer = new Renderer(el, Renderer.Backends.SVG);
      renderer.resize(containerWidth, STAVE_HEIGHT);
      const ctx = renderer.getContext();

      const [num, den] = timeSigParts(timeSig);
      const measureCapacity = beatsPerMeasure(timeSig);
      const keyInfo = resolveKey(keySig);

      let cursorX = 10;
      let isFirst = true;

      // Drawn note list per bar (in document order), used afterwards to draw
      // cross-barline ties once every bar's voice is laid out.
      const barRenders = [];

      measures.forEach((rawBar, idx) => {
        const bar = fillWithRests(rawBar, timeSig);
        const extras = isFirst ? firstExtras : 0;
        const width = COMPLETED_WIDTH + extras;
        const stave = new Stave(cursorX, STAVE_Y, width);
        if (isFirst) {
          stave.addClef(clef).addKeySignature(keyInfo.vex).addTimeSignature(timeSig);
        }
        stave.setContext(ctx).draw();

        const rendered = drawBarNotes(
          bar,
          ctx,
          stave,
          clef,
          num,
          den,
          keySig,
          selectedIds,
          noteHitMapRef.current,
          {
            measureIndex: idx,
            measureCapacity,
            includeTrailingRests: false,
            formatWidth: width - extras - 20,
          },
        );
        barRenders.push(rendered.vexList);

        cursorX += width;
        isFirst = false;
      });

      {
        const extras = isFirst ? firstExtras : 0;
        const width = openWidth + extras;
        const stave = new Stave(cursorX, STAVE_Y, width);
        if (isFirst) {
          stave.addClef(clef).addKeySignature(keyInfo.vex).addTimeSignature(timeSig);
        }
        stave.setEndBarType(Barline.type.NONE);
        stave.setContext(ctx).draw();

        const rendered = drawBarNotes(
          open,
          ctx,
          stave,
          clef,
          num,
          den,
          keySig,
          selectedIds,
          noteHitMapRef.current,
          {
            measureIndex: measures.length,
            measureCapacity,
            includeTrailingRests: false,
            formatWidth: width - extras - 30,
            ghostMidi: liveMidi ?? null,
          },
        );
        barRenders.push(rendered.vexList);
      }

      // Cross-barline ties. splitWithTies marks a note that overflows a bar
      // with tieNext (always the final note of its bar) and its continuation
      // with tiePrev (always the first note of the next bar). Draw after all
      // bars are laid out so both endpoints have final coordinates.
      for (let i = 0; i < barRenders.length - 1; i++) {
        const currentBar = barRenders[i];
        const nextBar = barRenders[i + 1];
        const left = currentBar[currentBar.length - 1];
        const right = nextBar[0];
        if (left && right && left.ref && right.ref && left.ref.tieNext && right.ref.tiePrev) {
          try {
            new StaveTie({ first_note: left.vex, last_note: right.vex }).setContext(ctx).draw();
          } catch {
            /* noop */
          }
        }
      }
    } catch (err) {
      console.error("[ScoreCanvas] render failed:", err);
      if (el) el.innerHTML = "";
    }
  }, [notes, clef, timeSig, keySig, selectedIds, liveMidi]);

  const handleClick = (e) => {
    const el = containerRef.current;
    if (!el) return;

    const svg = el.querySelector("svg");
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const width = svg.viewBox.baseVal.width || svg.width.baseVal.value || rect.width;
    const height = svg.viewBox.baseVal.height || svg.height.baseVal.value || rect.height;
    const x = ((e.clientX - rect.left) * width) / rect.width;
    const y = ((e.clientY - rect.top) * height) / rect.height;
    const hit = noteHitMapRef.current.find(
      (h) =>
        x >= h.x - HIT_TARGET_PADDING &&
        x <= h.x + h.w + HIT_TARGET_PADDING &&
        y >= h.y - HIT_TARGET_PADDING &&
        y <= h.y + h.h + HIT_TARGET_PADDING,
    );
    onSelect(hit ? hit.id : null, e.shiftKey);
  };

  return (
    <div
      ref={containerRef}
      onClick={handleClick}
      className="w-full overflow-x-auto rounded-lg bg-card p-2 cursor-pointer"
      style={{ minHeight: 260 }}
    />
  );
}

function drawBarNotes(bar, ctx, stave, clef, num, den, key, selectedIds, hitMap, opts) {
  const vexNotes = [];
  const refs = [];
  // Key-aware, octave-aware accidental memory resolved for the whole bar.
  const engraving = resolveMeasureEngraving(bar, key);

  for (const n of bar) {
    if (!n.value) continue;
    const { base, dotted } = splitDot(n.value);
    const isRest = resolveRest(n);

    let sn;
    if (isRest) {
      sn = new StaveNote({ clef, keys: [REST_KEY], duration: `${base}r` });
    } else {
      const spell = engraving.get(n.id) ?? spellMidi(n.midi, key);
      sn = new StaveNote({ clef, keys: [spell.vexKey], duration: base });
      if (spell.accidental) sn.addModifier(new Accidental(spell.accidental), 0);
    }

    if (dotted) Dot.buildAndAttach([sn], { all: true });
    if (selectedIds.includes(n.id)) {
      sn.setStyle({ fillStyle: SELECTED_COLOR, strokeStyle: SELECTED_COLOR });
    }
    vexNotes.push(sn);
    refs.push(n);
  }

  if (opts.ghostMidi != null && opts.ghostMidi >= 0) {
    const spell = spellMidi(opts.ghostMidi, key);
    const sn = new StaveNote({ clef, keys: [spell.vexKey], duration: "q" });
    if (spell.accidental) sn.addModifier(new Accidental(spell.accidental), 0);
    sn.setStyle({ fillStyle: GHOST_COLOR, strokeStyle: GHOST_COLOR });
    vexNotes.push(sn);
    refs.push(null);
  }

  if (vexNotes.length === 0) return { vexList: [] };

  const voice = new Voice({ num_beats: num, beat_value: den });
  voice.setStrict(false);
  voice.addTickables(vexNotes);
  new Formatter().joinVoices([voice]).format([voice], Math.max(60, opts.formatWidth));
  voice.draw(ctx, stave);

  // Beams: group consecutive eighth/sixteenth notes (not rests).
  let group = [];
  const flush = () => {
    if (group.length >= 2) {
      try {
        new Beam(group).setContext(ctx).draw();
      } catch {
        /* noop */
      }
    }
    group = [];
  };
  vexNotes.forEach((sn, i) => {
    const ref = refs[i];
    if (ref && !resolveRest(ref) && ["8", "16", "8.", "16."].includes(ref.value)) {
      group.push(sn);
    } else {
      flush();
    }
  });
  flush();

  vexNotes.forEach((sn, i) => {
    const ref = refs[i];
    if (!ref) return;
    try {
      const bb = sn.getBoundingBox();
      if (bb) hitMap.push({ id: ref.id, x: bb.getX(), y: bb.getY(), w: bb.getW(), h: bb.getH() });
    } catch {
      // ignore
    }
  });

  // Expose drawn notes so cross-barline ties can be drawn once layout is done.
  return { vexList: vexNotes.map((sn, i) => ({ vex: sn, ref: refs[i] })) };
}
