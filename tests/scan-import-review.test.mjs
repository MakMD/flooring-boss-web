import test from "node:test";
import assert from "node:assert/strict";
import { applyScanFields, scanBuilder, matchScanParty, reconcileScanRows, scanImportReview, scannedProjectSaveMessage, scannedRowAmount, verifyScannedProjectSchema } from "../src/utils/scanImportReview.js";

test("Floor Show uses the installation area once and keeps site instructions on the work", () => {
  const line = (id, name, category, quantity, unit) => ({
    id, name, category, quantity, unit, area: "ALL AREAS", sq_ft: unit === "SF" ? quantity : null,
    sources: [{ image: 1, line: id, raw_text: [name, quantity, unit].join(" ") }],
  });
  const data = {
    reference: "STREETSIDE DEVELOPMENTS CORP", store_name: "THE FLOOR SHOW",
    work_types: [
      line("m", "Vinyl Plank Locking", "material", 614.9, "SF"),
      { ...line("w", "LVP LOCKING LABOR", "labor", 614.9, "SF"), amount: 737.88, rate: 1.20 },
      line("r", "Nature Prints Reducer", "accessory", 1, "EA"),
    ],
    instructions: [
      { scope: "work", work_type_id: "m", original: "Install perpendicular to joists. See plans.", ukrainian: "Перпендикулярно до балок. Див. плани." },
      { scope: "work", work_type_id: "r", original: "Reducer for the mechanical room", ukrainian: "Перехідний профіль для технічного приміщення." },
      { scope: "unknown", original: "Do not Silicone. Silicone is to be done by Streetside", ukrainian: "Не наносити силікон. Це виконує Streetside." },
    ],
  };
  const builders = [{ id: 9, name: "Street Side" }];
  const { match } = scanBuilder(data, builders);
  assert.equal(match?.id, 9);
  const review = scanImportReview(data);
  const selected = review.rows.filter(row => !row.excluded);
  assert.deepEqual(selected.map(scannedRowAmount), [737.88]);
  assert.equal(review.unresolved.length, 0);
  for (const note of data.instructions) assert.ok(selected[0].notes.includes(note.ukrainian));
  assert.doesNotMatch(selected[0].notes, /Nature Prints|737\.88|1\.20/);
  const fields = { planned_sqft: review.prefillArea, builder_id: match.id };
  assert.deepEqual(applyScanFields({}, fields).next, { planned_sqft: 614.9, builder_id: 9 });
  const manual = { planned_sqft: "400", builder_id: 8 };
  assert.deepEqual(applyScanFields(manual, fields).next, manual);
  const repeat = { ...data, issues: [{ code: "VERIFICATION_DISAGREEMENT" }] };
  assert.equal(scanImportReview(repeat).prefillArea, 614.9);
  assert.equal(scanImportReview(repeat).needsReview, true);
  assert.equal(scanImportReview({ ...repeat, work_types: data.work_types.slice(1) }).prefillArea, null);
  const uncertain = id => scanImportReview({ ...data, issues: [{ code: "MISSING_NUMERIC_EVIDENCE", path: "work_types." + id + ".quantity" }] });
  assert.equal(uncertain("r").prefillArea, 614.9);
  assert.equal(uncertain("w").prefillArea, null);
  const multiple = scanImportReview({ ...data, work_types: [...data.work_types, line("w2", "LVP Installation", "labor", 300, "SF")] });
  assert.equal(multiple.prefillArea, null);
  // The product quantity still uniquely identifies the first installation.
  assert.match(multiple.rows[1].notes, /до балок/);
  assert.doesNotMatch(multiple.rows[3].notes, /до балок/);
  assert.deepEqual(multiple.unresolved.map(note => note.original), data.instructions.slice(1).map(note => note.original));
  assert.equal(scanBuilder(data, [...builders, { id: 10, name: "Streetside Developments" }]).match, null);
  assert.equal(scanBuilder({ ...data, builder_name: "Other Homes" }, builders).match, null);
  assert.equal(scanBuilder({ ...data, store_name: "Other" }, builders).match, null);
});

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

