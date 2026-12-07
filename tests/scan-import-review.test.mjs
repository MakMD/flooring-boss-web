import test from "node:test";
import assert from "node:assert/strict";
import { applyScanFields, scanImportReview, scannedProjectSaveMessage, scannedRowAmount, verifyScannedProjectSchema } from "../src/utils/scanImportReview.js";

test("scanned project save checks the schema without reading project rows", async () => {
  const probe = error => ({ from(table) {
    assert.equal(table, "addresses");
    return { select(field) {
      assert.equal(field, "scan_import_id");
      return { async limit(count) { assert.equal(count, 0); return { error }; } };
    } };
  } });
  await verifyScannedProjectSchema(probe(null));
  await assert.rejects(verifyScannedProjectSchema(probe({ code: "42703" })), /ще не ввімкнено/);
  assert.equal(scannedProjectSaveMessage({ code: "PGRST202" }), scannedProjectSaveMessage({ code: "42703" }));
  assert.equal(scannedProjectSaveMessage({ code: "42501", message: "Write denied" }), "Write denied");
});
import { importedWorkAmount } from "../src/utils/workDetails.js";
import { buildResult } from "../supabase/functions/scan-work-order/index.ts";

test("the PDF import review distinguishes labor area, material quantity and explicit amounts", () => {
  const review = scanImportReview({ work_types: [
    { name: "Install LVP", category: "labor", quantity: 250.5, unit: "SF", sq_ft: 250.5, amount: null },
    { name: "Boxes", category: "material", quantity: 4, unit: "BOX", amount: 48 },
    { name: "Underlay", category: "material", quantity: 300, unit: "SF", sq_ft: 300 },
  ] });
  assert.equal(review.plannedArea, 250.5);
  assert.deepEqual(review.rows.map((row) => row.excluded), [false, true, true]);
  assert.deepEqual(review.rows.map((row) => row.quantityLabel), ["250.5 SF", "4 BOX", "300 SF"]);
  assert.notEqual(review.rows[0].categoryLabel, review.rows[1].categoryLabel);
  assert.deepEqual(review.rows.map(importedWorkAmount), [null, 48, null]);
  assert.equal(review.needsReview, false);
});

test("multiple labor lines require manual review even if their areas match", () => {
  const review = scanImportReview({ work_types: [
    { name: "Removal", category: "labor", sq_ft: 180 },
    { name: "Install LVP", category: "labor", sq_ft: 180 },
  ] });
  assert.equal(review.plannedArea, null);
  assert.equal(review.needsReview, true);
  assert.equal(review.issues.length, 1);
});

test("only actionable server issues reach the review, including legacy warnings as a fallback", () => {
  const review = scanImportReview({
    work_types: [{ name: "Install LVP" }],
    needs_review: true,
    issues: [
      { severity: "info", message: "Informational" },
      { severity: "review", message: "Confirm planned date" },
      { severity: "review", message: "Confirm planned date" },
    ],
  });
  assert.deepEqual(review.issues, ["Confirm planned date"]);
  assert.equal(review.needsReview, true);
  assert.deepEqual(scanImportReview({ items: [{ description: "Repair" }], warnings: ["Review"] }).issues, ["Review"]);
  assert.equal(scanImportReview({ items: [] }).needsReview, true);
  assert.equal(scanImportReview({ items: [{ name: "Repair" }] }, true).needsReview, true);
});

test("a new scan clears unchanged prior OCR fields and preserves manually corrected fields", () => {
  const { next, appliedFields, clearedFields } = applyScanFields({
    address: "Old address",
    date: "2026-12-01",
    total_amount: 0,
    builder_id: "21",
    planned_sqft: "250",
    scan_review: { appliedFields: {
      address: "Old address",
      date: "2026-12-01",
      total_amount: 0,
      builder_id: 20,
      planned_sqft: "250",
    } },
  }, { address: "New address", date: null, total_amount: null, builder_id: undefined, planned_sqft: null });
  assert.deepEqual(appliedFields, { address: "New address" });
  assert.equal(next.date, "");
  assert.equal(next.total_amount, "");
  assert.equal(next.planned_sqft, "");
  assert.equal(next.builder_id, "21");
  assert.equal(clearedFields, true);
});

test("reviewed money remains independent of area and can be cleared or corrected to zero", () => {
  const row = { sq_ft: 600, amount: 48 };
  assert.equal(scannedRowAmount(row), 48);
  assert.equal(scannedRowAmount({ ...row, amountEdit: "" }), null);
  assert.equal(scannedRowAmount({ ...row, amountEdit: "0" }), 0);
  assert.equal(scannedRowAmount({ ...row, amountEdit: "42,50" }), 42.5);
  assert.equal(scannedRowAmount({ sq_ft: 600 }), null);
});

