import { test } from "node:test";
import assert from "node:assert/strict";
import { workTranslation, workerTaskInstructions } from "../src/utils/workerInstructions.js";
import { canRemember, rememberNotes, suggestNotes, forgetNotes } from "../src/utils/scanNoteMemory.js";
import { translationProblems } from "../supabase/functions/scan-work-order/index.ts";
import { scanImportReview } from "../src/utils/scanImportReview.js";
import { savedReport } from "../src/utils/diagnostics.js";

test("translate legacy ticket, retaining quantity and removing contact and rate", () => {
  for (const rate of ["$1.10", ""]) {
    const text = "Whole main floor, LVP click install, 930 SF @" + rate + ". Test User / Example Homes.";
    assert.equal(workerTaskInstructions(text), "Увесь основний поверх. Монтаж замкового вінілу (LVP) — 930 ft².");
    assert.equal(workTranslation(text), workerTaskInstructions(text));
  }
  assert.equal(workTranslation("Whole main floor, LVP click install, 930 SF @ 1.10"), "Увесь основний поверх. Монтаж замкового вінілу (LVP) — 930 ft².");
  assert.equal(workerTaskInstructions("Монтаж LVP/LVT; зазначена зона: ALL AREAS.\nМатеріал · QUEST · 614.9 SF\nКомплектуючі · SHAMVXXRS · 1 EA\n552.6\nНе наносити силікон. Залишити 5 мм."), "Монтаж LVP/LVT.\nНе наносити силікон. Залишити 5 мм.");
  assert.match(workTranslation("Basement, DO NOT install under cabinets"), /DO NOT install/);
  assert.equal(workTranslation("Зона · LAUNDRY, BEDROOM, HALLWAY"), "Зона · Пральня, Спальня, Коридор");
});
test("area is not a second linear unit, and linear units still checked", () => {
  const codes = (a,b) => translationProblems(a,b).map(x => x.code);
  assert.deepEqual(codes("Install 930 SQ FT","Монтаж 930 ft²"), []);
  assert.ok(codes("Install 930 ft²","Монтаж 930").includes("TRANSLATION_UNIT_SF"));
  assert.ok(codes("930 SF, 4 FT","930 ft², 4").includes("TRANSLATION_UNIT_FT"));
});
const row = { category:"labor", scanName:"Монтаж LVP", scanNotes:"Увесь поверх. Монтаж LVP — 930 ft².",
  notes:"Укласти LVP на всьому поверсі — 930 ft².", teachNotes:true };
test("only consented corrections are offered to the same user with current area", async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = new Map();
  Object.defineProperty(globalThis, "localStorage", {configurable:true, value:{
    setItem:(k,v)=>storage.set(k,v), getItem:k=>storage.get(k), removeItem:k=>storage.delete(k),
  }});
  t.after(()=>previous ? Object.defineProperty(globalThis,"localStorage",previous) : delete globalThis.localStorage);
  assert.equal(await rememberNotes("a",[{...row,teachNotes:false}]),0);
  assert.equal(await rememberNotes("a",[row]),1);
  const next = {...row, scanNotes:row.scanNotes.replace("930","445.5"),notes:"original",amount:321};
  const [result] = await suggestNotes("a",[next]);
  assert.equal(result.suggestedNotes,row.notes.replace("930","445.5"));
  assert.equal(result.notes,"original");
  assert.equal(result.amount,321);
  assert.deepEqual(await suggestNotes("b",[next]),[next]);
  for (const patch of [{excluded:true},{scanName:"Prep"},{scanNotes:"Не монтувати"},{category:"material"}]) {
    const other = {...next,...patch};
    assert.deepEqual(await suggestNotes("a",[other]),[other]);
  }
  forgetNotes("a");
  assert.deepEqual(await suggestNotes("a",[next]),[next]);
});
test("do not learn financial, contact or altered quantity examples",()=>{
  for(const notes of [row.notes+" $20",row.notes+" 555 555 5555",row.notes.replace("930","900"),row.notes.replace("LVP","LVT")]){
    assert.ok(!canRemember({...row,notes}));
  }
});
test("similar paid rows trigger review without merging or excluding",()=>{
  const charge = {category:"labor",name:"Install LVP",quantity:930,unit:"SF",amount:1023};
  const review = scanImportReview({work_types:[charge,{...charge}]});
  assert.equal(review.rows.filter(item=>!item.excluded).length,2);
  assert.ok(review.issues.some(x=>x.includes("Рядки 1 і 2")));
});
test("do not lose negative instructions or match a syllable within a word",()=>{
  assert.ok(!canRemember({...row,scanNotes:"Не монтувати LVP",notes:"Монтувати LVP"}));
  assert.ok(translationProblems("Do not install","Монтувати у ванній кімнаті").some(item=>item.code==="TRANSLATION_NEGATION"));
});
test("retyping an identical amount is not a correction",()=>{
  assert.ok(!savedReport({pending_work_types:[{amount:20,amountEdit:"20.00"}]}).tags.includes("EDIT_amount"));
});
