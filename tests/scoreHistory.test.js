import { describe, expect, it } from "vitest";
import { createHistory, push, undo, redo, canUndo, canRedo, MAX_HISTORY } from "@/lib/scoreHistory";

describe("scoreHistory", () => {
  it("pushes states onto the present and clears future", () => {
    let h = createHistory([]);
    h = push(h, [1]);
    h = push(h, [1, 2]);
    expect(h.present).toEqual([1, 2]);
    expect(h.future).toEqual([]);
    expect(canUndo(h)).toBe(true);
    expect(canRedo(h)).toBe(false);
  });

  it("undo moves present to future and restores the previous state", () => {
    let h = createHistory(0);
    h = push(h, 1);
    h = push(h, 2);
    h = undo(h);
    expect(h.present).toBe(1);
    expect(h.future).toEqual([2]);
    h = undo(h);
    expect(h.present).toBe(0);
  });

  it("redo replays the future onto present", () => {
    let h = createHistory(0);
    h = push(h, 1);
    h = push(h, 2);
    h = undo(h);
    h = undo(h);
    h = redo(h);
    expect(h.present).toBe(1);
    h = redo(h);
    expect(h.present).toBe(2);
  });

  it("undo/redo at the boundaries are no-ops", () => {
    let h = createHistory(0);
    expect(undo(h)).toBe(h);
    expect(canUndo(h)).toBe(false);

    h = push(h, 1);
    expect(redo(h)).toBe(h);
    expect(canRedo(h)).toBe(false);
  });

  it("covers 50 sequential edits (MAX_HISTORY)", () => {
    let h = createHistory(0);
    for (let i = 1; i <= MAX_HISTORY; i++) h = push(h, i);
    expect(h.past.length).toBe(MAX_HISTORY);
    expect(h.present).toBe(MAX_HISTORY);
  });

  it("capping prunes oldest states, preserves last 50", () => {
    let h = createHistory(0);
    for (let i = 1; i <= MAX_HISTORY + 5; i++) h = push(h, i);
    expect(h.past.length).toBe(MAX_HISTORY);
    let popped = h;
    for (let i = 0; i < MAX_HISTORY - 1; i++) popped = undo(popped);
    expect(popped.present).toBe(6);
  });

  it("pushing after undo clears redo", () => {
    let h = createHistory(0);
    h = push(h, 1);
    h = push(h, 2);
    h = undo(h);
    expect(canRedo(h)).toBe(true);
    h = push(h, 3);
    expect(h.present).toBe(3);
    expect(canRedo(h)).toBe(false);
  });
});
