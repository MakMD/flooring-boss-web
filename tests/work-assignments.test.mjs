import test from "node:test";
import { calendarWorkers, calendarProjectsOnDay, calendarSummary } from "../src/utils/calendarView.js";
import { calendarWorkRows } from "../src/utils/calendarWork.js";
import assert from "node:assert/strict";
import { activeWorkAssignmentsOnDay, assignmentPanelRows, mergeWorkerSchedule, workerServiceTimeOnDay, workerTaskOnDay } from "../src/utils/workAssignments.js";

const crew = {
  id: 4,
  person_id: 1,
  date: "2026-11-17",
  work_assignments: [
    { work_type_id: 4, person_id: 1, start_date: "2026-11-16", end_date: "2026-11-18", status: "active" },
    { work_type_id: 4, person_id: 2, start_date: "2026-11-17", end_date: "2026-11-17", status: "active" },
  ],
};
const ids = (work, date, options) => activeWorkAssignmentsOnDay(work, date, options).map(row => row.person_id);

test("crew periods include both boundaries without duplicating the job", () => {
  assert.deepEqual(ids(crew, "2026-11-15"), []);
  assert.deepEqual(ids(crew, "2026-11-16"), [1]);
  assert.deepEqual(ids(crew, "2026-11-17"), [1, 2]);
  assert.deepEqual(ids(crew, "2026-11-18"), [1]);
  assert.deepEqual(ids(crew, "2026-11-19"), []);
  assert.deepEqual([...new Set(activeWorkAssignmentsOnDay(crew, "2026-11-17").map(row => row.work_type_id))], [4]);
});

test("history is not active scheduling and an empty crew restores the legacy assignment", () => {
  const remaining = { ...crew, work_assignments: [{ ...crew.work_assignments[0], status: "completed" }, crew.work_assignments[1]] };
  assert.deepEqual(ids(remaining, "2026-11-17"), [2, 1]);
  assert.deepEqual(ids({ ...crew, work_assignments: [] }, "2026-11-17"), [1]);
  assert.deepEqual(ids({ ...crew, status: "Ready" }, "2026-11-17"), []);
});

test("legacy jobs retain single dates and only fall back when the screen opts in", () => {
  const old = { id: 4, person_id: 1, date: "2026-11-17" };
  assert.deepEqual(ids(old, "2026-11-17"), [1]);
  assert.deepEqual(ids({ ...old, date: null }, "2026-11-17"), []);
  assert.deepEqual(ids({ ...old, date: null }, "2026-11-17", { legacyOrderDate: "2026-11-17" }), [1]);
});

test("calendar renders one work with both workers on their overlapping day", () => {
  const event = { date: "2026-11-17", work_types: [{
    ...crew,
    work_assignments: [
      { ...crew.work_assignments[0], people: { name: "Ivan" } },
      { ...crew.work_assignments[1], people: { name: "Oleh" } },
    ],
  }] };
  assert.deepEqual(calendarWorkers(event), ["Ivan", "Oleh"]);
  assert.deepEqual(calendarWorkers({ ...event, date: "2026-11-18" }), ["Ivan"]);
  assert.deepEqual(calendarSummary([event]), { total: 1, unassigned: 0 });
  assert.equal(calendarWorkRows(event).length, 1);
  assert.equal(calendarWorkRows(event)[0].worker, "Ivan, Oleh");
});

test("crew project appears outside the order date without duplicating cards", () => {
  const project = { id: 10, date: "2026-11-10", work_types: [crew] };
  assert.equal(calendarProjectsOnDay([project], "2026-11-17").length, 1);
  assert.equal(calendarProjectsOnDay([project], "2026-11-18")[0].date, "2026-11-10");
  assert.equal(calendarProjectsOnDay([project], "2026-11-19").length, 0);
});

test("old crew markers do not remove an established legacy worker", () => {
  const work = { id: 4, person_id: 1, date: "2026-11-17", work_crews: { revision: 3 }, work_assignments: [] };
  assert.deepEqual(ids(work, "2026-11-17"), [1]);
  assert.equal(calendarWorkers({ date: work.date, work_types: [work] }).length, 1);
});

