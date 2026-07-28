const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function getNoteName(midi) {
  if (midi === null) return "---";
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  return `${name}${octave}`;
}

export function PitchDebugDisplay({ liveMidi, liveFreq, recording }) {
  return (
    <div className="rounded-lg border bg-muted/50 p-4 font-mono text-sm">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div>
          <span className="text-muted-foreground">Status:</span>{" "}
          <span className={recording ? "font-bold text-foreground" : "text-muted-foreground"}>
            {recording ? "● RECORDING" : "○ Idle"}
          </span>
        </div>

        <div>
          <span className="text-muted-foreground">Note:</span>{" "}
          <span className="text-xl font-bold text-foreground">{getNoteName(liveMidi)}</span>
        </div>

        <div>
          <span className="text-muted-foreground">Freq:</span>{" "}
          <span className="text-lg font-bold text-foreground">
            {liveFreq ? `${liveFreq.toFixed(1)} Hz` : "---"}
          </span>
        </div>

        <div>
          <span className="text-muted-foreground">MIDI:</span>{" "}
          <span className="text-lg font-bold text-foreground">{liveMidi ?? "---"}</span>
        </div>
      </div>
    </div>
  );
}
