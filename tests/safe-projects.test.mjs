import { calendarSummary, calendarUnassigned, filterCalendarEvents } from "../src/utils/calendarView.js";
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectWindow, mergeProjects, projectCoverage } from "../src/utils/projectWindow.js";
import { invoicePreviewCurrent, sameStoredWork } from "../src/utils/billingReview.js";
import { prepareScanFiles } from "../src/utils/scanFiles.js";
import { scanImportReview } from "../src/utils/scanImportReview.js";
import { workerTaskInstructions } from "../src/utils/workerInstructions.js";

const today = "2026-12-19";
const options = { page: 1, size: 40, reset: true, today, date: null, current: () => true };
const dated = (n, date, offset) => Array.from({ length: n }, (_, i) => ({ id: i + offset, date }));
const read = data => async (date, from, to) => ({
  data: data.filter(row => !date || (date === "undated" ? !row.date : row.date === date)).slice(from, to + 1),
});

test("Projects pins Today without losing future, past or undated projects on Load More or restore", async () => {
  const data = [...dated(44, "2026-12-20", 1), ...dated(3, today, 45), ...dated(41, "2026-12-18", 48), ...dated(3, null, 89)];
  let result = await loadProjectWindow(read(data), options);
  let all = result.rows;
  assert.equal(all.length, 43);
  assert.equal(all.filter(row => row.date === today).length, 3);
  const pinnedIds = new Set(all.filter(row => row.date === today).map(row => row.id));
  while (result.more) {
    result = await loadProjectWindow(read(data), { ...options, page: result.page + 1, reset: false, pinnedIds });
    all = mergeProjects(all, result.rows);
  }
  assert.equal(all.length, 91);
  assert.deepEqual(new Set(all.map(x => x.id)), new Set(data.map(x => x.id)));
  const restored = await loadProjectWindow(read(data), { ...options, page: 3 });
  assert.deepEqual(restored.rows, data);
  assert.equal(restored.more, false);
  assert.deepEqual((await loadProjectWindow(read(data), { ...options, date: "undated" })).rows, data.slice(-3));
});

test("Today pages crossing the main window are not double-counted and do not stall pagination", async () => {
  const data = [...dated(100, today, 1), ...dated(18, null, 101)];
  const first = await loadProjectWindow(read(data), options);
  assert.equal(first.rows.length, 100);
  const pinnedIds = new Set(first.rows.map(r => r.id));
  const last = await loadProjectWindow(read(data), { ...options, pinnedIds, page: first.page + 1, reset: false });
  assert.equal(last.page, 3);
  assert.equal(last.more, false);
  assert.deepEqual(mergeProjects(first.rows, last.rows), data);
  const explicit = await loadProjectWindow(read(data), { ...options, date: today });
  assert.equal(explicit.rows.length, 40);
  assert.equal(explicit.more, true);
});

test("Projects ignores stale responses, propagates read failures and stops at the exact boundary", async () => {
  assert.equal(await loadProjectWindow(read([]), { ...options, current: () => false }), null);
  const data = dated(41, today, 1);
  await assert.rejects(loadProjectWindow((date, ...args) => date
    ? { error: new Error("offline") } : read(data)(date, ...args), options), /offline/);
  let calls = 0;
  const result = await loadProjectWindow((...args) => {
    calls++;
    return read(data.slice(0, 40))(...args);
  }, options);
  assert.equal(result.more, false);
  assert.equal(calls, 1);
});

test("Coverage reflects each outstanding job, not completed jobs or inactive crew assignments", () => {
  const assigned = { person_id: 21 };
  const crew = { work_assignments: [{ status: "active" }] };
  const removed = { work_assignments: [{ status: "cancelled" }] };
  assert.equal(projectCoverage([assigned, removed]).label, "Частково 1/2");
  assert.equal(projectCoverage([assigned, crew, { status: "Completed" }]).label, "Призначено");
  assert.equal(projectCoverage([{ status: "Ready" }]).label, "Роботи завершено");
  assert.equal(projectCoverage([removed]).complete, false);
  assert.equal(projectCoverage([]).complete, false);
});

test("Invoice verification keeps intentional exclusions and stops changed, missing or duplicate rows", () => {
  const row = { id: 1, address: "Test", date: today, work_order_number: "101", total_amount: 0, status: "Ready" };
  assert.ok(invoicePreviewCurrent([row], [{ id: 2 }, { ...row }]));
  for (const field of Object.keys(row)) {
    assert.equal(invoicePreviewCurrent([row], [{ ...row, [field]: null }]), false, field);
  }
  assert.equal(invoicePreviewCurrent([row], []), false);
  assert.equal(invoicePreviewCurrent([row, row], [row]), false);
  assert.equal(invoicePreviewCurrent([], [row]), false);
});