test("Ukrainian work text keeps practical measurements and strips prices from the saved notes", () => {
  const rawText = "LOCK LVP/LVT INSTALLATION WITH MATERIAL DELIVERY ALL AREAS 859.14 SF $1.20 $1,030.97";
  const { rows: [row] } = scanImportReview({
    work_types: [{
      id: "i1-r1", category: "labor", name: "Vinyl Plank Locking", area: "ALL AREAS",
      quantity: 859.14, unit: "SF", sq_ft: 859.14, rate: 1.2, amount: 1030.97,
      details_uk: "Монтаж LVP/LVT з доставкою, усі зони, 859,14 кв. фута. Ставка: 1,20; сума 1 030,97",
      sources: [{ raw_text: rawText }],
    }],
    instructions: [{
      scope: "work", work_type_id: "i1-r1", original: "Do not apply silicone over glue.",
      ukrainian: "Не наносити силікон поверх клею. Доставка 5 коробок ($60–80).",
    }],
  });
  assert.equal(row.translation, "Монтаж LVP/LVT з доставкою, усі зони, 859,14 кв. фута.");
  assert.equal(row.notes, row.translation + "\nНе наносити силікон поверх клею. Доставка 5 коробок.");
  assert.equal(row.sources[0].raw_text, rawText);
  assert.equal(row.name, "Монтаж замкового вінілу (LVP)");
  assert.equal(row.rate, 1.2);
  assert.equal(scannedRowAmount(row), 1030.97);
});

test("older scanner output has a Ukrainian gloss for the printed installation and delivery", () => {
  const { rows: [row] } = scanImportReview({ work_types: [{
    name: "Vinyl Plank Locking", category: "labor", area: "ALL AREAS", amount: 1030.97,
    sources: [{ raw_text: "LOCK LVP/LVT INSTALLATION WITH MATERIAL DELIVERY ALL AREAS 859.14 SF $1.20 $1,030.97" }],
  }] });
  assert.equal(row.translation, "Монтаж замкового вінілового покриття LVP/LVT з доставкою матеріалів. Усі зони");
  assert.equal(row.notes, row.translation);
});


test("Floor Show keeps one installation with included delivery, job notes and separately linked materials", () => {
  const material = {
    id: "i1-r1", name: "Fixture Vinyl", category: "material", area: "ALL AREAS",
    quantity: 859.14, unit: "SF", amount: 0, rate: 0,
    sources: [{ image: 1, page: 1, line: "1", raw_text: "Fixture vinyl ALL AREAS 859.14 SF" }],
  };
  const trade = {
    id: "i1-r2", name: "LVP Locking Labor", category: "labor", area: "ALL AREAS",
    quantity: 859.14, unit: "SF", sq_ft: 859.14, rate: 1.2, amount: 1030.97,
    sources: [{ image: 1, page: 1, line: "2", raw_text: "LOCK LVP/LVT INSTALLATION WITH MATERIAL DELIVERY 859.14 SF $1.20 $1,030.97" }],
  };
  const accessory = {
    id: "i1-r3", name: "Fixture stair nosing 4′", category: "miscellaneous", area: "ALL AREAS",
    quantity: 1, unit: "EA", amount: 0, sources: [{ image: 1, page: 1, line: "3" }],
  };
  const instructions = [{
    scope: "work", work_type_id: material.id,
    original: "Install throughout the main floor, upper bathrooms and laundry perpendicular to joists. See plans.",
    ukrainian: "Монтувати на основному поверсі, у верхніх ванних і пральні перпендикулярно до балок. Дивіться плани.",
  }, {
    scope: "work", work_type_id: material.id,
    original: "Silicone to acrylic tub/shower units is required by LVP installer.",
    ukrainian: "Монтажник LVP має герметизувати акрилові ванни й душові блоки.",
  }, {
    scope: "general",
    original: "Do NOT silicone over any glue or mud.",
    ukrainian: "Не наносити силікон поверх клею або бруду.",
  }, {
    scope: "general",
    original: "Tile installer applies grout and carpet installer removes carpet tufts.",
    ukrainian: "Плиточник наносить затирку, монтажник килима прибирає ворс.",
  }];
  const { rows, plannedArea } = scanImportReview({ work_types: [material, trade, accessory], instructions });
  assert.equal(plannedArea, 859.14);
  assert.deepEqual(rows.filter(row => !row.excluded).map(scannedRowAmount), [1030.97]);
  assert.match(rows[1].notes, /перпендикулярно до балок/);
  assert.match(rows[1].notes, /Монтажник LVP має герметизувати/);
  assert.doesNotMatch(rows[1].notes, /\$/);
  assert.equal(rows.length, 3);
  assert.match(rows[1].notes, /з доставкою матеріалів/);
  assert.doesNotMatch(rows[1].notes, /Fixture|Матеріал ·|Комплектуючі ·|859\.14 SF/);
  assert.deepEqual(rows[1].materials.map(item => [item.kind, item.work_id]), [["material", trade.id], ["accessory", trade.id]]);
  assert.equal(rows[0].excluded, true);
  assert.equal(rows[2].excluded, true);

  const withExistingDelivery = { ...trade, id: "i1-r4", name: "Material Delivery", quantity: 1, unit: "EA", sq_ft: null };
  const secondInstall = { ...trade, id: "i1-r5", name: "LVP Installation — Basement", area: "BASEMENT" };
  const duplicateCheck = scanImportReview({ work_types: [material, trade, accessory, withExistingDelivery, secondInstall], instructions });
  assert.equal(duplicateCheck.rows.filter(row => !row.excluded).length, 3);
  assert.doesNotMatch(duplicateCheck.rows[4].notes, /перпендикулярно/);

  const ambiguousInstall = { ...secondInstall, area: "ALL AREAS" };
  const ambiguous = scanImportReview({ work_types: [material, trade, ambiguousInstall], instructions });
  assert.equal(ambiguous.needsReview, true);
  assert.ok(ambiguous.issues.some(issue => /без однозначної роботи/.test(issue)));
  assert.doesNotMatch(ambiguous.rows[1].notes, /перпендикулярно до балок/);
  const review = scanImportReview({ work_types: [material, trade, accessory], instructions });
  assert.equal(review.confirmedArea, 859.14);
  assert.match(review.generalInstructions, /Не наносити силікон/);
  assert.deepEqual(review.otherTrades.map(note => note.trade).sort(), ["Carpet", "Tile"]);
  assert.equal(review.unresolved.length, 0);
});

