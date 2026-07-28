import { useEffect, useRef } from "react";
import { Renderer, Stave, StaveNote, Voice, Formatter, Accidental, Dot, Barline } from "vexflow";
import {
  midiToVexKey,
  noteValueToBeats,
  beatsPerMeasure,
  timeSigParts,
  splitIntoProvisionalMeasures,
} from "@/lib/music";

function accidentalFromKey(key) {
  const pitch = key.split("/")[0];
  if (pitch.includes("#")) return "#";
  if (pitch.length > 1 && pitch[1] === "b") return "b";
  return null;
}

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

export function ScoreCanvas({ notes, clef, timeSig, selectedIds, onSelect, liveMidi }) {
  const containerRef = useRef(null);
  const noteHitMapRef = useRef([]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.innerHTML = "";
    noteHitMapRef.current = [];

    try {
      const { completed, open } = splitIntoProvisionalMeasures(notes, timeSig);

      // Compute total stave width
      const firstExtras = 60; // clef + time sig space on first stave
      const openWidth = Math.max(
        OPEN_MIN_WIDTH,
        (open.length + (liveMidi != null ? 1 : 0)) * OPEN_PER_NOTE + 40
      );
      const totalWidth =
        firstExtras +
        completed.length * COMPLETED_WIDTH +
        openWidth +
        20;

      const containerWidth = Math.max(el.clientWidth || 900, totalWidth);
      const renderer = new Renderer(el, Renderer.Backends.SVG);
      renderer.resize(containerWidth, STAVE_HEIGHT);
      const ctx = renderer.getContext();

      const [num, den] = timeSigParts(timeSig);
      const measureCapacity = beatsPerMeasure(timeSig);

      let cursorX = 10;
      let isFirst = true;

      // Completed bars
      completed.forEach((bar, idx) => {
        const extras = isFirst ? firstExtras : 0;
        const width = COMPLETED_WIDTH + extras;
        const stave = new Stave(cursorX, STAVE_Y, width);
        if (isFirst) {
          stave.addClef(clef).addTimeSignature(timeSig);
        }
        stave.setContext(ctx).draw();

        drawBarNotes(bar, ctx, stave, clef, num, den, selectedIds, noteHitMapRef.current, {
          measureIndex: idx,
          measureCapacity,
          includeTrailingRests: false,
          formatWidth: width - extras - 20,
        });

        cursorX += width;
        isFirst = false;
      });

      // Open (in-progress) bar — always render one, even if empty
      {
        const extras = isFirst ? firstExtras : 0;
        const width = openWidth + extras;
        const stave = new Stave(cursorX, STAVE_Y, width);
        if (isFirst) {
          stave.addClef(clef).addTimeSignature(timeSig);
        }
        stave.setEndBarType(Barline.type.NONE);
        stave.setContext(ctx).draw();

        drawBarNotes(open, ctx, stave, clef, num, den, selectedIds, noteHitMapRef.current, {
          measureIndex: completed.length,
          measureCapacity,
          includeTrailingRests: false,
          formatWidth: width - extras - 30,
          ghostMidi: liveMidi ?? null,
        });
      }
    } catch (err) {
      console.error("[ScoreCanvas] render failed:", err);
      if (el) el.innerHTML = "";
    }
  }, [notes, clef, timeSig, selectedIds, liveMidi]);

  const handleClick = (e) => {
    const el = containerRef.current;
    if (!el) return;

    // VexFlow's bounding boxes are relative to the SVG, whereas click
    // coordinates are relative to the scrollable, padded container. Using
    // the SVG's viewport accounts for both padding and horizontal scrolling.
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
        y <= h.y + h.h + HIT_TARGET_PADDING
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

function drawBarNotes(
  bar,
  ctx,
  stave,
  clef,
  num,
  den,
  selectedIds,
  hitMap,
  opts
) {
  const vexNotes = [];
  const refs = [];
  const measureAccidentals = new Set();

  for (const n of bar) {
    if (!n.value) continue;
    const { base, dotted } = splitDot(n.value);
    const key = midiToVexKey(n.midi);
    const sn = new StaveNote({ clef, keys: [key], duration: base });
    const acc = accidentalFromKey(key);
    const pc = key.split("/")[0];
    if (acc && !measureAccidentals.has(pc)) {
      sn.addModifier(new Accidental(acc), 0);
      measureAccidentals.add(pc);
    }
    if (dotted) Dot.buildAndAttach([sn], { all: true });
    if (selectedIds.includes(n.id)) {
      sn.setStyle({ fillStyle: SELECTED_COLOR, strokeStyle: SELECTED_COLOR });
    }
    vexNotes.push(sn);
    refs.push(n);
  }

  // Ghost / live preview note (only in open bar)
  if (opts.ghostMidi != null && opts.ghostMidi >= 0) {
    const key = midiToVexKey(opts.ghostMidi);
    const sn = new StaveNote({ clef, keys: [key], duration: "q" });
    const acc = accidentalFromKey(key);
    if (acc) sn.addModifier(new Accidental(acc), 0);
    sn.setStyle({ fillStyle: GHOST_COLOR, strokeStyle: GHOST_COLOR });
    vexNotes.push(sn);
    refs.push(null);
  }

  if (vexNotes.length === 0) return;

  const voice = new Voice({ num_beats: num, beat_value: den });
  voice.setStrict(false);
  voice.addTickables(vexNotes);
  new Formatter().joinVoices([voice]).format([voice], Math.max(60, opts.formatWidth));
  voice.draw(ctx, stave);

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
}
