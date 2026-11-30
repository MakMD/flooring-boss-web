import test from "node:test";
import assert from "node:assert/strict";
import { activeWorkAssignmentsOnDay } from "../src/utils/workAssignments.js";

const crew = {
  id: 4,
  assignment_mode: "crew",
  person_id: 99,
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

test("finishing one assignment leaves the other active and an empty crew stays empty", () => {
  const remaining = { ...crew, work_assignments: [{ ...crew.work_assignments[0], status: "completed" }, crew.work_assignments[1]] };
  assert.deepEqual(ids(remaining, "2026-11-17"), [2]);
  assert.deepEqual(ids({ ...crew, work_assignments: [] }, "2026-11-17"), []);
  assert.deepEqual(ids({ ...crew, status: "Ready" }, "2026-11-17"), []);
});

test("legacy jobs retain single dates and only fall back when the screen opts in", () => {
  const old = { id: 4, person_id: 1, date: "2026-11-17" };
  assert.deepEqual(ids(old, "2026-11-17"), [1]);
  assert.deepEqual(ids({ ...old, date: null }, "2026-11-17"), []);
  assert.deepEqual(ids({ ...old, date: null }, "2026-11-17", { legacyOrderDate: "2026-11-17" }), [1]);
});