test("negative and other-trade notes do not propose additional work", () => {
  const work = {
    id: "i1-r1", name: "LVP installation", category: "labor", area: "BASEMENT",
    sources: [{ image: 1, page: 1, line: "1", raw_text: "LVP installation without material delivery" }],
  };
  const { rows } = scanImportReview({ work_types: [work], instructions: [
    { scope: "general", original: "Silicone acrylic tubs. Tile installer only.", ukrainian: "Плиточник герметизує ванни." },
    { scope: "work", work_type_id: work.id, original: "Do not silicone acrylic tubs. LVP installer only installs flooring.", ukrainian: "Не наносити силікон на ванни." },
  ] });
  assert.equal(rows.length, 1);
  assert.match(rows[0].notes, /Не наносити силікон/);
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
  assert.deepEqual(appliedFields, { address: "New address", builder_id: 20 });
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
    "Монтаж вінілового покриття (LVP)", "General Prep Work", "Move Appliances — Per Piece",
    "Stair Installation — Treads, Risers, Stringers & Capping", "Remove & Dispose of Carpet — Per Step",
  ]);
  assert.deepEqual(selected.map(item => item.amount), [1676.64, 337.40, 250, 1200, 180]);
  assert.equal(selected[0].sq_ft, 958.08);
  assert.equal(result.validation.calculated_labor_total, 3644.04);
  assert.equal(result.validation.printed_labor_total, 3644.04);
  assert.equal(result.date, "");
  assert.equal(result.instructions.length, 2);
  assert.match(selected[1].notes, /Суміш надає монтажник/);
  assert.equal(selected[2].notes, "Водяні та газові лінії не включено.");
  assert.doesNotMatch(selected[3].notes, /Flush Stair Nosing/);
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


test("OCR suggests replacements for manual fields, including deliberate clears and zero", () => {
  const first = applyScanFields({ address: "Address entered by user", project_type: "Address", total_amount: 0 }, {
    address: "OCR address", project_type: "Service", total_amount: 155,
  });
  assert.equal(first.next.address, "Address entered by user");
  assert.equal(first.next.project_type, "Service");
  assert.equal(first.next.total_amount, 0);
  assert.deepEqual(first.suggestions, { address: "OCR address", total_amount: 155 });

  const second = applyScanFields({ date: "", builder_id: "20", ai_translation: "Quick manual edit", scan_review: {
    appliedFields: { date: "2026-12-01", builder_id: 20, ai_translation: "Old text" },
  } }, { date: "2026-12-02", builder_id: 21, ai_translation: "Fresh text" });
  assert.equal(second.next.date, "");
  assert.equal(second.next.builder_id, 21);
  assert.equal(second.next.ai_translation, "Quick manual edit");
  assert.deepEqual(second.suggestions, { date: "2026-12-02", ai_translation: "Fresh text" });
  assert.equal(second.appliedFields.date, "2026-12-01");
});

