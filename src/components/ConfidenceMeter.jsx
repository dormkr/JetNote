/**
 * Real-time pitch confidence indicator (Phase 1).
 *
 * Reads the `onConfidence` channel (0..1) from usePitchDetection and renders
 * a colour-coded signal-strength bar:
 *   green (>= 0.7) — strong, clear tone
 *   amber (0.4..0.7) — weak/breathy onset, reading the tone
 *   red (< 0.4) — silence or no usable fundamental
 *
 * Hidden when not recording. Updates arrive throttled to ~20fps from the
 * hook, so a high-frequency re-render is not a concern.
 */

export function ConfidenceMeter({ confidence, recording }) {
  if (!recording || confidence == null) return null;

  const pct = Math.round(confidence * 100);
  const color =
    confidence >= 0.7 ? "bg-emerald-500" : confidence >= 0.4 ? "bg-amber-500" : "bg-red-500";
  const label = confidence >= 0.7 ? "Strong" : confidence >= 0.4 ? "Weak" : "Signal";

  return (
    <div className="flex items-center gap-3">
      <div
        className="h-2 flex-1 rounded-full bg-muted overflow-hidden"
        role="meter"
        aria-label={`Pitch confidence: ${label}`}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-full ${color} transition-[width] duration-100 ease-linear`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs font-medium text-muted-foreground w-14 text-right">{label}</span>
    </div>
  );
}
