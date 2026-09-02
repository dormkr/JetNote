import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PitchDebugDisplay } from "@/components/PitchDebugDisplay";
import { ConfidenceMeter } from "@/components/ConfidenceMeter";
import { ScoreCanvas } from "@/components/ScoreCanvas";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Slider } from "@/components/ui/slider";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Mic,
  MicOff,
  Play,
  Plus,
  Square,
  Trash2,
  ChevronUp,
  ChevronDown,
  Download,
  Music,
  Lock,
  Unlock,
  Undo2,
  Redo2,
} from "lucide-react";
import { usePitchDetection } from "@/hooks/usePitchDetection";
import { useMidiInput } from "@/hooks/useMidiInput";
import { midiToName, noteValueToBeats } from "@/lib/music";
import { KEY_SIGNATURES } from "@/lib/notation";
import { listScores, saveScore, deleteScore, getScore, uidScore } from "@/lib/db";
import { createHistory, push, undo, redo, canUndo, canRedo } from "@/lib/scoreHistory";
import { playScore, stopPlayback } from "@/lib/playback";
import { buildMidiFile } from "@/lib/scoreToMidi";

export const Route = createFileRoute("/")({
  component: Index,
  head: () => ({
    meta: [
      { title: "JetNote — Pitch Capture & Notation" },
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
  const initialDoc = useMemo(() => {
    const notes = (persisted?.notes ?? []).map(withCaptureSlot);
    return {
      notes,
      bpm: persisted?.bpm ?? 120,
      clef: persisted?.clef ?? "treble",
      timeSig: persisted?.timeSig ?? "4/4",
      key: persisted?.key ?? "C major",
    };
  }, [persisted]);
  // History holds full editable documents {notes, bpm, clef, timeSig, key} so
  // undo/redo restores score parameters as well as notes.
  const [history, setHistory] = useState(() => createHistory(initialDoc));
  const doc = history.present;
  const notes = doc.notes;
  const bpm = doc.bpm;
  const clef = doc.clef;
  const timeSig = doc.timeSig;
  const key = doc.key;

  const commitNotes = useCallback((updater) => {
    setHistory((hist) => {
      const cur = hist.present;
      const next = typeof updater === "function" ? updater(cur.notes) : updater;
      if (next === cur.notes) return hist;
      return push(hist, { ...cur, notes: next });
    });
  }, []);

  /** Commit a change to score parameters (bpm/clef/timeSig/key) as a history step. */
  const commitParams = useCallback((patch) => {
    setHistory((hist) => {
      const cur = hist.present;
      const changed = Object.keys(patch).some((k) => cur[k] !== patch[k]);
      if (!changed) return hist;
      return push(hist, { ...cur, ...patch });
    });
  }, []);

  const undoScore = useCallback(() => {
    setHistory((hist) => undo(hist));
  }, []);

  const redoScore = useCallback(() => {
    setHistory((hist) => redo(hist));
  }, []);
  const [defaultValue, setDefaultValue] = useState("q");
  const [selectedId, setSelectedId] = useState(null);
  const [selectionAnchorId, setSelectionAnchorId] = useState(null);
  const [liveMidi, setLiveMidi] = useState(null);
  const [liveFreq, setLiveFreq] = useState(null);
  const [confidence, setConfidence] = useState(0);
  const [midiEnabled, setMidiEnabled] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const defaultValueRef = useRef(defaultValue);
  defaultValueRef.current = defaultValue;
  const [rhythmLock, setRhythmLock] = useState(true);

  // Persist — IndexedDB with debounce (500ms). Migrates legacy localStorage.
  const [scoreId, setScoreId] = useState(null);
  const [scores, setScores] = useState([]);
  const [scoreTitle, setScoreTitle] = useState("Untitled");
  const [composer, setComposer] = useState("");
  const [createdAt, setCreatedAt] = useState(Date.now());

  /** Load a stored score into the editor state. */
  const openScore = useCallback((doc) => {
    setScoreId(doc.id);
    setScoreTitle(doc.title ?? "Untitled");
    setComposer(doc.composer ?? "");
    setCreatedAt(doc.createdAt ?? Date.now());
    setHistory(
      createHistory({
        notes: (doc.notes ?? []).map(withCaptureSlot),
        bpm: doc.bpm ?? 120,
        clef: doc.clef ?? "treble",
        timeSig: doc.timeSig ?? "4/4",
        key: doc.key ?? "C major",
      }),
    );
    setSelectedId(null);
    setSelectionAnchorId(null);
    setIsPlaying(false);
    stopPlayback();
  }, []);

  /** Immediately write the active score (used before switching/creating). */
  const saveCurrentScore = useCallback(() => {
    if (!scoreId) return Promise.resolve(null);
    return saveScore({
      id: scoreId,
      title: scoreTitle,
      composer,
      ...history.present, // notes + bpm/clef/timeSig/key
      createdAt, // preserved — never clobbered on autosave
      updatedAt: Date.now(),
    });
  }, [scoreId, scoreTitle, composer, history.present, createdAt]);

  // Debounced autosave of the active score.
  useEffect(() => {
    if (!scoreId || typeof indexedDB === "undefined") return;
    const timer = setTimeout(() => {
      saveCurrentScore();
    }, 500);
    return () => clearTimeout(timer);
  }, [scoreId, saveCurrentScore]);

  // Boot: load the most recent score; otherwise migrate legacy localStorage.
  useEffect(() => {
    const migrate = async () => {
      if (typeof indexedDB === "undefined") return;
      const existing = await listScores();
      if (existing.length > 0) {
        setScores(existing);
        openScore(existing[0]);
        return;
      }

      let legacy = null;
      if (typeof localStorage !== "undefined" && localStorage.getItem(STORAGE_KEY)) {
        try {
          legacy = JSON.parse(localStorage.getItem(STORAGE_KEY));
        } catch {
          /* ignore corrupt legacy */
        }
      }

      const id = uidScore();
      const now = Date.now();
      const doc = {
        id,
        title: legacy?.title ?? "Untitled",
        composer: legacy?.composer ?? "",
        notes: (legacy?.notes ?? []).map(withCaptureSlot),
        bpm: legacy?.bpm ?? 120,
        clef: legacy?.clef ?? "treble",
        timeSig: legacy?.timeSig ?? "4/4",
        key: legacy?.key ?? "C major",
        createdAt: now,
        updatedAt: now,
      };
      await saveScore(doc);
      if (legacy) localStorage.removeItem(STORAGE_KEY);
      setScores([doc]);
      openScore(doc);
    };
    migrate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePitchCaptured = useCallback(
    (midi) => {
      commitNotes((prev) => [
        ...prev,
        {
          id: uid(),
          midi,
          value: defaultValueRef.current,
          slotBeats: noteValueToBeats(defaultValueRef.current),
          position: prev.length,
        },
      ]);
    },
    [commitNotes],
  );

  const handleLivePitch = useCallback((midi, freq) => {
    setLiveMidi(midi);
    setLiveFreq(freq);
  }, []);

  const handleLiveMidi = useCallback((midi) => {
    setLiveMidi(midi);
    setLiveFreq(null);
  }, []);

  const handleConfidence = useCallback((value) => {
    setConfidence(value);
  }, []);

  const { recording, error, start, stop } = usePitchDetection({
    onPitchCaptured: handlePitchCaptured,
    onLivePitch: handleLivePitch,
    onConfidence: handleConfidence,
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
    [selectionAnchorId],
  );

  // Keyboard editing + undo/redo shortcuts (BPM input collision fix: the
  // page-level handler ignores keys while focus is inside an input/textarea).
  useEffect(() => {
    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redoScore();
        else undoScore();
        return;
      }

      if (!selectedId) return;
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        const ids = new Set(selectedIds);
        commitNotes((prev) => prev.filter((n) => !ids.has(n.id)));
        setSelectedId(null);
        setSelectionAnchorId(null);
      } else if (e.key === "ArrowUp") {
        const sel = notes.find((n) => n.id === selectedId);
        if (sel && sel.midi != null) {
          e.preventDefault();
          commitNotes((prev) =>
            prev.map((n) => (n.id === selectedId ? { ...n, midi: n.midi + 1 } : n)),
          );
        }
      } else if (e.key === "ArrowDown") {
        const sel = notes.find((n) => n.id === selectedId);
        if (sel && sel.midi != null) {
          e.preventDefault();
          commitNotes((prev) =>
            prev.map((n) => (n.id === selectedId ? { ...n, midi: n.midi - 1 } : n)),
          );
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, selectedIds, commitNotes, undoScore, redoScore, notes]);

  const transpose = (delta) => {
    if (selectedIds.length === 0) return;
    const ids = new Set(selectedIds);
    commitNotes((prev) =>
      prev.map((n) => (ids.has(n.id) && n.midi != null ? { ...n, midi: n.midi + delta } : n)),
    );
  };

  const transposeAll = (delta) => {
    commitNotes((prev) => prev.map((n) => (n.midi != null ? { ...n, midi: n.midi + delta } : n)));
  };

  const insertRest = () => {
    commitNotes((prev) => [
      ...prev,
      {
        id: uid(),
        kind: "rest",
        midi: null,
        value: defaultValueRef.current,
        slotBeats: noteValueToBeats(defaultValueRef.current),
        position: prev.length,
      },
    ]);
  };

  const deleteSelected = () => {
    if (selectedIds.length === 0) return;
    const ids = new Set(selectedIds);
    commitNotes((prev) => prev.filter((n) => !ids.has(n.id)));
    setSelectedId(null);
    setSelectionAnchorId(null);
  };

  /** Mic capture is exclusive with MIDI input — never both feeding one score. */
  const handleStartCapture = () => {
    if (midiEnabled) setMidiEnabled(false);
    start();
  };

  const setSelectedValue = (v) => {
    if (!selectedId) return;
    commitNotes((prev) => {
      const idx = prev.findIndex((n) => n.id === selectedId);
      if (idx === -1) return prev;
      const note = prev[idx];
      const slotBeats = note.slotBeats ?? noteValueToBeats(note.value);
      const newBeats = noteValueToBeats(v);

      // Subdivide: if new value is smaller and evenly divides the slot, split into same-pitch notes
      if (newBeats < slotBeats - 1e-6) {
        const count = slotBeats / newBeats;
        if (Number.isInteger(count) && count >= 1 && count <= 32) {
          const subdivided = Array.from({ length: count }, (_, i) => ({
            ...note,
            id: uid(),
            value: v,
            slotBeats: slotBeats / count,
          }));
          return [...prev.slice(0, idx), ...subdivided, ...prev.slice(idx + 1)];
        }
      }

      // rhythmLock: prevent assigning a value that exceeds the note's slot
      if (rhythmLock && newBeats > slotBeats + 1e-6) {
        return prev; // Reject the change — would overflow
      }

      return prev.map((n) => (n.id === selectedId ? { ...n, value: v } : n));
    });
  };

  const setSelectedPitchClass = (pcIndex) => {
    if (!selectedId) return;
    commitNotes((prev) =>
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
      }),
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
    commitNotes([]);
    setSelectedId(null);
    setSelectionAnchorId(null);
  };

  // --- Score management ----------------------------------------------------
  const handleTitleChange = (value) => {
    setScoreTitle(value);
    setScores((prev) => prev.map((s) => (s.id === scoreId ? { ...s, title: value } : s)));
  };

  const handleComposerChange = (value) => {
    setComposer(value);
    setScores((prev) => prev.map((s) => (s.id === scoreId ? { ...s, composer: value } : s)));
  };

  const handleScoreSelect = async (id) => {
    if (!id || id === scoreId) return;
    try {
      await saveCurrentScore();
      const doc = await getScore(id);
      if (doc) openScore(doc);
    } catch {
      /* IndexedDB unavailable — ignore */
    }
  };

  const handleCreateScore = async () => {
    try {
      await saveCurrentScore();
      const now = Date.now();
      const doc = {
        id: uidScore(),
        title: "Untitled",
        composer: "",
        notes: [],
        bpm: 120,
        clef: "treble",
        timeSig: "4/4",
        key: "C major",
        createdAt: now,
        updatedAt: now,
      };
      await saveScore(doc);
      setScores((prev) => [{ ...doc }, ...prev]);
      openScore(doc);
    } catch {
      /* IndexedDB unavailable — ignore */
    }
  };

  const handleDeleteScore = async () => {
    if (!scoreId) return;
    try {
      await deleteScore(scoreId);
      const remaining = await listScores();
      if (remaining.length > 0) {
        setScores(remaining);
        if (!remaining.some((s) => s.id === scoreId)) openScore(remaining[0]);
      } else {
        // Always keep at least one score: replace the deleted one with a blank.
        const now = Date.now();
        const doc = {
          id: uidScore(),
          title: "Untitled",
          composer: "",
          notes: [],
          bpm: 120,
          clef: "treble",
          timeSig: "4/4",
          key: "C major",
          createdAt: now,
          updatedAt: now,
        };
        await saveScore(doc);
        setScores([doc]);
        openScore(doc);
      }
    } catch {
      /* IndexedDB unavailable — ignore */
    }
  };

  const handleExportMidi = () => {
    if (notes.length === 0 || typeof Blob === "undefined") return;
    try {
      const file = buildMidiFile({ notes, bpm, timeSig, title: scoreTitle });
      const blob = new Blob([file], { type: "audio/midi" });
      const url = URL.createObjectURL(blob);
      const base = (scoreTitle || "jetnote-score")
        .replace(/[^\w\- ]+/g, "")
        .trim()
        .replace(/\s+/g, "_");
      const a = document.createElement("a");
      a.href = url;
      a.download = `${base || "jetnote-score"}.mid`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      /* ignore download failures */
    }
  };

  const assignSelectedAs = (v) => {
    if (selectedIds.length === 0) return;
    commitNotes((prev) => {
      const indices = selectedIds
        .map((id) => prev.findIndex((n) => n.id === id))
        .sort((a, b) => a - b);
      if (indices.length === 0) return prev;

      const startIdx = indices[0];
      const endIdx = indices[indices.length - 1];
      const selectedRange = prev.slice(startIdx, endIdx + 1);
      const totalSlotBeats = selectedRange.reduce(
        (sum, n) => sum + (n.slotBeats ?? noteValueToBeats(n.value)),
        0,
      );
      const newBeats = noteValueToBeats(v);
      const newTotalBeats = newBeats * selectedRange.length;

      // rhythmLock: prevent overflow beyond the selection's combined slot
      if (rhythmLock && newTotalBeats > totalSlotBeats + 1e-6) {
        return prev;
      }

      return prev.map((n) => (selectedIds.includes(n.id) ? { ...n, value: v } : n));
    });
  };

  const inputMode = recording ? "Audio" : midiConnected ? "MIDI" : "Idle";
  const selectedNote = notes.find((n) => n.id === selectedId) ?? null;
  const isSelectedRest =
    selectedNote != null && (selectedNote.kind === "rest" || selectedNote.midi === -1);
  const selectedPc = selectedNote ? ((selectedNote.midi % 12) + 12) % 12 : 0;

  const totalAssignedBeats = notes.reduce(
    (s, n) => s + (n.value ? noteValueToBeats(n.value) : 0),
    0,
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
              <h1 className="text-lg font-semibold leading-tight">JetNote</h1>
              <p className="text-xs text-muted-foreground">Pitch capture & notation</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {midiConnected && <Badge variant="secondary">MIDI: {deviceName ?? "Connected"}</Badge>}
            {recording && (
              <Badge variant="destructive" className="animate-pulse">
                ● Recording
              </Badge>
            )}
          </div>
        </div>

        {/* Score management: metadata + create/switch/delete */}
        <div className="mx-auto max-w-7xl px-4 pb-3 flex flex-wrap items-end gap-3">
          <div className="min-w-[160px] max-w-xs flex-1">
            <Label htmlFor="score-title" className="text-xs text-muted-foreground">
              Title
            </Label>
            <Input
              id="score-title"
              value={scoreTitle}
              onChange={(e) => handleTitleChange(e.target.value)}
              className="mt-1"
              placeholder="Untitled"
              disabled={!scoreId}
            />
          </div>
          <div className="min-w-[140px] max-w-[220px] flex-1">
            <Label htmlFor="score-composer" className="text-xs text-muted-foreground">
              Composer
            </Label>
            <Input
              id="score-composer"
              value={composer}
              onChange={(e) => handleComposerChange(e.target.value)}
              className="mt-1"
              placeholder="Composer"
              disabled={!scoreId}
            />
          </div>
          <div className="ml-auto flex items-end gap-2">
            <div className="min-w-[180px]">
              <Label className="text-xs text-muted-foreground">Score</Label>
              <Select
                value={scoreId ?? ""}
                onValueChange={(id) => handleScoreSelect(id)}
                disabled={scores.length === 0}
              >
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Select a score…" />
                </SelectTrigger>
                <SelectContent>
                  {scores.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.title || "Untitled"}
                      {s.composer ? ` — ${s.composer}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleCreateScore}
              className="gap-1"
              title="Create a new score"
            >
              <Plus className="h-4 w-4" /> New
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  title="Delete this score"
                  aria-label="Delete score"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete “{scoreTitle || "Untitled"}”?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This permanently removes the score from this browser and cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleDeleteScore}>Delete score</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      </header>

      {/* Toolbar */}
      <section className="border-b bg-card/30">
        <div className="mx-auto max-w-7xl px-4 py-4 grid grid-cols-1 md:grid-cols-5 gap-4 items-end">
          <div className="md:col-span-2">
            <Label className="text-xs text-muted-foreground">Tempo · {bpm} BPM</Label>
            <div className="flex items-center gap-3 mt-1">
              <Slider
                value={[bpm]}
                min={30}
                max={240}
                step={1}
                onValueChange={(v) => commitParams({ bpm: v[0] })}
              />
              <Input
                type="number"
                value={bpm}
                min={30}
                max={240}
                onChange={(e) =>
                  commitParams({ bpm: Math.max(30, Math.min(240, Number(e.target.value) || 120)) })
                }
                className="w-20"
              />
            </div>
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Time signature</Label>
            <Select value={timeSig} onValueChange={(v) => commitParams({ timeSig: v })}>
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
            <Select value={clef} onValueChange={(v) => commitParams({ clef: v })}>
              <SelectTrigger className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="treble">Treble</SelectItem>
                <SelectItem value="bass">Bass</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Key</Label>
            <Select value={key} onValueChange={(v) => commitParams({ key: v })}>
              <SelectTrigger className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KEY_SIGNATURES.map((k) => (
                  <SelectItem key={k.label} value={k.label}>
                    {k.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </section>

      {/* Control panel */}
      <section className="border-b">
        <div className="mx-auto max-w-7xl px-4 py-3 flex flex-wrap items-center gap-2">
          {!recording ? (
            <Button onClick={handleStartCapture} className="gap-2">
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
            disabled={recording}
            title={
              recording
                ? "Stop recording before enabling MIDI"
                : "Capture pitches from a MIDI keyboard"
            }
            className="gap-2"
          >
            <Music className="h-4 w-4" />
            {midiEnabled ? "MIDI On" : "Enable MIDI"}
          </Button>
          <Button
            variant={rhythmLock ? "secondary" : "outline"}
            onClick={() => setRhythmLock((v) => !v)}
            className="gap-2"
            size="sm"
            title={
              rhythmLock
                ? "Rhythm lock ON — values cannot overflow their slot"
                : "Rhythm lock OFF — values can overflow into adjacent notes"
            }
          >
            {rhythmLock ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
            {rhythmLock ? "Locked" : "Unlocked"}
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
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportMidi}
            disabled={!allAssigned}
            title={
              !allAssigned
                ? "Assign rhythm to every note before exporting"
                : "Download this score as a Standard MIDI File (.mid)"
            }
            className="gap-1"
          >
            <Download className="h-4 w-4" /> Export MIDI
          </Button>
          <div className="w-px h-6 bg-border mx-1" />
          <Button
            variant="outline"
            size="sm"
            onClick={insertRest}
            className="gap-1"
            title="Insert a rest with the current default rhythm"
          >
            𝄽 Insert rest
          </Button>
          <div className="w-px h-6 bg-border mx-1" />
          <Label className="text-xs text-muted-foreground">Default rhythm</Label>
          <Select value={defaultValue} onValueChange={(v) => setDefaultValue(v)}>
            <SelectTrigger className="w-36 h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {NOTE_VALUE_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="w-px h-6 bg-border mx-1" />
          <span className="text-xs text-muted-foreground">Assign to selection:</span>
          {["w", "h", "q", "8", "16"].map((v) => (
            <Button
              key={v}
              size="sm"
              variant="ghost"
              onClick={() => assignSelectedAs(v)}
              disabled={selectedIds.length === 0 || notes.length === 0}
              title={selectedIds.length === 0 ? "Select one or more notes first" : undefined}
            >
              {v === "w" ? "𝅝" : v === "h" ? "𝅗𝅥" : v === "q" ? "♩" : v === "8" ? "♪" : "𝅘𝅥𝅯"}
            </Button>
          ))}
          <Button
            variant="outline"
            size="icon"
            onClick={undoScore}
            disabled={!canUndo(history)}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
          >
            <Undo2 className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={redoScore}
            disabled={!canRedo(history)}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
          >
            <Redo2 className="h-4 w-4" />
          </Button>
          <div className="w-px h-6 bg-border mx-1" />
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" className="gap-2 text-muted-foreground">
                <Trash2 className="h-4 w-4" /> Clear
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Clear the entire score?</AlertDialogTitle>
                <AlertDialogDescription>
                  All notes will be removed. This action can be undone with Ctrl+Z.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={clearScore}>Clear score</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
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
                singing (or enable MIDI). Bar lines appear the moment a bar fills — the trailing bar
                stays roomy so you can click any note to edit it.
              </p>
            </Card>
          )}
          <div className="mb-4 space-y-2">
            <ConfidenceMeter confidence={confidence} recording={recording} />
            <PitchDebugDisplay liveMidi={liveMidi} liveFreq={liveFreq} recording={recording} />
          </div>
          <ScoreCanvas
            notes={notes}
            clef={clef}
            timeSig={timeSig}
            keySig={key}
            selectedIds={selectedIds}
            onSelect={handleNoteSelect}
            liveMidi={recording ? liveMidi : null}
          />

          {notes.length > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              Bar lines preserve the recording's initial rhythm grid. You can assign any rhythm
              value to any captured note.
            </p>
          )}

          {/* Edit panel */}
          {selectedNote && (
            <Card className="mt-4 p-4 flex flex-wrap items-center gap-3">
              <div className="text-sm">
                <span className="text-muted-foreground">Selected:</span>{" "}
                <strong>{isSelectedRest ? "Rest" : midiToName(selectedNote.midi)}</strong>
                {selectedIds.length > 1 && (
                  <span className="text-muted-foreground"> · {selectedIds.length}-note group</span>
                )}
              </div>
              {!isSelectedRest && (
                <Select
                  value={String(selectedPc)}
                  onValueChange={(v) => setSelectedPitchClass(Number(v))}
                >
                  <SelectTrigger className="w-24">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PITCH_NAMES.map((name, i) => (
                      <SelectItem key={i} value={String(i)}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {!isSelectedRest && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => transpose(1)}
                    className="gap-1"
                  >
                    <ChevronUp className="h-3 w-3" /> Semi
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => transpose(-1)}
                    className="gap-1"
                  >
                    <ChevronDown className="h-3 w-3" /> Semi
                  </Button>
                </>
              )}
              <Select value={selectedNote.value ?? ""} onValueChange={(v) => setSelectedValue(v)}>
                <SelectTrigger className="w-44">
                  <SelectValue placeholder="Assign rhythm…" />
                </SelectTrigger>
                <SelectContent>
                  {NOTE_VALUE_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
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
                {rhythmLock && <span className="ml-1">· 🔒 Locked</span>}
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
              <Button size="sm" variant="outline" onClick={() => transposeAll(12)}>
                +8va
              </Button>
              <Button size="sm" variant="outline" onClick={() => transposeAll(-12)}>
                −8va
              </Button>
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
                · {notes.filter((n) => n.value).length} assigned · {totalAssignedBeats.toFixed(2)}{" "}
                beats
              </span>
            )}
          </span>
        </div>
      </footer>
    </div>
  );
}
