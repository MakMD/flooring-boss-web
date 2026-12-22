import assert from "node:assert/strict";
import test from "node:test";
import { buildResult } from "../supabase/functions/scan-work-order/index.ts";
import { scanImportReview, scannedRowAmount } from "../src/utils/scanImportReview.js";
import { scanTranslation, suggestedGeneralInstructions } from "../src/utils/scanTranslation.js";

function row(fields = {}) {
  const line = {
    printed_line_id: "1", name: "LVP LOCKING LABOR", description: "", category: "labor",
    area: "", quantity_raw: "100", unit_raw: "SF", rate_raw: "1.80", amount_raw: "180.00", ...fields,
  };
  return { ...line, raw_text: [line.name, line.description, line.area, line.quantity_raw,
    line.unit_raw, line.rate_raw, line.amount_raw].filter(Boolean).join(" ") };
}

const page = (fields = {}) => ({
  is_work_order: true, multiple_orders: false, template: "floor_show", page_number: 1, page_count: 1,
  full_page_visible: true, all_rows_readable: true, order_number: "DEMO-101",
  builder_name: "Fixture Builder", store_name: "Fixture Flooring", address: "123 Example Street, Unit B",
  document_type: "Address", install_date_raw: "12/07/2026", date_source: "install_field", date_format: "MDY",
  labor_total_raw: "180.00", labor_total_scope: "order", rows: [row()], instructions: [], uncertainties: [], ...fields,
});
const single = (fields) => [{ image: 1, page: page(fields) }];
const issue = (result, code) => assert.ok(result.issues.some(item => item.code === code), code);

const general = { row_index: null, scope: "general", original: "Use the west entrance.", ukrainian: "Скористайтеся західним входом." };
const taskNote = { row_index: 1, scope: "work", original: "Do not use silicone over glue.", ukrainian: "Не наносьте силікон поверх клею." };

test("address punctuation requires review, different units and unnumbered headers still stop", () => {
  issue(buildResult(paired({}, {address:"123 Example Street Unit B"})), "ADDRESS_FORMAT_VARIANT");
  for (const patch of [{address:"123 Example Street Unit C"}, {address:"123 Example Street Unit B",order_number:""}]) {
    assert.throws(() => buildResult(paired({},patch)), error =>
      error.code === "HEADER_CONFLICT" && error.message.includes("Сторінка 2: не збігається адреса"));
  }
});

const paired = (first = {}, second = {}, secondGroup = 0) => [
  { image: 1, pdfGroup: 0, page: page({ page_count: 2, ...first }) },
  { image: 2, pdfGroup: secondGroup, page: page({ page_number: 2, page_count: 2, ...second }) },
];