test("builder and store matching requires a unique exact or approved alias match", () => {
  const builders = [{ id: 1, name: "Sterling Homes Northwest" }, { id: 2, name: "Sterling Homes Ltd." }];
  assert.equal(matchScanParty(" THE Sterling Homes Inc ", builders)?.id, 2);
  assert.equal(matchScanParty("Sterling", builders), null);
  assert.equal(matchScanParty("Sterling Homes", [...builders, { id: 3, name: "Sterling Homes" }]), null);
  assert.equal(matchScanParty("TouchTone Flooring", [{ id: 4, name: "Touchstone" }], "store")?.id, 4);
  assert.equal(matchScanParty("TouchTone Flooring", [{ id: 4, name: "Touchstone" }]), null);
  assert.equal(matchScanParty("The Floor Show", [{ id: 5, name: "SHOW FLOOR LTD" }], "store")?.id, 5);
});

test("rescan carries row edits only to an unambiguous row in the same order", () => {
  const raw = (line, name) => ({
    id: "i1-r" + line, name, category: "labor", quantity: 25, unit: "SF",
    amount: 30, sources: [{ image: 1, page: 1, line: String(line) }],
  });
  const original = scanImportReview({ work_types: [raw(1, "Prep"), raw(2, "Install LVP")] }).rows;
  const edited = [{ ...original[0], amountEdit: "0", name: "Manual prep", notes: "Keep stairs clear", excluded: true }, original[1]];
  const next = scanImportReview({ work_types: [raw(2, "Install LVP"), { ...raw(1, "Prep"), id: "i3-r1" }] }).rows;
  const sameOrder = reconcileScanRows(edited, next, true);
  assert.equal(sameOrder.hasUnmatchedEdits, false);
  assert.equal(sameOrder.rows[0].name, "Монтаж вінілового покриття (LVP)");
  assert.equal(sameOrder.rows[1].id, "i3-r1");
  assert.equal(sameOrder.rows[1].name, "Manual prep");
  assert.equal(sameOrder.rows[1].notes, "Keep stairs clear");
  assert.equal(sameOrder.rows[1].excluded, true);
  assert.equal(scannedRowAmount(sameOrder.rows[1]), 0);
  assert.equal(reconcileScanRows(edited, next, false).hasUnmatchedEdits, true);
  assert.equal(reconcileScanRows(edited, [next[1], next[1]], true).hasUnmatchedEdits, true);
});


test("work names describe the operation, distinguish the area and preserve independent labor lines", () => {
  const result = scanImportReview({ work_types: [
    { id: "l1", category: "labor", name: "LVP LOCKING LABOR", area: "Basement + Landing Except Furnace", amount: 120 },
    { id: "l2", category: "labor", name: "LVP LOCKING LABOR", description: "TREAD & RISER INSTALLATION", amount: 550 },
    { id: "l3", category: "labor", name: "LABOUR", description: "Floor leveling and sanding", amount: 299 },
    { id: "m1", category: "material", name: "Flush Stair Nosing", description: "Install stair treads", amount: 280 },
    { id: "l4", category: "labor", name: "LABOUR", description: "Do not sand existing hardwood", amount: 0 },
  ] }, false, [{ id: 1, name: "LVP Locking Labor" }]);
  assert.deepEqual(result.rows.map(row => row.name), [
    "Монтаж замкового вінілу (LVP)",
    "LVP Stair Installation — Treads & Risers",
    "Floor Leveling & Sanding",
    "Flush Stair Nosing",
    "",
  ]);
  assert.deepEqual(result.rows.map(row => row.excluded), [false, false, false, true, false]);
  assert.deepEqual(result.rows.map(scannedRowAmount), [120, 550, 299, 280, 0]);
  assert.match(result.rows[0].notes, /Basement \+ Landing Except Furnace/);
  assert.equal(result.rows[1].scanSourceName, "LVP LOCKING LABOR");
  assert.equal(result.needsReview, true);
  assert.ok(result.issues.some(issue => /назв[а-яієї]+ роботи/i.test(issue)));
});

