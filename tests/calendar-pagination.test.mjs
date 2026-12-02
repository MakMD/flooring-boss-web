import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mergeCalendarProjects, readCalendarPages } from "../src/utils/calendarPagination.js";

test("pagination continues through server-capped pages without skipping rows", async () => {
  const records = Array.from({ length: 511 }, (_, id) => ({ id }));
  const starts = [];
  const result = await readCalendarPages(async (from, to) => {
    starts.push(from);
    return { data: records.slice(from, Math.min(to + 1, from + 100)) };
  });
  assert.deepEqual(result, records);
  assert.deepEqual(starts, [0, 100, 200, 300, 400, 500, 511]);
});

test("page failures reject rather than returning a partial week", async () => {
  const error = new Error("Page failed");
  await assert.rejects(readCalendarPages(async from => from
    ? { error } : { data: [{ id: 1 }] }), error);
});

test("calendar merges unique addresses using bounded requests", async () => {
  const ids = Array.from({ length: 121 }, (_, id) => String(id));
  const batches = [];
  const result = await mergeCalendarProjects([{ id: 0 }], [...ids, "80", "0"], async batch => {
    batches.push(batch.length);
    return batch.map(id => ({ id }));
  });
  assert.deepEqual(batches, [50, 50, 20]);
  assert.equal(result.length, 121);
  assert.deepEqual(result[0], { id: 0 });
});

test("crew queries use date overlap and a unique pagination order", () => {
  for (const path of ["../src/Pages/CalendarPage.jsx", "../src/components/AssignedWorkers/AssignedWorkers.jsx"]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.match(source, /\.lte\("start_date", (?:end(?:Date)?|lastDay)\)\.gte\("end_date", (?:start(?:Date)?|firstDay)\)\s*[^;]*?\.order\("id"\)\.range\(from, to\)/);
  }
});

test("install contract protects the probe and checks assignment access before locks", () => {
  const sql = readFileSync(new URL("../docs/work-crew-install.sql", import.meta.url), "utf8");
  assert.doesNotMatch(sql, /CREATE FUNCTION public.is_work_crew/);
  assert.match(sql, /AFTER INSERT ON public.work_types/);
  assert.match(sql, /writes_enabled AND pilot_admin_id = auth.uid\(\) FOR SHARE/);
  assert.match(sql, /Only new pilot work supports crews/);
  assert.match(sql, /BEFORE UPDATE OF person_id, date, payment_amount ON public.work_types/);
  const completion = sql.split("CREATE FUNCTION public.complete_work_assignment")[1].split("$$;")[0];
  assert.ok(completion.indexOf("Assignment unavailable") < completion.indexOf("FOR UPDATE"));
  assert.ok(completion.indexOf("Assignment unavailable") < completion.indexOf("require_work_crew_writes()"));
  assert.match(sql, /writes_enabled boolean NOT NULL DEFAULT false/);
  assert.match(sql, /WHERE singleton AND writes_enabled FOR SHARE/);
  assert.match(sql.split("CREATE FUNCTION public.save_work_crew")[1].split("$$;")[0], /PERFORM public.require_work_crew_writes\(\)/);
});
