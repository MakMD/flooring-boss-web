import test from "node:test";
import assert from "node:assert/strict";
import { scanTranslation, suggestedGeneralInstructions } from "../src/utils/scanTranslation.js";
import { translationProblems } from "../supabase/functions/scan-work-order/index.ts";
import { stripWorkPrices } from "../src/utils/workerInstructions.js";

test("the form takes the structured Ukrainian translation ahead of the English summary", () => {
  const result = scanTranslation({ ai_translation: "Repair stair nosing #13", instructions: [
    { scope: "general", original: "Repair stair nosing #13", ukrainian: "Відремонтувати сходовий профіль №13." },
  ] });
  assert.match(result.text, /Відремонтувати сходовий профіль/);
  assert.doesNotMatch(result.text, /Repair/);
  assert.equal(result.needsReview, false);
});

test("English-only results are labeled as originals and request review", () => {
  const original = "Replace Laundry Room Header";
  const result = scanTranslation({ instructions: [{ scope: "general", original, ukrainian: original }] });
  assert.equal(result.needsReview, true);
  assert.match(result.text, /Потрібен переклад.*Оригінал/);
  assert.equal(scanTranslation({ ai_translation: "• ЗАГАЛЬНА ІНСТРУКЦІЯ: " + original }).needsReview, true);
  assert.equal(scanTranslation({}).needsReview, false);
});

test("a manager's draft suggestion keeps explicit general text and ignores untranslated or work notes", () => {
  const notes = [
    "• ЗАГАЛЬНА ІНСТРУКЦІЯ: Захистити дубові плінтуси.",
    "• ЗАГАЛЬНА ІНСТРУКЦІЯ: [Потрібен переклад] Оригінал: Use side door",
    "• LVP Stairs: Спочатку змонтувати проступи.",
  ].join("\n");
  assert.equal(suggestedGeneralInstructions(notes), "Захистити дубові плінтуси.");
});

test("worker instructions hide currency, price labels and ranges while preserving measurements and times", () => {
  assert.equal(stripWorkPrices("Total: 1,030.97 CAD\nДоставка 5 коробок ($60–80).\nМонтаж профілю 4′, площа 859.14 SF. Код BLD-123. Зайти після 10:30."),
    "Доставка 5 коробок.\nМонтаж профілю 4′, площа 859.14 SF. Код BLD-123. Зайти після 10:30.");
  assert.equal(stripWorkPrices("Unit rate: CAD 1.20/SF"), "");
  assert.equal(stripWorkPrices("Монтаж LVP. Ставка $1.20; сума $1,030.97."), "Монтаж LVP.");
  assert.equal(stripWorkPrices("Total: 859.14 SF. Доставка 5 коробок. Ціна 90.00."), "Total: 859.14 SF. Доставка 5 коробок.");
  assert.equal(stripWorkPrices("Price: 1 030,97. Плінтус 2,5 м."), "Плінтус 2,5 м.");
  assert.equal(suggestedGeneralInstructions("• ЗАГАЛЬНА ІНСТРУКЦІЯ: Монтувати 100 SF. Сума $200."), "Монтувати 100 SF.");
});

test("the server flags English copies and literal construction terms", () => {
  assert.ok(translationProblems("No warranty on repairs", "No warranty on repairs").some(p => p.code === "TRANSLATION_LANGUAGE"));
  assert.ok(translationProblems("Replace Laundry Room Header", "Замінити заголовок пральної").some(p => p.code === "TRANSLATION_TERM_HEADER"));
  assert.deepEqual(translationProblems("No warranty on repairs", "Без гарантії на ремонт"), []);
});

test("worker notes hide unlabelled rates and grouped totals while retaining measurements", () => {
  for (const rate of ["1.75/SF", "1,20 за ft²", "1.20 per sq ft", "50/EA", "Rate: $1.75/SF 784.14", "1.75/SF 784.14", "50/EA · 100.00", "1,030.97", "CAD 40.00/FT²"]) {
    assert.equal(stripWorkPrices("Монтаж 448.08 SF · " + rate), "Монтаж 448.08 SF");
  }
  const keep = "1,030.97 SF, 4.5 mm, 1/2 inch, 859.14 ft², 2 шт";
  assert.equal(stripWorkPrices(keep), keep);
});
