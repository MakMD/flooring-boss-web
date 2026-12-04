import assert from "node:assert/strict";
import test from "node:test";
import { dailyReportPayload } from "../src/utils/workerDailyReport.js";

test("a daily report retains measured area and all separate fields", () => {
  assert.deepEqual(dailyReportPayload({
    completed_sqft: "125,50",
    damage: " Scratched trim ",
    materials: " 2 boxes ",
    sqft_note: " Living room ",
    work_completed: true,
    company_tools: [{ name: " Saw ", returned: true }, { name: "Laser", returned: false }],
    materials_shortage: true,
    materials_shortage_note: " 1 box of planks ",
  }, ["photo.jpg"]), {
    completed_sqft: 125.5,
    damage: "Scratched trim",
    materials: "2 boxes",
    sqft_note: "Living room",
    work_completed: true,
    company_tools: [{ name: "Saw", returned: true }, { name: "Laser", returned: false }],
    materials_shortage: true,
    materials_shortage_note: "1 box of planks",
    material_photo_paths: ["photo.jpg"],
  });
});

test("reported zero is distinct from an unset measurement", () => {
  assert.equal(dailyReportPayload({ completed_sqft: "0" }, []).completed_sqft, 0);
  assert.equal(dailyReportPayload({}, ["photo.jpg"]).completed_sqft, null);
  assert.throws(() => dailyReportPayload({ damage: "  " }, []));
});

test("daily report rejects invalid measurements and excessive input", () => {
  for (const completed_sqft of ["-1", "1e3", "2.333", "99999999999"]) {
    assert.throws(() => dailyReportPayload({ completed_sqft }, []));
  }
  assert.throws(() => dailyReportPayload({ damage: "x".repeat(2001) }, []));
  assert.throws(() => dailyReportPayload({}, Array(9).fill("photo.jpg")));
  assert.throws(() => dailyReportPayload({ materials_shortage: true }, []));
  assert.throws(() => dailyReportPayload({ company_tools: [{ name: "", returned: true }] }, []));
});

test("completion alone is valid and historical photos are never sent as material photos", () => {
  assert.equal(dailyReportPayload({ work_completed: true }, []).work_completed, true);
  const payload = dailyReportPayload({ photo_paths: ["old.jpg"], tools_returned: "Legacy note" }, []);
  assert.deepEqual(payload.material_photo_paths, []);
  assert.equal(Object.hasOwn(payload, "photo_paths"), false);
  assert.equal(Object.hasOwn(payload, "tools_returned"), false);
});
