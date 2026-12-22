import { workerTaskInstructions, withTransitionType } from "./workerInstructions.js";

// Confidence means independent evidence checks, never an AI probability.
export function scanChecks(data, rows, scope, issues) {
  const byId = new Map(rows.filter(row => row.id).map(row => [row.id, row]));
  const flags = new Set();
  const guard = (row, reason) => {
    if (!row || row.category !== "labor") return;
    row.reviewReasons ??= [];
    if (!row.reviewReasons.includes(reason)) row.reviewReasons.push(reason);
    flags.add(row);
  };
  for (const row of rows) {
    if (row.category !== "labor") continue;
    const action = [row.scanSourceName, row.description].filter(Boolean).join(" ");
    const text = row.notes || "";
    if (row.needsNameReview || !row.name) guard(row, "назва роботи");
    if (row.amount == null || row.amount === "") guard(row, "немає суми");
    if (!row.sources?.length) guard(row, "немає джерела");
    if (/\bperpendicular\b/i.test(action) && !/перпендикуляр|поперек|під прямим кутом/iu.test(text))
      guard(row, "напрям укладання");
    if (/\b(?:except|excluding|without|not including)\b/i.test([action, row.area].join(" ")) &&
        !/крім|винятк|виключ|без|не включ|не уклада/iu.test(text))
      guard(row, "винятки із зони");
    if (/\b(?:remove|removal)\b/i.test(action) && /^монтаж(?:\s|$)/iu.test(row.name))
      guard(row, "демонтаж або монтаж");
    if (/\b(?:no stairs?|treads? only|risers? only|by others)\b/i.test(action) &&
        !/без|лише|тільки|інші|іншими|не вход/iu.test(text))
      guard(row, "обмеження обсягу робіт");
    if (row.rate != null && row.quantity != null && row.amount != null &&
        [row.rate, row.quantity, row.amount].every(n => n !== "" && Number.isFinite(Number(n))) &&
        Math.abs(Math.round(row.quantity * row.rate * 100) - Math.round(row.amount * 100)) > 1)
      guard(row, "кількість × ставка не збігається із сумою");
  }
  for (const [work, notes] of scope.notesByWork) {
    const row = byId.get(work.id);
    if (!row) continue;
    for (const note of notes) {
      if (!note.ukrainian || !/[\u0400-\u04ff]/u.test(note.ukrainian)) guard(row, "переклад");
      if (!note.text) continue;
      const expected = workerTaskInstructions(note.text);
      if (!row.notes.includes(expected) && !row.notes.split("\n").includes(withTransitionType(expected))) {
        guard(row, "неповна інструкція");
      }
    }
  }
  for (const issue of Array.isArray(data.issues) ? data.issues : []) {
    if (issue?.severity !== "review") continue;
    const id = /^work_types\.([^.]+)/.exec(issue.path || "")?.[1];
    if (id) guard(byId.get(id), "звірити рядок з оригіналом");
  }
  if (flags.size && data.evidence?.length) issues.push("Звірте позначені роботи (" + flags.size + ").");
  if (["failed", "deadline", "size_limit"].includes(data.metadata?.document_analysis))
    issues.push("AI не завершив звірку зв’язків. Перевірте інструкції до робіт.");
  const supported = !flags.size && data.validation?.labor_total_check === "matched" &&
    data.evidence?.length && data.evidence.every(page => page.full_page_visible && page.all_rows_readable) &&
    rows.some(r => r.category === "labor") && !data.needs_review && !issues.length;
  return supported ? "consistent" : "review";
}
