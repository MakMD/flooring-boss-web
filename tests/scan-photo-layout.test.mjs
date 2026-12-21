import test from "node:test";
import assert from "node:assert/strict";
import { normalizeUnit, translationProblems } from "../supabase/functions/scan-work-order/index.ts";
import { scanImportReview } from "../src/utils/scanImportReview.js";

function row(id, description, quantity, unit, category = "labor") {
  return { id, name: category === "material" ? "Vinyl plank locking" : "LVP locking labor",
    description, quantity, unit, category, area: "ALL AREAS", sq_ft: unit === "SF" ? quantity : null,
    sources: [{ image: 1, line: id, raw_text: description }] };
}
const note = (id, original, ukrainian) => ({ id: original, scope: "work", work_type_id:id, original, ukrainian });
const block = (id, size) => [
  row(id, "LVP", size + 0.5, "SF", "material"),
  row(id+"f","LVP/LVT installation",size,"SF"),
  row(id+"s","LVP/LVT tread & riser installation",8,"PC"),
];
test("two flooring blocks with four duplicate titles retain separate layout and stair notes", () => {
  const result = scanImportReview({work_types:[...block("a",1200),...block("b",420)], instructions:[
    note("a","Install stairs to second floor, treads only","Сходи на другий поверх, лише проступи."),
    note("b","Install sales center floor on 45 degree angle","Підлога під кутом 45 градусів."),
    note("b","Install stairs to mud room, treads and risers only","Сходи в тамбур, лише проступи та підсходинки."),
  ]});
  assert.equal(result.laborRowCount,4);
  assert.match(result.rows[2].notes,/другий/);
  assert.match(result.rows[4].notes,/45/);
  assert.match(result.rows[5].notes,/тамбур/);
  assert.doesNotMatch(result.rows[1].notes,/другий|тамбур|45/);
  assert.doesNotMatch(result.rows[4].notes,/тамбур/);
  assert.doesNotMatch(result.rows[5].notes,/45/);
});
test("ambiguous stair lines and mixed clauses stay for review",()=>{
  const result=scanImportReview({work_types:[...block("a",420),row("s2","LVP tread installation",3,"PC")],instructions:[
    note("a","Install stairs to garage","Сходи до гаража"),
    note("a","Install main floor and stairs","Основний поверх і сходи"),
  ]});
  for(const work of result.rows.filter(r=>r.category==="labor")) assert.doesNotMatch(work.notes,/гаража|Основний/);
  assert.equal(result.unresolved.length,2);
});
test("portal quantities and LVF installation are distinct from removal",()=>{
  assert.equal(normalizeUnit("lft"),"LF");
  assert.equal(normalizeUnit("piece"),"PC");
  const result=scanImportReview({work_types:[
    {...row("r","Remove existing hardwood flooring",100,"SF"),name:"Hardwood removal"},
    {...row("f","Perpendicular to front entry door",100,"SF"),name:"Install floating LVF"},
  ]});
  assert.equal(result.prefillArea,100);
});
test("one SF labor minimum is not a measured installation area",()=>{
  const result=scanImportReview({work_types:[row("m","LVP",42,"SF","material"),row("f","LVP installation",1,"SF")]});
  assert.ok(!result.prefillArea && !result.plannedArea);
});
test("translation flags lost direction, exceptions and conditional bans",()=>{
  for(const [en,bad,good] of [
    ["Lay perpendicular to joists","Укласти паралельно балкам","Укласти перпендикулярно до балок"],
    ["Perpendicular to front entry door","Перпендикулярно до балок","Перпендикулярно до вхідних дверей"],
    ["Run front to back","Укласти","Укласти від фасаду до задньої стіни"],
    ["Main floor excluding bedrooms","Основний поверх","Основний поверх, крім спалень"],
    ["Do not silicone over glue or mud","Не наносити силікон","Не наносити силікон поверх клею або розчину"],
  ]){
    assert.ok(translationProblems(en,bad).length,en);
    assert.deepEqual(translationProblems(en,good),[]);
  }
});

test("a contrary semantic link cannot silently move a stair note to the floor",()=>{
  const n=note("a","Install stairs to garage","Сходи до гаража");
  const review=scanImportReview({work_types:block("a",420),instructions:[n],
    semantic:{note_links:[{note_id:n.id,work_id:"af",trade:"lvp"}]}});
  assert.equal(review.unresolved.length,1);
  assert.doesNotMatch(review.rows[1].notes,/гаража/);
});
