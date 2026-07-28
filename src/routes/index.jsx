import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PitchDebugDisplay } from "@/components/PitchDebugDisplay";
import { ScoreCanvas } from "@/components/ScoreCanvas";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Mic, MicOff, Play, Square, Trash2, ChevronUp, ChevronDown, Music } from "lucide-react";
import { usePitchDetection } from "@/hooks/usePitchDetection";
import { useMidiInput } from "@/hooks/useMidiInput";
import {
  midiToName,
  noteValueToBeats,
} from "@/lib/music";
import { playScore, stopPlayback } from "@/lib/playback";

export const Route = createFileRoute("/")({
  component: Index,
  head: () => ({
    meta: [
      { title: "Jetnote — Pitch Capture & Notation" },
      {
        name: "description",
        content:
          "Sing or play MIDI to capture pitches, then assign rhythm to engrave proper notation. Accurate pitch detection with manual rhythm assignment.",
      },
    ],
  }),
});

const STORAGE_KEY = "jetnote:score:v2";

function withCaptureSlot(note) {
  const value = note.value ?? "q";
  return {
    ...note,
    value,
    slotBeats: note.slotBeats ?? noteValueToBeats(value),
  };
}

function loadPersisted() {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

const NOTE_VALUE_OPTIONS = [
  { value: "w", label: "Whole" },
  { value: "h.", label: "Dotted half" },
  { value: "h", label: "Half" },
  { value: "q.", label: "Dotted quarter" },
  { value: "q", label: "Quarter" },
  { value: "8.", label: "Dotted eighth" },
  { value: "8", label: "Eighth" },
  { value: "16", label: "Sixteenth" },
];

const PITCH_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function uid() {
  return `n-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function Index() {
  const persisted = useMemo(() => loadPersisted(), []);
  // Migrate any legacy null-value notes to a sensible default so the engraved
  // view is active from the very first capture.
  const [notes, setNotes] = useState(
    (persisted?.notes ?? []).map(withCaptureSlot)
  );
  const [bpm, setBpm] = useState(persisted?.bpm ?? 120);
  const [clef, setClef] = useState(persisted?.clef ?? "treble");
  const [timeSig, setTimeSig] = useState(persisted?.timeSig ?? "4/4");
  const [defaultValue, setDefaultValue] = useState("q");
  const [selectedId, setSelectedId] = useState(null);
  const [selectionAnchorId, setSelectionAnchorId] = useState(null);
  const [liveMidi, setLiveMidi] = useState(null);
  const [liveFreq, setLiveFreq] = useState(null);
  const [midiEnabled, setMidiEnabled] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const defaultValueRef = useRef(defaultValue);
  defaultValueRef.current = defaultValue;

  // Persist
  useEffect(() => {
    if (typeof localStorage === "undefined") return;
    const data = { notes, bpm, clef, timeSig };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }, [notes, bpm, clef, timeSig]);

  const handlePitchCaptured = useCallback((midi) => {
    setNotes((prev) => [
      ...prev,
      {
        id: uid(),
        midi,
        value: defaultValueRef.current,
        slotBeats: noteValueToBeats(defaultValueRef.current),
        position: prev.length,
      },
    ]);
  }, []);

  const handleLivePitch = useCallback((midi, freq) => {
    setLiveMidi(midi);
    setLiveFreq(freq);
  }, []);

  const handleLiveMidi = useCallback((midi) => {
    setLiveMidi(midi);
    setLiveFreq(null);
  }, []);

  const { recording, error, start, stop } = usePitchDetection({
    onPitchCaptured: handlePitchCaptured,
    onLivePitch: handleLivePitch,
  });

  const { connected: midiConnected, deviceName } = useMidiInput({
    enabled: midiEnabled,
    onPitchCaptured: handlePitchCaptured,
    onLivePitch: handleLiveMidi,
  });

  const selectedIds = useMemo(() => {
    if (!selectedId) return [];
    if (!selectionAnchorId) return [selectedId];
    const anchorIndex = notes.findIndex((note) => note.id === selectionAnchorId);
    const focusIndex = notes.findIndex((note) => note.id === selectedId);
    if (anchorIndex < 0 || focusIndex < 0) return [selectedId];
    const start = Math.min(anchorIndex, focusIndex);
    const end = Math.max(anchorIndex, focusIndex);
    return notes.slice(start, end + 1).map((note) => note.id);
  }, [notes, selectedId, selectionAnchorId]);

  const handleNoteSelect = useCallback(
    (id, extendSelection) => {
      if (!id) {
        setSelectedId(null);
        setSelectionAnchorId(null);
        return;
      }

      if (!extendSelection || !selectionAnchorId) {
        setSelectedId(id);
        setSelectionAnchorId(id);
        return;
      }

      setSelectedId(id);
    },
    [selectionAnchorId]
  );

  // Keyboard editing
  useEffect(() => {
    const onKey = (e) => {
      if (!selectedId) return;
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        setNotes((prev) => prev.filter((n) => n.id !== selectedId));
        setSelectedId(null);
        setSelectionAnchorId(null);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setNotes((prev) =>
          prev.map((n) => (n.id === selectedId ? { ...n, midi: n.midi + 1 } : n))
        );
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setNotes((prev) =>
          prev.map((n) => (n.id === selectedId ? { ...n, midi: n.midi - 1 } : n))
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId]);

  const transpose = (delta) => {
    if (!selectedId) return;
    setNotes((prev) =>
      prev.map((n) => (n.id === selectedId ? { ...n, midi: n.midi + delta } : n))
    );
  };

  const transposeAll = (delta) => {
    setNotes((prev) => prev.map((n) => ({ ...n, midi: n.midi + delta })));
  };

  const deleteSelected = () => {
    if (!selectedId) return;
    setNotes((prev) => prev.filter((n) => n.id !== selectedId));
    setSelectedId(null);
    setSelectionAnchorId(null);
  };

  const setSelectedValue = (v) => {
    if (!selectedId) return;
    setNotes((prev) => prev.map((n) => (n.id === selectedId ? { ...n, value: v } : n)));
  };

  const setSelectedPitchClass = (pcIndex) => {
    if (!selectedId) return;
    setNotes((prev) =>
      prev.map((n) => {
        if (n.id !== selectedId) return n;
        // Replace pitch class while keeping closest octave.
        const currentPc = ((n.midi % 12) + 12) % 12;
        const delta = pcIndex - currentPc;
        let next = n.midi + delta;
        // If shift moved more than a tritone, snap to nearer octave.
        if (delta > 6) next -= 12;
        else if (delta < -6) next += 12;
        return { ...n, midi: next };
      })
    );
  };

  const allAssigned = notes.length > 0 && notes.every((n) => n.value !== null);

  const handlePlay = async () => {
    if (!allAssigned) return;
    setIsPlaying(true);
    const totalSec = await playScore(notes, bpm);
    setTimeout(() => setIsPlaying(false), (totalSec + 0.5) * 1000);
  };

  const handleStop = () => {
    stopPlayback();
    setIsPlaying(false);
  };

  const clearScore = () => {
    setNotes([]);
    setSelectedId(null);
    setSelectionAnchorId(null);
  };

  const assignAllAs = (v) => {
    setNotes((prev) => prev.map((n) => ({ ...n, value: v })));
  };

  const inputMode = recording ? "Audio" : midiConnected ? "MIDI" : "Idle";
  const selectedNote = notes.find((n) => n.id === selectedId) ?? null;
  const selectedPc = selectedNote ? ((selectedNote.midi % 12) + 12) % 12 : 0;

  const totalAssignedBeats = notes.reduce(
    (s, n) => s + (n.value ? noteValueToBeats(n.value) : 0),
    0
  );

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Header */}
      <header className="border-b bg-card/50 backdrop-blur">
        <div className="mx-auto max-w-7xl px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-lg bg-primary text-primary-foreground grid place-items-center">
              <Music className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold leading-tight">Jetnote</h1>
              <p className="text-xs text-muted-foreground">Pitch capture & notation</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {midiConnected && (
              <Badge variant="secondary">MIDI: {deviceName ?? "Connected"}</Badge>
            )}
            {recording && (
              <Badge variant="destructive" className="animate-pulse">● Recording</Badge>
            )}
          </div>
        </div>
      </header>

      {/* Toolbar */}
      <section className="border-b bg-card/30">
        <div className="mx-auto max-w-7xl px-4 py-4 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div className="md:col-span-2">
            <Label className="text-xs text-muted-foreground">Tempo · {bpm} BPM</Label>
            <div className="flex items-center gap-3 mt-1">
              <Slider
                value={[bpm]}
                min={30}
                max={240}
                step={1}
                onValueChange={(v) => setBpm(v[0])}
              />
              <Input
                type="number"
                value={bpm}
                min={30}
                max={240}
                onChange={(e) => setBpm(Math.max(30, Math.min(240, Number(e.target.value) || 120)))}
                className="w-20"
              />
            </div>
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Time signature</Label>
            <Select value={timeSig} onValueChange={(v) => setTimeSig(v)}>
              <SelectTrigger className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="4/4">4/4</SelectItem>
                <SelectItem value="3/4">3/4</SelectItem>
                <SelectItem value="6/8">6/8</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Clef</Label>
            <Select value={clef} onValueChange={(v) => setClef(v)}>
              <SelectTrigger className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="treble">Treble</SelectItem>
                <SelectItem value="bass">Bass</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </section>

      {/* Control panel */}
      <section className="border-b">
        <div className="mx-auto max-w-7xl px-4 py-3 flex flex-wrap items-center gap-2">
          {!recording ? (
            <Button onClick={start} className="gap-2">
              <Mic className="h-4 w-4" /> Record
            </Button>
          ) : (
            <Button onClick={stop} variant="destructive" className="gap-2">
              <MicOff className="h-4 w-4" /> Stop
            </Button>
          )}
          <Button
            variant={midiEnabled ? "secondary" : "outline"}
            onClick={() => setMidiEnabled((v) => !v)}
            className="gap-2"
          >
            <Music className="h-4 w-4" />
            {midiEnabled ? "MIDI On" : "Enable MIDI"}
          </Button>
          <div className="w-px h-6 bg-border mx-1" />
          {!isPlaying ? (
            <Button
              onClick={handlePlay}
              variant="outline"
              className="gap-2"
              disabled={!allAssigned}
              title={!allAssigned ? "Assign rhythm to every note to enable playback" : undefined}
            >
              <Play className="h-4 w-4" /> Play
            </Button>
          ) : (
            <Button onClick={handleStop} variant="outline" className="gap-2">
              <Square className="h-4 w-4" /> Stop
            </Button>
          )}
          <div className="w-px h-6 bg-border mx-1" />
          <Label className="text-xs text-muted-foreground">Default rhythm</Label>
          <Select value={defaultValue} onValueChange={(v) => setDefaultValue(v)}>
            <SelectTrigger className="w-36 h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {NOTE_VALUE_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="w-px h-6 bg-border mx-1" />
          <span className="text-xs text-muted-foreground">Assign all as:</span>
          {["w", "h", "q", "8", "16"].map((v) => (
            <Button
              key={v}
              size="sm"
              variant="ghost"
              onClick={() => assignAllAs(v)}
              disabled={notes.length === 0}
            >
              {v === "w" ? "𝅝" : v === "h" ? "𝅗𝅥" : v === "q" ? "♩" : v === "8" ? "♪" : "𝅘𝅥𝅯"}
            </Button>
          ))}
          <div className="flex-1" />
          <Button variant="ghost" onClick={clearScore} className="gap-2 text-muted-foreground">
            <Trash2 className="h-4 w-4" /> Clear
          </Button>
        </div>
        {error && (
          <div className="mx-auto max-w-7xl px-4 pb-3">
            <p className="text-sm text-destructive">⚠ {error}</p>
          </div>
        )}
      </section>

      {/* Main canvas */}
      <main className="flex-1 px-4 py-6">
        <div className="mx-auto max-w-7xl">
          {notes.length === 0 && !recording && (
            <Card className="p-6 mb-4 text-center text-muted-foreground border-dashed">
              <p className="text-sm">
                Pick a <strong>Default rhythm</strong>, hit <strong>Record</strong>, and start
                singing (or enable MIDI). Bar lines appear the moment a bar fills — the trailing
                bar stays roomy so you can click any note to edit it.
              </p>
            </Card>
          )}
          <div className="mb-4">
            <PitchDebugDisplay liveMidi={liveMidi} liveFreq={liveFreq} recording={recording} />
          </div>
            <ScoreCanvas
              notes={notes}
              clef={clef}
              timeSig={timeSig}
              selectedIds={selectedIds}
              onSelect={handleNoteSelect}
              liveMidi={recording ? liveMidi : null}
            />

            {notes.length > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                Bar lines preserve the recording's initial rhythm grid. You can assign any rhythm value to any captured note.
              </p>
            )}




          {/* Edit panel */}
          {selectedNote && (
            <Card className="mt-4 p-4 flex flex-wrap items-center gap-3">
                <div className="text-sm">
                  <span className="text-muted-foreground">Selected:</span>{" "}
                  <strong>{midiToName(selectedNote.midi)}</strong>
                  {selectedIds.length > 1 && (
                    <span className="text-muted-foreground"> · {selectedIds.length}-note group</span>
                  )}
                </div>
              <Select value={String(selectedPc)} onValueChange={(v) => setSelectedPitchClass(Number(v))}>
                <SelectTrigger className="w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PITCH_NAMES.map((name, i) => (
                    <SelectItem key={i} value={String(i)}>{name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" onClick={() => transpose(1)} className="gap-1">
                <ChevronUp className="h-3 w-3" /> Semi
              </Button>
              <Button size="sm" variant="outline" onClick={() => transpose(-1)} className="gap-1">
                <ChevronDown className="h-3 w-3" /> Semi
              </Button>
              <Select
                value={selectedNote.value ?? ""}
                onValueChange={(v) => setSelectedValue(v)}
              >
                <SelectTrigger className="w-44">
                  <SelectValue placeholder="Assign rhythm…" />
                </SelectTrigger>
                <SelectContent>
                  {NOTE_VALUE_OPTIONS.map((o) => (
                    <SelectItem
                      key={o.value}
                      value={o.value}
                    >
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button size="sm" variant="destructive" onClick={deleteSelected} className="gap-1">
                <Trash2 className="h-3 w-3" /> Delete
              </Button>
              <p className="text-xs text-muted-foreground ml-auto">
                ↑/↓ transpose · Delete removes
              </p>
            </Card>
          )}

          {notes.length > 0 && (
            <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
              <span>Transpose all:</span>
              <Button size="sm" variant="outline" onClick={() => transposeAll(1)}>
                <ChevronUp className="h-3 w-3" />
              </Button>
              <Button size="sm" variant="outline" onClick={() => transposeAll(-1)}>
                <ChevronDown className="h-3 w-3" />
              </Button>
              <Button size="sm" variant="outline" onClick={() => transposeAll(12)}>+8va</Button>
              <Button size="sm" variant="outline" onClick={() => transposeAll(-12)}>−8va</Button>
            </div>
          )}
        </div>
      </main>

      {/* Status bar */}
      <footer className="border-t bg-card/50">
        <div className="mx-auto max-w-7xl px-4 py-2 flex flex-wrap items-center gap-4 text-sm">
          <span className="text-muted-foreground">
            Mode: <strong className="text-foreground">{inputMode}</strong>
          </span>
          <span className="text-muted-foreground">
            Pitch:{" "}
            <strong className="text-foreground font-mono">
              {liveMidi !== null ? midiToName(liveMidi) : "—"}
              {liveFreq ? ` (${liveFreq.toFixed(1)} Hz)` : ""}
            </strong>
          </span>
          <span className="text-muted-foreground">
            Notes: <strong className="text-foreground">{notes.length}</strong>
            {notes.length > 0 && (
              <span className="ml-1">
                · {notes.filter((n) => n.value).length} assigned · {totalAssignedBeats.toFixed(2)} beats
              </span>
            )}
          </span>
        </div>
      </footer>
    </div>
  );
}
