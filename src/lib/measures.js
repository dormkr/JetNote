const VALUES = [
  { value: "w", beats: 4 },
  { value: "h.", beats: 3 },
  { value: "h", beats: 2 },
  { value: "q.", beats: 1.5 },
  { value: "q", beats: 1 },
  { value: "8.", beats: 0.75 },
  { value: "8", beats: 0.5 },
  { value: "16", beats: 0.25 },
];

const SIMPLE_SIZES = [
  { value: "w", beats: 4 },
  { value: "h.", beats: 3 },
  { value: "h", beats: 2 },
  { value: "q.", beats: 1.5 },
  { value: "q", beats: 1 },
  { value: "8.", beats: 0.75 },
  { value: "8", beats: 0.5 },
  { value: "16", beats: 0.25 },
];

const COMPOUND_SIZES = [
  { value: "w.", beats: 6 },
  { value: "w", beats: 4 },
  { value: "h.", beats: 3 },
  { value: "q.", beats: 1.5 },
  { value: "q", beats: 1 },
  { value: "8.", beats: 0.75 },
  { value: "8", beats: 0.5 },
  { value: "16", beats: 0.25 },
];

export function noteValueToBeats(v) {
  return VALUES.find((n) => n.value === v).beats;
}

export function beatsPerMeasure(ts) {
  const [n, d] = ts.split("/").map(Number);
  return (n / d) * 4;
}

export function isCompound(ts) {
  const [n, d] = ts.split("/").map(Number);
  return d === 8 && n % 3 === 0;
}

export function beatsToValues(beats, timeSig = "4/4") {
  const out = [];
  const sizes = isCompound(timeSig) ? COMPOUND_SIZES : SIMPLE_SIZES;
  let remaining = beats;
  while (remaining > 1e-6) {
    const found = sizes.find((s) => s.beats <= remaining + 1e-6);
    if (!found) break;
    out.push(found.value);
    remaining -= found.beats;
  }
  return out;
}

export function quantize(beats, timeSig) {
  const sizes = isCompound(timeSig) ? COMPOUND_SIZES : SIMPLE_SIZES;
  let best = sizes[0];
  let bestDiff = Infinity;
  for (const s of sizes) {
    const diff = Math.abs(s.beats - beats);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = s;
    }
  }
  return best.value;
}

export function fillWithRests(bar, timeSig) {
  const cap = beatsPerMeasure(timeSig);
  const used = bar.reduce((s, n) => s + (n.value ? noteValueToBeats(n.value) : 0), 0);
  const remaining = cap - used;
  if (remaining <= 1e-6) return bar;
  const values = beatsToValues(remaining, timeSig);
  const base = bar.length ? bar[bar.length - 1].id : "r";
  let idx = 0;
  return [
    ...bar,
    ...values.map((v) => ({
      id: `${base}-rest-${idx++}`,
      kind: "rest",
      midi: null,
      value: v,
      slotBeats: noteValueToBeats(v),
      autoRest: true,
    })),
  ];
}

export function splitWithTies(captured, timeSig) {
  const cap = beatsPerMeasure(timeSig);
  const measures = [];
  let current = [];
  let used = 0;
  const seq = captured.map((n, i) => ({ ...n, tiePrev: false, tieNext: false, idx: i }));

  for (const n of seq) {
    const b = n.value ? noteValueToBeats(n.value) : 0;
    if (used + b <= cap + 1e-6) {
      current.push(n);
      used += b;
    } else {
      const fills = cap - used;
      const left = { ...n, value: quantize(fills, timeSig), tieNext: true };
      const right = {
        ...n,
        id: `${n.id}-t`,
        value: quantize(b - fills, timeSig),
        tiePrev: true,
        idx: n.idx + 0.5,
        slotBeats: b - fills,
      };
      current.push(left);
      measures.push(current);
      current = [right];
      used = b - fills;
    }
    if (Math.abs(used - cap) < 1e-6) {
      measures.push(current);
      current = [];
      used = 0;
    }
  }
  if (current.length > 0) measures.push(current);
  return { measures, open: current };
}