const cases = [
  ["Floor Show keeps the order, unit and install date", single(), result => {
    assert.equal(result.work_order_number, "DEMO-101");
    assert.equal(result.address, "123 Example Street, Unit B");
    assert.equal(result.date, "2026-12-07");
  }],
  ["TouchTone calendar date uses the printed month/day order", single({ template: "touchtone", install_date_raw: "02/03/2026" }), result => {
    assert.equal(result.date, "2026-02-03");
  }],
  ["a blank Installation Costs date stays empty", single({ template: "installation_costs", install_date_raw: "", date_source: "unknown" }), result => {
    assert.equal(result.date, ""); issue(result, "MISSING_INSTALL_DATE");
  }],
  ["handwritten date never silently becomes the appointment", single({ install_date_raw: "12/7", date_source: "handwritten" }), result => {
    assert.equal(result.date, ""); issue(result, "AMBIGUOUS_DATE");
  }],
  ["unknown date format does not guess a day", single({ template: "unknown", install_date_raw: "02/03/2026", date_format: "unknown" }), result => {
    assert.equal(result.date, ""); issue(result, "UNKNOWN_TEMPLATE");
  }],
  ["a printed zero is preserved independently of area", single({ rows: [row({ rate_raw: "0", amount_raw: "0" })], labor_total_raw: "0" }), (result, review) => {
    assert.equal(scannedRowAmount(review.rows[0]), 0);
    assert.equal(result.validation.printed_labor_total, 0);
  }],
  ["material square feet are excluded from labor selection and area", single({ rows: [
    row(), row({ printed_line_id: "2", name: "Vinyl planks", category: "material", quantity_raw: "110" }),
  ] }), (result, review) => {
    assert.equal(review.plannedArea, 100);
    assert.deepEqual(review.rows.map(item => item.excluded), [false, true]);
  }],
  ["the same label remains separate for a basement and stairs", single({ rows: [
    row({ area: "Basement" }), row({ printed_line_id: "2", description: "TREAD & RISER INSTALLATION" }),
  ] }), (_result, review) => {
    assert.equal(review.rows.length, 2);
    assert.match(review.rows[0].name, /Підвал/);
    assert.match(review.rows[1].name, /Stair Installation/);
  }],
  ["an unknown charge requires review and stays unchecked", single({ rows: [row({ category: "unknown" })] }), (result, review) => {
    issue(result, "UNKNOWN_CATEGORY");
    assert.equal(review.rows[0].excluded, true);
  }],
  ["a line calculation flags a mismatch without changing the amount", single({ rows: [row({ amount_raw: "211.00" })] }), result => {
    issue(result, "LINE_MATH_MISMATCH");
    assert.equal(result.work_types[0].amount, 211);
  }],
  ["an order labor total mismatch is surfaced", single({ labor_total_raw: "250.00" }), result => {
    assert.equal(result.validation.labor_total_check, "mismatch"); issue(result, "LABOR_TOTAL_MISMATCH");
  }],
  ["a page subtotal is not treated as the whole order", single({ labor_total_scope: "page" }), result => {
    assert.equal(result.validation.printed_labor_total, null);
  }],
  ["a continuation without a header stays linked to its source PDF", paired({}, { order_number: "", rows: [] }), result => {
    assert.equal(result.work_order_number, "DEMO-101"); issue(result, "ORDER_NUMBER_NOT_PRINTED_ON_PAGE");
  }],
  ["different orders fail before import", paired({}, { order_number: "DEMO-102" }), "MULTIPLE_ORDERS"],
  ["an unlinked continuation fails before import", paired({}, { order_number: "", rows: [] }, 1), "UNCONFIRMED_PAGE_IDENTITY"],
  ["different address headers fail before import", paired({}, { address: "999 Other Street" }), "HEADER_CONFLICT"],
  ["identical printed rows across pages retain both evidence sources", paired(), result => {
    assert.equal(result.work_types.length, 1);
    assert.equal(result.work_types[0].sources.length, 2);
  }],
  ["a duplicate line on one page is preserved for review", single({ rows: [row(), row()] }), result => {
    assert.equal(result.work_types.length, 2); issue(result, "DUPLICATE_LINE_ID");
  }],
  ["a missing printed page requires review", single({ page_count: 2 }), result => issue(result, "MISSING_PAGES")],
  ["a general note can become a manager suggestion", single({ instructions: [general] }), (_result, _review, text) => {
    assert.equal(suggestedGeneralInstructions(text.text), general.ukrainian);
  }],
  ["a work note preserves its prohibition and stays out of project instructions", single({ instructions: [general, taskNote] }), (_result, review, text) => {
    assert.equal(review.rows[0].notes, "Монтаж замкового вінілового покриття\n" + taskNote.ukrainian);
    assert.equal(suggestedGeneralInstructions(text.text), general.ukrainian);
    assert.doesNotMatch(text.text, /силікон/);
  }],
  ["an instruction with a nonexistent work link needs manual placement", single({
    instructions: [{ ...taskNote, row_index: 99 }],
  }), (_result, review, text) => {
    assert.deepEqual(text.unassigned, [taskNote.ukrainian]);
    assert.equal(text.text, "");
    assert.equal(review.needsReview, true);
  }],
  ["an English-only general note stays visible for review without becoming a manager suggestion", single({
    instructions: [{ ...general, ukrainian: general.original }],
  }), (_result, review, text) => {
    assert.match(text.text, /Потрібен переклад/);
    assert.equal(suggestedGeneralInstructions(text.text), "");
    assert.equal(review.needsReview, true);
  }],
  ["Installation Costs keeps a material and labor subline distinct", single({
    template: "installation_costs", rows: [
      { ...row({ name: "Stair profiles", category: "material" }), raw_text: "Line #1 Materials Stair profiles 100 SF 1.80 180.00" },
      { ...row({ name: "Install stair profiles" }), raw_text: "Line #1 Labour Install stair profiles 100 SF 1.80 180.00" },
    ],
  }), (result, review) => {
    assert.equal(result.work_types.length, 2);
    assert.equal(review.rows.filter(item => !item.excluded).length, 1);
    assert.equal(result.validation.labor_total_check, "matched");
  }],
];