test("Stored work checks normalize select IDs but catch changes to money, dates, workers, names and notes", () => {
  const work = { id: 1, address_id: 2, person_id: 3, date: today, payment_amount: 0, notes: "Prep", work_type_template_id: 4 };
  assert.ok(sameStoredWork({ ...work, person_id: "3", work_type_template_id: "4" }, work));
  assert.ok(!sameStoredWork(null, work));
  for (const field of [...Object.keys(work), "custom_name", "line_notes"]) {
    assert.equal(sameStoredWork(work, { ...work, [field]: null }), false, field);
  }
});

test("Unsupported photos and impossible batches fail locally before PDF rendering", async () => {
  const pdf = new File(["test"], "page.pdf", { type: "application/pdf" });
  await assert.rejects(prepareScanFiles([pdf, new File(["x"], "phone.HEIC")]), /HEIC\/HEIF/);
  await assert.rejects(prepareScanFiles(Array(11).fill(pdf)), /10 сторінок/);
  await assert.rejects(prepareScanFiles([pdf, { type: "image/png", name: "big.png", size: 8388609 }]), /8 МіБ/);
  await assert.rejects(prepareScanFiles([{ type: "application/pdf", name: "empty.pdf", size: 0 }]), /PDF/);
});

test("Worker clauses preserve exclusions, dimensions, unknown qualifications and negative instructions", () => {
  const result = workerTaskInstructions("Do NOT silicone over glue or mud.\nUpper bathrooms; Perpendicular to joists\nWater or gas lines are not included.\nBasement landing, 420 SF @ $1.20\nSee plans except room C\nМатеріал · ABC");
  assert.match(result, /Не наносьте силікон/);
  assert.match(result, /Ванні кімнати на верхньому поверсі; Перпендикулярно до балок/);
  assert.match(result, /не входить до роботи/);
  assert.match(result, /Сходовий майданчик у підвалі, 420 SF/);
  assert.match(result, /See plans except room C/);
  assert.doesNotMatch(result, /1\.20|\$|ABC|@/);
});

test("Today alone does not offer an empty load-more. Repeated server pages cannot loop", async () => {
  const data = dated(84, today, 1);
  const result = await loadProjectWindow(read(data), options);
  assert.equal(result.rows.length, 84);
  assert.equal(result.more, false);
  await assert.rejects(loadProjectWindow(async () => ({ data: data.slice(0, 41) }), options), /Repeated/);
});

test("Mixed free text on a prep job gets a warning, preserving the source for review", () => {
  const line_notes = "Water or gas lines NOT INCLUDED";
  const row = { id: "prep", category: "labor", name: "General Prep Work", line_notes, amount: 36 };
  const review = scanImportReview({ work_types: [row] });
  assert.ok(review.issues.some(issue => issue.includes("інструкція може стосуватися іншої роботи")));
  assert.equal(review.rows[0].line_notes, line_notes);
  assert.equal(review.rows[0].amount, 36);
  const correct = scanImportReview({ work_types: [{ ...row, name: "Appliance Manipulation" }] });
  assert.ok(!correct.issues.some(issue => issue.includes("інструкція може стосуватися іншої роботи")));
});

test("Combined photo size is checked before attempting to open a PDF", async () => {
  const photo = { name: "test.png", type: "image/png", size: 8 * 1024 ** 2 };
  await assert.rejects(prepareScanFiles([new File(["test"], "page.pdf"), ...Array(4).fill(photo)]), /24 МіБ/);
});


test("Calendar keeps a partly staffed address visible to the dispatcher for the relevant day and week", () => {
  const event = { id: 1, date: today, project_type: "Address", work_types: [
    { id: 2, person_id: 7 }, { id: 3, date: "2026-12-20", work_assignments: [{ status: "cancelled" }] },
  ] };
  assert.equal(calendarUnassigned(event), false);
  const days = [today, "2026-12-20"];
  assert.equal(calendarSummary([event], days).unassigned, 1);
  assert.deepEqual(filterCalendarEvents([event], { projectTab: "Address", searchQuery: "", selectedBuilder: "All",
    selectedStore: "All", selectedStatus: "All", onlyUnassigned: true, days }), [event]);
  assert.equal(calendarUnassigned({ ...event, calendarDay: days[1] }), true);
  assert.equal(calendarUnassigned({ ...event, dayWorks: [{ id: 2, assignees: [{ id: 7 }] }, { id: 3, assignees: [] }] }), true);
  assert.equal(calendarUnassigned({ ...event, status: "Ready" }, days), false);
  assert.equal(calendarUnassigned({ ...event, work_types: [{ id: 3, status: "Completed" }] }, days), false);
  const covered = { ...event, work_types: [...event.work_types.slice(0, 1), {
    ...event.work_types[1], work_assignments: [{ person_id: 9, status: "active", start_date: days[1], end_date: days[1] }],
  }] };
  assert.equal(calendarUnassigned(covered, days), false);
});
