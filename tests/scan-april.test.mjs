import test from "node:test";
import assert from "node:assert/strict";
import { checkPdfLabor, verificationDifference } from "../supabase/functions/scan-work-order/index.ts";
import { scanImportReview, matchScanParty, scanBuilder } from "../src/utils/scanImportReview.js";

const row = (id, area, quantity) => ({
  id, area, category: "labor", name: "LVP Click Install", quantity, unit: "SF",
  rate: 1, amount: quantity, sq_ft: quantity, sources: [{ image: 1, line: id, raw_text: area }],
});

test("two printed disjoint levels autofill, overlapping or disputed areas do not", () => {
  const data = { validation: { labor_total_check: "matched" }, work_types: [
    row("a", "Whole main floor", 680.12), row("b", "Basement floor + landing only", 558.67),
  ] };
  assert.equal(scanImportReview(data).prefillArea, 1238.79);
  assert.equal(scanImportReview({...data, issues:[{code:"ROW_CONFLICT"}]}).prefillArea, null);
  data.work_types[1].sources[0].raw_text = "Unclear";
  assert.equal(scanImportReview(data).prefillArea, null);
  data.work_types[1].sources[0].raw_text = "Main floor";
  data.work_types[1].area = "Main floor";
  assert.equal(scanImportReview(data).prefillArea, null);
});

test("text differences do not invalidate independently matching quantities", () => {
  const line = { category:"labor", name:"Install LVP", printed_line_id:"1", unit_raw:"SF",
    quantity_raw:"100", rate_raw:"1", amount_raw:"100", raw_text:"Install LVP" };
  const page = { order_number:"QA", rows:[line], instructions:[], labor_total_raw:"100" };
  const diff = patch => verificationDifference(page, {...page, rows:[{...line,...patch}]});
  assert.equal(diff({raw_text:"install  LVP"}), null);
  assert.equal(diff({description:"Main floor"}), "VERIFICATION_TEXT_DIFFERENCE");
  for (const patch of [{amount_raw:"200"}, {quantity_raw:"10"}, {unit_raw:"SY"}, {category:"material"}])
    assert.equal(diff(patch), "VERIFICATION_DISAGREEMENT");
});

test("PDF header conflict is visible, underlay and transitions do not trigger it", () => {
  const hint = "Sold To  Project Plan  Work Order #\nQA  LAMINATE  Job #\nProduct Description";
  const check = name => checkPdfLabor({template:"installation_costs", rows:[{name,category:"labor"}]}, hint, 1);
  assert.equal(check("Installation of LVT/LVP - Renovation")[0].code,"FLOORING_TYPE_CONFLICT");
  assert.deepEqual(check("Install vinyl transition"),[]);
  assert.deepEqual(check("Install underlay for LVP"),[]);
});

test("dedup keeps source restriction and distinct delivery requirement", () => {
  const text = "Не переміщувати меблі.";
  const review = scanImportReview({work_types:[{...row("a","",100),details_uk:"Доставити покриття. "+text}],
    instructions:[{scope:"work",work_type_id:"a",original:"Do not move furniture.",ukrainian:text}]});
  assert.equal(review.rows[0].notes, "Доставити покриття.\n"+text);
});

test("directory aliases require the right role, city and unique match", () => {
  const name = "TouchTone Canada Ltd.";
  const options = [{id:1,name:"Touchstone"}];
  assert.equal(matchScanParty(name,options,"store")?.id,1);
  assert.equal(matchScanParty(name,options,"builder"),null);
  const data = {address:"QA, Edmonton AB",store_name:"The Floor Show",reference:"Streetside Developments Corp"};
  const local = [{id:2,name:"Streetside Developments Edm"}];
  assert.equal(scanBuilder(data,local).match?.id,2);
  assert.equal(scanBuilder({...data,address:"QA Calgary AB"},local).match,null);
  assert.equal(scanBuilder(data,[...local,{id:3,name:"Street Side"}]).match,null);
});
