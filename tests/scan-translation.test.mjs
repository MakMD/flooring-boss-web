import test from "node:test";
import assert from "node:assert/strict";
import { scanTranslation } from "../src/utils/scanTranslation.js";
import { translationProblems } from "../supabase/functions/scan-work-order/index.ts";

test("the form takes the structured Ukrainian translation ahead of the English summary", () => {
  const result = scanTranslation({ ai_translation: "Repair stair nosing #13", instructions: [
    { original: "Repair stair nosing #13", ukrainian: "Відремонтувати сходовий профіль №13." },
  ] });
  assert.match(result.text, /Відремонтувати сходовий профіль/);
  assert.doesNotMatch(result.text, /Repair/);
  assert.equal(result.needsReview, false);
});

test("English-only results are labeled as originals and request review", () => {
  const original = "Replace Laundry Room Header";
  const result = scanTranslation({ instructions: [{ original, ukrainian: original }] });
  assert.equal(result.needsReview, true);
  assert.match(result.text, /Потрібен переклад.*Оригінал/);
  assert.equal(scanTranslation({ ai_translation: "• ЗАГАЛЬНА ІНСТРУКЦІЯ: " + original }).needsReview, true);
  assert.equal(scanTranslation({}).needsReview, false);
});

test("the server flags English copies and literal construction terms", () => {
  assert.ok(translationProblems("No warranty on repairs", "No warranty on repairs").some(p => p.code === "TRANSLATION_LANGUAGE"));
  assert.ok(translationProblems("Replace Laundry Room Header", "Замінити заголовок пральної").some(p => p.code === "TRANSLATION_TERM_HEADER"));
  assert.deepEqual(translationProblems("No warranty on repairs", "Без гарантії на ремонт"), []);
});
