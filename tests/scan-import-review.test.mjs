import test from "node:test";
import assert from "node:assert/strict";
import { applyScanFields, scanImportReview, scannedRowAmount } from "../src/utils/scanImportReview.js";
import { importedWorkAmount } from "../src/utils/workDetails.js";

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