test("localized names stay stable across catalogs and preserve rescan edits", () => {
  const data = { work_types: [{ id: "work", category: "labor", name: "LVP locking labor", sources: [{ image: 1, line: "1" }] }] };
  const before = scanImportReview(data).rows;
  const after = scanImportReview(data, false, [
    { id: 1, name: "LVP LOCKING LABOR", is_archived: true },
    { id: 2, name: "Lvp Locking Labor - Upstairs" },
    { id: 3, name: "LVP Locking Labor" },
  ]).rows;
  assert.equal(after[0].name, "Монтаж замкового вінілу (LVP)");
  const exact = scanImportReview(data, false, [{ id: 4, name: "LVP Locking LABOR" }]).rows;
  assert.equal(exact[0].name, "Монтаж замкового вінілу (LVP)");
  const merged = reconcileScanRows([{ ...before[0], name: "My title", amountEdit: "0" }], exact, true);
  assert.equal(merged.hasUnmatchedEdits, false);
  assert.equal(merged.rows[0].name, "My title");
  assert.equal(scannedRowAmount(merged.rows[0]), 0);
});

test("OCR keeps unfamiliar scope and requires review when it cannot fit the display title", () => {
  const area = "Basement with a long list of areas ".repeat(6).trim();
  const review = scanImportReview({ work_types: [{
    name: "Install custom entry transition", category: "labor", description: "Retain existing oak trim", area,
  }] });
  assert.ok(review.rows[0].name.length <= 160);
  assert.match(review.rows[0].notes, /Retain existing oak trim/);
  assert.ok(review.rows[0].notes.includes(area));
  assert.equal(review.needsReview, true);
});


test("an area or product label only becomes a work when the row states an action", () => {
  const review = scanImportReview({ work_types: [
    { category: "labor", name: "Main Floor", description: "Install laminate", area: "" },
    { category: "labor", name: "97", description: "Repair carpet seam" },
    { category: "labor", name: "LVT", description: "Installation" },
    { category: "labor", name: "LVP Click Install" },
    { category: "labor", name: "Main Floor + Second Floor", description: "Install laminate" },
    { category: "labor", name: "Grand Manor 8 mm", description: "Installation of LVT/LVP - Renovation" },
  ] }, false, [
    { name: "LVP Locking Labor" },
    { name: "LVP Click Install" },
    { name: "Install laminate — Main Floor" },
  ]);
  assert.deepEqual(review.rows.map(row => row.name), [
    "Монтаж ламінату (Laminate) — Основний поверх", "Repair carpet seam", "", "Монтаж замкового вінілу (LVP)",
    "Монтаж ламінату (Laminate)", "Монтаж вінілового покриття (LVP)",
  ]);
  assert.equal(review.needsReview, true);
});

test("misaligned labor notes follow unique compatible operations, never just the shifted row", () => {
  const work_types = [
    { id: "r", category: "labor", name: "Supply & Install Rubber/Vinyl Reducer/Transition" },
    { id: "p", category: "labor", name: "General Prep Work" },
    { id: "a", category: "labor", name: "Appliance Manipulation Per Piece" },
  ];
  const instructions = [
    { id: "1", scope: "work", work_type_id: "r", original: "Floor leveling and sanding", ukrainian: "Вирівняти підлогу" },
    { id: "2", scope: "work", work_type_id: "p", original: "Water or gas lines NOT INCLUDED", ukrainian: "Газ і воду НЕ включено" },
    { id: "3", scope: "work", work_type_id: "p", original: "Installer to supply reducer", ukrainian: "Монтажник надає перехідник" },
  ];
  for (const semantic of [null, { note_links: [{ note_id: "1", work_id: "p" }, { note_id: "2", work_id: "a" }] }]) {
    const { rows } = scanImportReview({ work_types, instructions, semantic });
    for (const [i, target] of [1, 2, 0].entries()) {
      assert.deepEqual(rows.filter(row => row.notes.includes(instructions[i].ukrainian)).map(row => row.id), [work_types[target].id]);
    }
  }
  for (const extra of [
    { work_types: [...work_types, { ...work_types[1], id: "p2" }] },
    { semantic: { note_links: [{ note_id: "1", work_id: "r" }] } },
    { work_types: work_types.filter(row => row.id !== "p") },
  ]) {
    const review = scanImportReview({ work_types, instructions: instructions.slice(0, 1), ...extra });
    assert.ok(review.rows.every(row => !row.notes.includes("Вирівняти підлогу")));
    assert.equal(review.unresolved.length, 1);
  }
});
