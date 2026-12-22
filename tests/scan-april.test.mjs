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

test("zone summaries do not repeat the location or erase a restriction", () => {
  const notes = (area, details_uk) => scanImportReview({work_types:[
    {...row("qa",area,100), details_uk}
  ]}).rows[0].notes;
  const basement = "Лише підлога підвалу та сходовий майданчик.";
  assert.equal(notes("Basement floor + landing only", basement), basement);
  assert.match(notes("Basement floor + landing only", "Підвал."), /Лише підлога/);
  const rooms = "Укласти покриття: у пральні, спальні та коридорі.";
  assert.equal(notes("LAUNDRY, BEDROOM, HALLWAY", rooms), rooms);
});

test("unassigned sealing note is readable for review, not guessed for the installer", () => {
  const ukrainian = "Нанести силікон під верхніми шафами.";
  const review = scanImportReview({work_types:[row("qa","",100)], instructions:[
    {scope:"general",original:"Silicone under upper cabinets.",ukrainian}
  ]});
  assert.ok(review.issues.some(message => message.includes(ukrainian)));
  assert.ok(!review.rows[0].notes.includes(ukrainian));
});

test("plan conflict is shown once without hiding other pages or extra evidence", () => {
  const message = "У плані проєкту зазначено LAMINATE, а в рядку монтажу — LVT/LVP; тип покриття потребує уточнення.";
  const issue = {severity:"review",path:"images.1",code:"OCR_UNCERTAINTY",message};
  const warnings = patch => scanImportReview({work_types:[row("qa","",100)],issues:[
    {...issue,code:"FLOORING_TYPE_CONFLICT",message:"Тип покриття різний."},{...issue,...patch}
  ]}).issues;
  assert.ok(!warnings({}).includes(message));
  assert.ok(warnings({path:"images.2"}).includes(message));
  assert.ok(warnings({message:message+" Дата нечитабельна."}).some(m => m.includes("Дата")));
});

test("profile type and installer duty survive compacting the transition summary", () => {
  const duty = "Монтажник має надати та встановити перехідний профіль для наданого матеріалу.";
  const review = scanImportReview({work_types:[{...row("qa","",1),name:"Install transition",
    details_uk:"Постачання та монтаж гумового або вінілового перехідного профілю.",line_notes:duty}]});
  assert.equal(review.rows[0].notes, "Монтажник має надати та встановити гумовий або вініловий перехідний профіль для наданого матеріалу.");
});

test("v57 room lists and main floor paraphrases only suppress redundant labels", () => {
  const read = (area, details_uk) => scanImportReview({work_types:[
    {...row("qa", area, 100), details_uk}
  ]}).rows[0].notes;
  const rooms = "LAUNDRY, BEDROOM, HALLWAY";
  for (const text of [
    "Поставити й укласти клейовий LVP на цокольному поверсі: у пральні, спальні та коридорі.",
    "Укласти вініл у пральні, спальні та коридорі.",
  ]) assert.equal(read(rooms, text), text);
  const floor = "Увесь основний (перший) поверх.";
  assert.equal(read("Whole main floor", floor), floor);
  for (const text of ["Укласти вініл у пральні та спальні.",
    "Монтаж не виконувати у пральні, спальні та коридорі.",
    "Монтаж тільки у пральні, спальні та коридорі."]) {
    assert.match(read(rooms, text), /Зона:/);
    assert.ok(read(rooms, text).includes(text));
  }
});

test("v57 PDF warning keeps distinct facts but displays the plan mismatch once", () => {
  const message = "У Project Plan зазначено LAMINATE, тоді як у рядку робіт зазначено монтаж LVT/LVP; потрібна перевірка типу покриття.";
  const base = {severity:"review",path:"images.1"};
  const issues = scanImportReview({work_types:[row("qa","",100)],issues:[
    {...base,code:"FLOORING_TYPE_CONFLICT",message:"Тип покриття різний."},
    {...base,code:"OCR_UNCERTAINTY",message},
    {...base,code:"OCR_UNCERTAINTY",message:message+" Площа 123 SF."}
  ]}).issues;
  assert.ok(!issues.includes(message));
  assert.ok(issues.includes(message+" Площа 123 SF."));
});

test("v58 transition preserves type and installer without repeating the action", () => {
  const summary = "Забезпечити та встановити гумовий або вініловий перехідний профіль.";
  const duty = "Монтажник має забезпечити та встановити перехідний профіль для наданого матеріалу.";
  const check = (details_uk,ukrainian) => scanImportReview({
    work_types:[{...row("qa","",1), name:"Supply and install transition", details_uk}],
    instructions:[{scope:"work", work_type_id:"qa", original:"Installer must supply and install transition for supplied material.",ukrainian}]
  }).rows[0];
  const result = check(summary,duty);
  assert.equal(result.notes, "Монтажник має забезпечити та встановити гумовий або вініловий перехідний профіль для наданого матеріалу.");
  assert.ok(!result.reviewReasons?.includes("неповна інструкція"));
  assert.ok(check(summary,"Не встановлювати перехідний профіль.").notes.includes("Не встановлювати"));
  assert.ok(check(summary,duty+" Лише у підвалі.").notes.includes("Лише у підвалі."));
  assert.ok(check(summary.replace("профіль.","профіль у кімнаті 2."),duty).notes.includes("кімнаті 2"));
});

test("v58 unresolved window note replaces only the corresponding warning on its own page", () => {
  const ukrainian = "Нанести силікон навколо плінтусних лиштв на вікнах, а також з нижнього боку верхніх шаф.";
  const warning = "Не зазначено, хто відповідає за силіконування лиштв на вікнах і нижнього боку верхніх шаф.";
  const review = (path,message) => scanImportReview({
    work_types:[row("qa","",100)],
    instructions:[{scope:"general",original:"Silicone around window trims and underside of upper cabinets.",ukrainian,sources:[{image:1}]}],
    issues:[{severity:"review",code:"OCR_UNCERTAINTY",path,message},
      {severity:"review",code:"LABOR_TOTAL_MISMATCH",path:"total_amount",message:"Сума не збігається."}]
  });
  const result=review("images.1",warning);
  assert.equal(result.issues.filter(x=>x.includes("шаф")).length,1);
  assert.ok(result.issues.some(x=>x.includes(ukrainian)));
  assert.ok(result.issues.includes("Сума не збігається."));
  assert.ok(review("images.2",warning).issues.includes(warning));
  assert.ok(review("images.1",warning+" Перевірте площу.").issues.includes(warning+" Перевірте площу."));
});
