import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseConflicts, type MergeSegment } from "../../src/services/merge/conflict-hunks.js";
import { MergeHistory, undoRedoKey } from "../src/merge/merge-history.js";

const text = "a\n<<<<<<< local\nx\n=======\ny\n>>>>>>> confluence\nb\n<<<<<<< local\nu\n=======\nv\n>>>>>>> confluence\n";
const choices = (segments: MergeSegment[]) => segments.filter((s) => s.kind === "conflict").map((s) => (s.kind === "conflict" ? s.choice : undefined));
const conflicts = (segments: MergeSegment[]) => segments.filter((s) => s.kind === "conflict");

describe("MergeHistory", () => {
  it("annule puis rétablit un choix", () => {
    let segments = parseConflicts(text);
    const history = new MergeHistory();
    assert.equal(history.apply(segments, () => void (conflicts(segments)[0].choice = "local")), true);
    assert.equal(history.apply(segments, () => void (conflicts(segments)[1].choice = "remote")), true);
    assert.deepEqual(choices(segments), ["local", "remote"]);

    segments = history.undo(segments)!;
    assert.deepEqual(choices(segments), ["local", undefined]);
    segments = history.undo(segments)!;
    assert.deepEqual(choices(segments), [undefined, undefined]);
    assert.equal(history.undo(segments), undefined);

    segments = history.redo(segments)!;
    assert.deepEqual(choices(segments), ["local", undefined]);
    segments = history.redo(segments)!;
    assert.deepEqual(choices(segments), ["local", "remote"]);
    assert.equal(history.redo(segments), undefined);
  });

  it("ignore un choix sans effet et vide « Rétablir » après un nouveau choix", () => {
    let segments = parseConflicts(text);
    const history = new MergeHistory();
    history.apply(segments, () => void (conflicts(segments)[0].choice = "local"));
    assert.equal(history.apply(segments, () => void (conflicts(segments)[0].choice = "local")), false);
    segments = history.undo(segments)!;
    history.apply(segments, () => void (conflicts(segments)[1].choice = "remote"));
    assert.equal(history.redo(segments), undefined);
    assert.deepEqual(choices(history.undo(segments)!), [undefined, undefined]);
  });

  it("clear oublie l'historique", () => {
    const segments = parseConflicts(text);
    const history = new MergeHistory();
    history.apply(segments, () => void (conflicts(segments)[0].choice = "local"));
    history.clear();
    assert.equal(history.undo(segments), undefined);
  });
});

describe("undoRedoKey", () => {
  const key = (k: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "shiftKey" | "altKey", boolean>> = {}) =>
    undoRedoKey({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });

  it("reconnaît Ctrl/Cmd+Z, Ctrl+Y et Ctrl+Maj+Z", () => {
    assert.equal(key("z", { ctrlKey: true }), "undo");
    assert.equal(key("z", { metaKey: true }), "undo");
    assert.equal(key("Z", { ctrlKey: true, shiftKey: true }), "redo");
    assert.equal(key("y", { ctrlKey: true }), "redo");
  });

  it("ignore les autres touches", () => {
    assert.equal(key("z"), undefined);
    assert.equal(key("z", { ctrlKey: true, altKey: true }), undefined);
    assert.equal(key("a", { ctrlKey: true }), undefined);
  });
});