test("Floor Show counts printed operations, including zero labor, without billing stock", () => {
  const zero = { printed_line_id: "", rate_raw: "0.00", amount_raw: "0.00" };
  const stock = { ...zero, category: "accessory", unit_raw: "EA", quantity_raw: "1" };
  const rows = [
    row({ ...zero, category: "material", name: "VINYL PLANK LOCKING", quantity_raw: "614.90" }),
    row({ printed_line_id: "", quantity_raw: "614.90", rate_raw: "1.20", amount_raw: "737.88" }),
    row({ ...stock, name: "STAIR NOSING" }),
    row({ ...stock, name: "REDUCER" }),
  ];
  const instructions = [
    { scope: "work", row_index: 1, original: "Lay perpendicular to joists.", ukrainian: "Укласти перпендикулярно до балок." },
    { scope: "work", row_index: 4, original: "Reducer for the mechanical room", ukrainian: "Перехідний профіль для технічного приміщення." },
    { scope: "general", row_index: null, original: "Do not silicone. Sealing by others.", ukrainian: "Не наносити силікон. Герметизацію виконують інші." },
  ];
  const read = rows => buildResult(single({ rows, instructions, labor_total_raw: "737.88" }));
  const review = scanImportReview(read(rows));
  assert.equal(review.sourceRowCount, 4);
  assert.equal(review.laborRowCount, 1);
  assert.deepEqual(review.rows.filter(r => !r.excluded).map(scannedRowAmount), [737.88]);
  for (const instruction of instructions) assert.ok(review.rows[1].notes.includes(instruction.ukrainian));
  const separate = read([...rows, row({ ...stock, name: "INSTALL REDUCER" })]);
  issue(separate, "LABOR_LABEL_RECOVERED");
  const selected = scanImportReview(separate).rows.filter(r => !r.excluded);
  assert.deepEqual(selected.map(scannedRowAmount), [737.88, 0]);
  assert.equal(separate.validation.calculated_labor_total, 737.88);
  assert.doesNotMatch(selected[0].notes, /технічного/);
  assert.match(selected[1].notes, /технічного/);
  const unclear = scanImportReview(read([...rows, row({ ...stock, category: "unknown", name: "Install reducer" })]));
  assert.equal(unclear.rows[4].category, "unknown");
  assert.equal(unclear.rows[4].excluded, true);
});

for (const [name, input, expected] of cases) {
  test("OCR benchmark · " + name, () => {
    if (typeof expected === "string") {
      assert.throws(() => buildResult(input), { code: expected });
      return;
    }
    const result = buildResult(input);
    const text = scanTranslation(result);
    expected(result, scanImportReview(result, text.needsReview), text);
  });
}

test("equivalent directives share evidence but never cross work IDs or swallow exceptions", () => {
  const first = {...taskNote, original:"Do not silicone.", ukrainian:"Не наносити силікон."};
  const repeated = {...first,original:"Please do not apply silicone!",ukrainian:"Не наносьте силікон!"};
  const result = buildResult(single({rows:[row(),row({printed_line_id:"2",area:"Basement"})],
    labor_total_raw:"360", instructions:[first,repeated,taskNote,{...repeated,row_index:2},
      {...repeated,original:"Do not silicone except in room 2.",ukrainian:"Не наносити силікон, крім кімнати 2."}]}));
  assert.equal(result.instructions.length,4);
  assert.deepEqual(result.instructions[0].sources.map(s => s.raw_text),[first.original,repeated.original]);
  assert.notEqual(result.instructions[0].work_type_id,result.instructions[2].work_type_id);
  assert.ok(!result.issues.some(i => i.code === "TRANSLATION_CONFLICT"));
});