test("Installation Costs imports five labor sublines and keeps their notes with the correct work", () => {
  const row = (id, label, name, quantity, unit, rate = "", amount = "", category = "material") => ({
    printed_line_id: String(id), name, description: "", category, area: "", quantity_raw: quantity,
    unit_raw: unit, rate_raw: rate, amount_raw: amount, raw_text: `Line #${id} ${label} ${quantity} ${unit} ${name} ${rate} ${amount}`,
  });
  const header = {
    is_work_order: true, multiple_orders: false, template: "installation_costs",
    page_number: 1, page_count: 2, full_page_visible: true, all_rows_readable: true,
    order_number: "WO-123", builder_name: "Example Builder", store_name: "",
    address: "Unit B, 123 Example Street", document_type: "Address",
    install_date_raw: "", date_source: "unknown", date_format: "unknown",
    labor_total_raw: "", labor_total_scope: "unknown", uncertainties: [],
  };
  const result = buildResult([
    { image: 1, pdfGroup: 0, page: { ...header, rows: [
      row(1, "Materials", "LVP product", "960.54", "SF"),
      row(1, "Labour", "Installation of LVT/LVP - Renovation", "958.08", "SF", "1.75", "1676.64"),
      row(2, "Materials", "Reducer", "1", "EA"),
      row(3, "Labour", "General Prep Work", "964", "SF", "0.35", "337.40"),
      row(4, "Labour", "Appliance Manipulation Per Piece", "5", "EA", "50", "250"),
      row(5, "Materials", "Flush Stair Nosing", "12", "EA"),
      row(5, "Labour", "Install on Treads, Risers, Stringers, and Capping", "12", "EA", "100", "1200", "accessory"),
      row(6, "Materials", "MDF Capping", "36", "LF"),
      row(6, "Labour", "LF", "", "LF", "", "", "labor"),
      row(7, "Labour", "Remove and Dispose Carpet Per Step", "12", "EA", "15", "180"),
    ], instructions: [
      { row_index: 4, scope: "work", original: "Floor leveling and sanding; installer to supply floor leveler.", ukrainian: "Вирівняти й відшліфувати підлогу. Суміш надає монтажник." },
      { row_index: 5, scope: "work", original: "Water or gas lines NOT INCLUDED.", ukrainian: "Водяні та газові лінії не включено." },
    ] } },
    { image: 2, pdfGroup: 0, page: { ...header, page_number: 2, order_number: "", address: "",
      labor_total_raw: "$3,644.04", labor_total_scope: "order", rows: [], instructions: [],
    } },
  ]);

  const review = scanImportReview(result);
  const selected = review.rows.filter(item => !item.excluded);
  assert.deepEqual(selected.map(item => item.name), [
    "Installation of LVT/LVP - Renovation", "General Prep Work", "Appliance Manipulation Per Piece",
    "Install on Treads, Risers, Stringers, and Capping", "Remove and Dispose Carpet Per Step",
  ]);
  assert.deepEqual(selected.map(item => item.amount), [1676.64, 337.40, 250, 1200, 180]);
  assert.equal(selected[0].sq_ft, 958.08);
  assert.equal(result.validation.calculated_labor_total, 3644.04);
  assert.equal(result.validation.printed_labor_total, 3644.04);
  assert.equal(result.date, "");
  assert.equal(result.instructions.length, 2);
  assert.match(selected[1].notes, /Суміш надає монтажник/);
  assert.equal(selected[2].notes, "Водяні та газові лінії не включено.");
  assert.equal(selected[3].notes, "");
  assert.ok(!result.issues.some(issue => issue.code === "DUPLICATE_LINE_ID" || issue.code === "ROW_CONFLICT"));
});

test("general instructions and ambiguous charges are not silently attached or selected as labor", () => {
  const result = scanImportReview({
    work_types: [{ id: "job-1", name: "Repair", category: "labor" }, { id: "mixed", name: "Mixed charge", category: "unknown" }],
    instructions: [
      { work_type_id: "job-1", scope: "general", original: "Ring the doorbell.", ukrainian: "Подзвонити у двері." },
      { work_type_id: "job-1", scope: "work", original: "Do not sand.", ukrainian: "" },
    ],
  });
  assert.equal(result.rows[0].notes, "[Потрібен переклад] Оригінал: Do not sand.");
  assert.equal(result.rows[1].excluded, true);
  assert.equal(result.needsReview, true);
});
