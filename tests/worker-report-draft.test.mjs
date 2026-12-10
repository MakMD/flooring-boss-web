import assert from "node:assert/strict";
import test from "node:test";
import {
  captureWorkerReportDraft, discardWorkerReportDraft, readWorkerReportDraft,
  restoreWorkerReportDraft, saveWorkerReportDraft, workerReportDraftKey,
} from "../src/utils/workerReportDraft.js";

test("a recovered draft retains zero and uploaded photos while preserving newer unrelated changes", () => {
  const base = { revision: 2, completed_sqft: 15, materials_shortage: false,
    material_photo_paths: ["before"], photo_comments: { before: "Original" } };
  const draft = captureWorkerReportDraft(base, {
    ...base, completed_sqft: "0", material_photo_paths: [],
    photo_comments: { attached: "Uploaded comment", pending: "Pending comment" },
  }, [{ path: "attached" }, { path: "pending" }], new Set(["attached"]));
  assert.equal(draft.revision, 2);
  assert.equal(draft.pendingPhotos, 1);
  assert.deepEqual(draft.fields, { completed_sqft: "0" });
  assert.deepEqual(draft.addedPaths, ["attached"]);
  assert.deepEqual(draft.removedPaths, ["before"]);
  const latest = { ...base, revision: 3, materials_shortage: true,
    materials_shortage_note: "Adhesive", material_photo_paths: ["before", "newer"],
    photo_comments: { before: "Original", newer: "Another session" } };
  const restored = restoreWorkerReportDraft(latest, draft);
  assert.equal(restored.revision, 3);
  assert.equal(restored.completed_sqft, "0");
  assert.equal(restored.materials_shortage, true);
  assert.deepEqual(restored.material_photo_paths, ["newer", "attached"]);
  assert.deepEqual(restored.photo_comments, { newer: "Another session", attached: "Uploaded comment" });
});

test("report drafts are scoped by worker, work and day and saving cannot clear another tab's draft", () => {
  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  try {
    const first = workerReportDraftKey("worker-1", 7, "2026-12-07");
    const second = workerReportDraftKey("worker-1", 7, "2026-12-08");
    const another = workerReportDraftKey("worker-2", 7, "2026-12-07");
    const draft = { revision: 0, pendingPhotos: 0, fields: {}, comments: {}, addedPaths: [], removedPaths: [] };
    assert.equal(saveWorkerReportDraft(first, draft, "tab-a"), true);
    assert.equal(readWorkerReportDraft(second), null);
    assert.equal(readWorkerReportDraft(another), null);
    saveWorkerReportDraft(first, draft, "tab-b");
    discardWorkerReportDraft(first, "tab-a");
    assert.equal(readWorkerReportDraft(first).owner, "tab-b");
    discardWorkerReportDraft(first, "tab-b");
    assert.equal(readWorkerReportDraft(first), null);
  } finally {
    delete globalThis.localStorage;
  }
});
