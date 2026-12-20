import test from "node:test";
import assert from "node:assert/strict";
import { errorDetails, scanReport, savedReport, installDiagnostics, recordScan } from "../src/utils/diagnostics.js";

test("diagnostics retain the failing module and position without URL, error text or session", () => {
  const details = errorDetails({name: "TypeError", message: "private",
    stack: "at view (https://private.test/src/Pages/CalendarPage.jsx?t=123:27:4)"}, "JS");
  assert.deepEqual(details, {tags: ["JS","TypeError","CalendarPage"], metrics: {line: 27, column: 4}});
});

test("scan diagnostics carry evidence locations and types, not OCR values", () => {
  const event = scanReport({
    metadata: {duration_ms: 431, images_processed: 2, document_analysis: "failed"},
    evidence: [{template: "floor_show", fields: {address: "private"}}],
    issues: [{code: "LINE_MATH_MISMATCH", severity: "review", path: "work_types.i2-r5.amount", message: "private"}],
  }, { rows: [{category: "labor", notes: "private"}], materials: [], unresolved: [{text: "private"}] });
  assert.equal(event.kind, "review");
  assert.equal(event.metrics.issueRow, 5);
  assert.equal(event.metrics.page, 2);
  assert.equal(event.metrics.unresolved, 1);
  assert.ok(event.tags.includes("SEMANTIC_failed"));
  assert.ok(event.tags.includes("LINE_MATH_MISMATCH"));
  assert.ok(!JSON.stringify(event).includes("private"));
  assert.equal(scanReport({}, {rows: [], materials: [], unresolved: []}).kind,"scan");
});

test("saved corrections only include categories and counts", () => {
  const event = savedReport({pending_work_types: [{
    name: "private", scanName: "prior", notes: "private", scanNotes: "", excluded: false, scanExcluded: true, amountEdit: "952.14",
  }], scan_review: {appliedFields: {address: "prior"}}, address: "private"});
  assert.deepEqual(event.tags, ["EDIT_renamed","EDIT_notes","EDIT_selection","EDIT_amount","EDIT_address"]);
  assert.deepEqual(event.metrics, {selected: 1, renamed: 1, editedRow: 1, notes: 1, selection: 1, amount: 1});
});

test("signed-out sessions skip logs, repeated errors are throttled, transport failures are isolated", () => {
  const calls = [];
  globalThis.window = new EventTarget();
  globalThis.location = { pathname: "/address/12345" };
  let auth;
  const dispose = installDiagnostics({
    auth: {onAuthStateChange(fn) { auth = fn; return {data: {subscription: {unsubscribe(){}}}}; }},
    rpc(name, payload) { calls.push(payload); return Promise.reject(new Error("offline")); },
  });
  try {
    const fire = () => window.dispatchEvent(new CustomEvent("fb-api-error",
      {detail: {area:"rest",operation:"addresses",status:400,method:"GET"}}));
    fire();
    assert.equal(calls.length,0);
    auth("SIGNED_IN", {user:{}});
    fire(); fire();
    assert.equal(calls.length,1);
    assert.equal(calls[0].route_in,"address");
    assert.doesNotThrow(() => recordScan("id", () => { throw Error("bad response"); }));
    window.navigator = { onLine: false };
    window.dispatchEvent(new CustomEvent("fb-api-error",
      {detail: {area:"auth",operation:"token",status:0,method:"POST"}}));
    assert.deepEqual(calls.pop().tags_in, ["API","auth","POST","token","OFFLINE"]);
    window.dispatchEvent(new Event("vite:preloadError"));
    assert.deepEqual(calls.pop().tags_in, ["RESOURCE","PRELOAD"]);
    auth("SIGNED_OUT", null);
    recordScan("id", () => ({kind:"failed",tags:["PREPARE"]}));
    assert.equal(calls.length,1);
  } finally {
    dispose();
    delete globalThis.window;
    delete globalThis.location;
  }
});
