import test from "node:test";
import assert from "node:assert/strict";
import { checkPdfLabor, pdfLaborLines, selectVerificationPage } from "../supabase/functions/scan-work-order/index.ts";
import { scanImportReview, scanTotalDiffers } from "../src/utils/scanImportReview.js";

const work = (id, name, quantity, unit = "SF") => ({
  id, name, quantity, unit, category: "labor", sq_ft: unit === "SF" ? quantity : null,
  sources: [{ image: 1, line: id, raw_text: name }],
});
const note = (id, original, ukrainian) => ({
  work_type_id: id, scope: id ? "work" : "general", original, ukrainian,
});

test("order total warning handles manual edits, zero and missing totals", () => {
  assert.ok(scanTotalDiffers(2827.75,2828.75));
  assert.ok(scanTotalDiffers(0,120));
  assert.equal(scanTotalDiffers("120.00",120),false);
  assert.equal(scanTotalDiffers("",120),false);
  assert.equal(scanTotalDiffers(120,null),false);
});

test("PDF text independently checks Labour sublines including identical and zero charges", () => {
  const line = "Labour  12 EA  Install tread  $100.00  $1,200.00";
  const hint = ["Labour Vendor  Example", "Labour Description  Room  Cost  Total",
    "Line #1 Materials 99 SF Product $1.00 $99.00", line, line,
    "Labour  2EA  Install transition  $0.00  $0.00", "Labour Cost Total  $2,400.00",
    "Notes Labour 1 EA Extra $5.00 $5.00", "Labour 2EA incomplete $0.00 $0."].join("\n");
  assert.equal(pdfLaborLines(hint).length, 3);
  const item = { raw_text: line, category: "miscellaneous", quantity_raw: "12", rate_raw: "100", amount_raw: "1200", unit_raw: "EA" };
  const free = { ...item, quantity_raw: "2", rate_raw: "0", amount_raw: "0" };
  const page = { template: "installation_costs", rows: [free, item, item] };
  assert.deepEqual(checkPdfLabor(page, hint, 1), []);
  const missing = checkPdfLabor({ ...page, rows: [item, free] }, hint, 2);
  assert.equal(missing[0].code, "PDF_LABOR_MISMATCH");
  assert.equal(selectVerificationPage([{image:1},{image:2}], missing).image, 2);
  assert.equal(checkPdfLabor({ ...page, rows: [item,item,{...free,unit_raw:"LF"}] },hint,1).length,1);
  assert.deepEqual(checkPdfLabor({ ...page, template:"floor_show" },hint,1),[]);
  assert.deepEqual(checkPdfLabor(page,"",1),[]);
});

test("feature wall, stairs, underlay and floor remain distinct and only floor supplies area", () => {
  const rows = [
    { ...work("m", "LVP Chevron", 94.4), category: "material" },
    work("wall", "LVP locking labor", 94),
    work("t", "LVP Tread and Riser Installation", 14,"PC"),
    work("u", "Install underlay for LVP", 510),
    work("f", "Herringbone LVP Install", 485),
  ];
  rows[1].description = "LVP installation";
  const result = scanImportReview({work_types:rows, instructions:[
    note("wall","Labor for chevron wall installation","Монтаж шевроном на стіну."),
    note("m","Feature wall, arrow pointing towards ceiling","Акцентна стіна, стрілкою до стелі."),
    note("t","Includes garage steps","Включно зі сходами в гаражі."),
  ]});
  assert.equal(result.prefillArea,485);
  assert.equal(result.laborRowCount,4);
  assert.match(result.rows[1].name,/стіну.*шеврон/);
  assert.match(result.rows[1].notes,/стелі/);
  assert.match(result.rows[2].notes,/гаражі/);
  assert.match(result.rows[4].name,/ялинка/);
  assert.doesNotMatch(result.rows[4].notes,/стелі|гаражі/);
});

test("floor prep note stays on its printed line when leveler is also billed per bag",()=>{
  for (const title of ["General Prep Work","Patch & Skim Coat Floor"]) {
    const result=scanImportReview({work_types:[work("prep",title,800),work("bags","Install Floor Leveling per bag",25,"EA")],
      instructions:[note("prep","Floor leveling and sanding (Installer to provide floor leveler)","Вирівняти й відшліфувати. Суміш надає монтажник.")]});
    assert.match(result.rows[0].notes,/надає монтажник/);
    assert.doesNotMatch(result.rows[1].notes,/надає монтажник/);
    assert.equal(result.prefillArea,null);
  }
});

test("order-wide silicone ban follows both installation jobs, conditional clauses stay separate",()=>{
  const jobs=[work("a","LVP installation",120),work("b","LVP installation",240),work("c","General Prep Work",320)];
  const review=scanImportReview({work_types:jobs,instructions:[
    note(null,"Do not silicone. Silicone is to be done by builder.","Не наносити силікон. Це виконає білдер."),
    note(null,"Do not silicone over glue or mud.","Не наносити силікон на клей або бруд."),
  ]});
  for(const row of review.rows.slice(0,2)){
    assert.match(row.notes,/білдер/);
    assert.doesNotMatch(row.notes,/клей/);
  }
  assert.doesNotMatch(review.rows[2].notes,/силікон/);
  assert.match(review.generalInstructions,/клей/);
});