test("calendar plan and print use the assignment day with history excluded", () => {
  const work = { ...crew, work_crews: { revision: 3 }, work_assignments: [
    ...crew.work_assignments.map((row, index) => ({ ...row, people: { name: index ? "Oleh" : "Ivan" } })),
    { ...crew.work_assignments[1], status: "cancelled", people: { name: "Old" } },
  ] };
  const event = { date: "2026-11-10", work_types: [work] };
  assert.deepEqual(calendarSummary([event], ["2026-11-18"]), { total: 1, unassigned: 0 });
  assert.equal(calendarWorkRows(event, "2026-11-18")[0].worker, "Ivan");
  assert.equal(calendarWorkRows(event, "2026-11-18")[0].date, "2026-11-18");
});

test("Assigned Workers combines an additional period and legacy date without duplicate jobs", () => {
  const work = { ...crew, people: { name: "Ivan" }, work_assignments: [
    { ...crew.work_assignments[1], people: { name: "Oleh" } },
  ] };
  const rows = assignmentPanelRows([work], [{ work_types: work }], "2026-11-16", "2026-11-18", false);
  assert.deepEqual(rows.map(row => [row.person_id, row.date]), [[2, "2026-11-17"], [1, "2026-11-17"]]);
  assert.deepEqual(calendarWorkers({ date: work.date, work_types: [work] }), ["Oleh", "Ivan"]);
});

test("Assigned Workers loads an explicit range even when the legacy source is outside the week", () => {
  const work = { ...crew, date: "2026-11-10", addresses: { date: "2026-11-10" } };
  const rows = assignmentPanelRows([], [{ work_types: work }], "2026-11-18", "2026-11-19", false);
  assert.deepEqual(rows.map(row => [row.person_id, row.date]), [[1, "2026-11-18"]]);
});

test("the worker calendar merges the primary range and preserves the report workflow", () => {
  const original = { id: 4, date: "2026-11-10", latestReport: { id: 7 } };
  const [task] = mergeWorkerSchedule([original], [{ ...crew.work_assignments[0], work_types: crew }]);
  assert.equal(task.date, "2026-11-10");
  assert.equal(task.latestReport.id, 7);
  assert.equal(task.scheduleOnly, undefined);
  assert.equal(workerTaskOnDay(task, "2026-11-10"), false);
  assert.equal(workerTaskOnDay(task, "2026-11-16"), true);
  assert.equal(workerTaskOnDay(task, "2026-11-18"), true);
  assert.equal(workerTaskOnDay(task, "2026-11-19"), false);
});

test("an additional worker sees a read-only card even with no legacy jobs", () => {
  const work = {
    ...crew,
    addresses: { address: "Example", date: "2026-11-17", service_time: "12:15:00", ai_translation: "Keep oak trim", builders: {
      name: "Builder", instructions: "Use side door", instruction_image_url: "https://example.com/plan.png",
    } },
    work_type_templates: { name: "Install" },
  };
  const [task] = mergeWorkerSchedule([], [{ ...crew.work_assignments[1], work_types: work }]);
  assert.equal(task.scheduleOnly, true);
  assert.equal(task.address, "Example");
  assert.equal(task.builder_name, "Builder");
  assert.equal(task.builder_instructions, "Use side door");
  assert.equal(task.builder_instruction_image_url, "https://example.com/plan.png");
  assert.equal(task.task_name, "Install");
  assert.equal(Object.hasOwn(task, "project_instructions"), false);
  assert.equal(workerServiceTimeOnDay(task, "2026-11-17"), "12:15:00");
  assert.equal(workerServiceTimeOnDay(task, "2026-11-18"), null);
  assert.equal(workerTaskOnDay(task, "2026-11-17"), true);
  assert.equal(workerTaskOnDay(task, "2026-11-18"), false);
});
