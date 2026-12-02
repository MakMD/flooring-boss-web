const text = value => typeof value === "string" ? value.trim() : "";
const hasCyrillic = value => /\p{Script=Cyrillic}/u.test(value);
const sameText = (a, b) => a.replace(/\s+/g, " ").toLowerCase() === b.replace(/\s+/g, " ").toLowerCase();

export function scanTranslation(data) {
  if (Array.isArray(data.instructions) && data.instructions.length) {
    let needsReview = false;
    const lines = data.instructions.map(instruction => {
      const original = text(instruction?.original);
      const ukrainian = text(instruction?.ukrainian);
      const valid = hasCyrillic(ukrainian) && (!original || !sameText(original, ukrainian));
      const label = text(instruction?.work_type) || "Інструкція";
      if (valid) return "• " + label + ": " + ukrainian;
      needsReview = true;
      return original ? "• " + label + ": [Потрібен переклад] Оригінал: " + original : "";
    });
    return { text: lines.filter(Boolean).join("\n"), needsReview };
  }

  const legacy = text(data.ai_translation) || text(data.instructions) || text(data.notes);
  if (!legacy) return { text: "", needsReview: false };
  // A generated Ukrainian section label is not evidence of a translated note.
  const content = legacy.replace(/(?:ЗАГАЛЬНА ІНСТРУКЦІЯ|РОБОТА)\s*:/giu, "");
  return hasCyrillic(content)
    ? { text: legacy, needsReview: false }
    : { text: "[Потрібен переклад] Оригінал: " + legacy, needsReview: true };
}
