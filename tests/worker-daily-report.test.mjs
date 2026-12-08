import { formatWorkerDate } from "../src/utils/workerDate.js";
import assert from "node:assert/strict";
import test from "node:test";
import { selectedPhotoComments, readWorkerDailyReports, dailyReportPayload, workerReportPhotoKind, workerReportPhotoPath } from "../src/utils/workerDailyReport.js";

test("damage photos stay distinct from material photos within the existing Storage path", () => {
  const worker = "11111111-1111-4111-8111-111111111111";
  const day = "2026-12-06";
  const damage = workerReportPhotoPath(worker, 123, day, "jpg", "damage");
  const material = workerReportPhotoPath(worker, 123, day, "png", "materials");
  const storagePattern = /^[0-9a-f-]{36}\/[0-9]{1,19}\/[0-9]{4}-[0-9]{2}-[0-9]{2}\/[0-9a-f-]{36}\.(jpg|png|webp|avif)$/;
  assert.match(damage, storagePattern);
  assert.match(material, storagePattern);
  assert.equal(workerReportPhotoKind(damage), "damage");
  assert.equal(workerReportPhotoKind(material), "materials");
  const oldPhoto = worker + "/123/" + day + "/aabbccdd-1122-4378-8123-455566667777.jpg";
  assert.equal(workerReportPhotoKind(oldPhoto), "materials");
  const payload = dailyReportPayload({ materials: "Existing note" }, [oldPhoto, damage]);
  assert.equal(payload.materials, "Existing note");
  assert.deepEqual(payload.material_photo_paths, [oldPhoto, damage]);
});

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

test("tool photos keep their category and comments stay keyed to the retained photo", () => {
  const tool = workerReportPhotoPath("worker", 10, "2026-12-08", "jpg", "tools");
  const damage = workerReportPhotoPath("worker", 10, "2026-12-08", "jpg", "damage");
  assert.equal(workerReportPhotoKind(tool), "tools");
  assert.equal(workerReportPhotoKind(damage), "damage");
  assert.deepEqual(selectedPhotoComments([tool], { [tool]: "  Mixer  ", [damage]: "Removed" }), { [tool]: "Mixer" });
});

test("older report schemas keep working and unrelated failures are not retried", async () => {
  const seen = [];
  const legacy = await readWorkerDailyReports(async columns => {
    seen.push(columns);
    return columns.includes("photo_comments")
      ? { error: { code: "42703", message: "column worker_daily_updates.photo_comments does not exist" } }
      : { data: [{ id: 1 }] };
  });
  assert.deepEqual(legacy.data, [{ id: 1 }]);
  assert.equal(legacy.supportsComments, false);
  assert.equal(seen.length, 2);
  const error = { code: "42501", message: "permission denied" };
  assert.equal((await readWorkerDailyReports(async () => ({ error }))).error, error);
});

test("worker date labels agree for a scheduled day and a timestamp in Alberta", () => {
  assert.match(formatWorkerDate("2026-12-07"), /^7 грудня 2026/);
  assert.equal(formatWorkerDate("2026-12-07"), formatWorkerDate("2026-12-08T02:00:00Z"));
  assert.match(formatWorkerDate("2026-12-08T08:00:00Z"), /^8 грудня 2026/);
});
