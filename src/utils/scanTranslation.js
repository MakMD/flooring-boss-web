const text = value => typeof value === "string" ? value.trim() : "";
const hasCyrillic = value => /\p{Script=Cyrillic}/u.test(value);
const sameText = (a, b) => a.replace(/\s+/g, " ").toLowerCase() === b.replace(/\s+/g, " ").toLowerCase();

export function scanInstructionText(instruction) {
  const original = text(instruction?.original);
  const ukrainian = text(instruction?.ukrainian);
  if (hasCyrillic(ukrainian) && (!original || !sameText(original, ukrainian))) {
    return { text: ukrainian, needsReview: false };
  }
  return { text: original ? "[Потрібен переклад] Оригінал: " + original : "", needsReview: true };
}

export function scanTranslation(data) {
  if (Array.isArray(data.instructions) && data.instructions.length) {
    let needsReview = false;
    const lines = data.instructions.map(instruction => {
      const rendered = scanInstructionText(instruction);
      const label = text(instruction?.work_type) || "Інструкція";
      needsReview ||= rendered.needsReview;
      return rendered.text ? "• " + label + ": " + rendered.text : "";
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
