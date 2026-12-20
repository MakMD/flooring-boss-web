import test from "node:test";
import assert from "node:assert/strict";
import { applyProjectDate, groupProjects } from "../src/utils/projectGroups.js";

test("undated projects remain visible alongside dated pages across New Year", () => {
  const rows = [null, "2026-12-31", "2027-01-01", "2027-01-03", "2026-12-30", null, "2027-01-02"]
    .map((date, id) => ({ id, date }));
  const groups = groupProjects(rows, "2026-12-31");
  assert.deepEqual(groups.undated, [rows[0], rows[5]]);
  assert.deepEqual(groups.today, [rows[1]]);
  assert.deepEqual(groups.tomorrow, [rows[2]]);
  assert.deepEqual(groups.upcoming[0].items, [rows[6], rows[3]]);
  assert.deepEqual(groups.past[0].items, [rows[4]]);
  assert.deepEqual(groupProjects([rows[0]], "2026-12-31").undated, [rows[0]]);
});

test("No date uses SQL IS NULL, clearing it restores all dates", () => {
  const query = { is: (...args) => ["is", ...args], eq: (...args) => ["eq", ...args] };
  assert.deepEqual(applyProjectDate(query, "undated"), ["is", "date", null]);
  assert.equal(applyProjectDate(query, null), query);
  assert.deepEqual(applyProjectDate(query, "2026-12-31"), ["eq", "date", "2026-12-31"]);
});
