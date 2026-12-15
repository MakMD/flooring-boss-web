import test from "node:test";
import assert from "node:assert/strict";
import { applyNameRules, nameSuggestion, suggestNames } from "../src/utils/scanLearning.js";
import { reconcileScanRows } from "../src/utils/scanImportReview.js";

const row = { id: 1, name: "Монтаж", scanName: "Монтаж", scanSourceName: "LVP Locking Labor",
  description: "Click", area: "Main floor", unit: "SF", category: "labor", amount: 120, notes: "Звірити план",
  sources: [{image: 1}] };
const pages = [{image: 1, template: "floor_show"}];
const replacement = "Монтаж замкового вінілу";
const client = fn => ({rpc: (name, args) => ({abortSignal: async () => fn(name, args)})});
const empty = client(() => ({data: []}));

test("approved name matches only the original scope and preserves edits and amounts", async () => {
  const [first] = await applyNameRules(empty, [row], pages);
  const rules = client(() => ({data: [{fingerprint: first.example.fingerprint, replacement}]}));
  const [next] = await applyNameRules(rules, [{...row, amount: 200}], pages);
  assert.equal(next.name, replacement);
  assert.equal(next.amount, 200);
  assert.equal(next.notes, row.notes);
  assert.equal(reconcileScanRows([{...first, name: "Інша назва"}], [next], true).rows[0].name, "Інша назва");
  for (const patch of [{category:"material"}, {area:"Upper"}, {unit:"EA"}, {description:"Glue down"}]) {
    assert.equal((await applyNameRules(rules, [{...row,...patch}], pages))[0].name, row.name);
  }
  assert.equal((await applyNameRules(rules, [row], [{image:1,template:"touchtone"}]))[0].name, row.name);
});

test("only explicit eligible corrections are sent, without source document or money", async () => {
  const [first] = await applyNameRules(empty, [row], pages);
  for (const name of [row.name, "LVP $250", "Монтаж 1.75/SF", "Телефон 555-555-5555"]) {
    assert.equal(nameSuggestion({...first,name}), null);
  }
  const edit = {...first,name:replacement};
  let sent;
  const db = client((name,args) => { sent = {name,args}; return {}; });
  assert.equal(await suggestNames(db,"id",[edit,{...edit,teachName:true,excluded:true}]),"none");
  assert.equal(sent, undefined);
  assert.equal(await suggestNames(db,"id",[{...edit,teachName:true}]),"sent");
  assert.deepEqual(sent,{name:"suggest_scan_names",args:{import_id:"id",examples:[{...first.example,replacement}]}});
});

test("scanner remains usable without learning service", async () => {
  for (const db of [client(() => ({error:true})),client(() => {throw new Error("offline");})]) {
    assert.deepEqual(await applyNameRules(db,[row],pages),[row]);
  }
});
