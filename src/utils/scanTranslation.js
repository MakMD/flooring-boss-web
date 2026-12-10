import { stripWorkPrices } from "./workerInstructions.js";

const text = value => typeof value === "string" ? value.trim() : "";
const hasCyrillic = value => /\p{Script=Cyrillic}/u.test(value);
const sameText = (a, b) => a.replace(/\s+/g, " ").toLowerCase() === b.replace(/\s+/g, " ").toLowerCase();


const areaTranslations = {
  "all areas": "Усі зони",
  "main floor": "Основний поверх",
  "second floor": "Другий поверх",
  "basement": "Підвал",
  "stairs": "Сходи",
};

export function scanRowTranslation(row) {
  const translated = stripWorkPrices(row.details_uk);
  if (hasCyrillic(translated)) return translated;

  const area = areaTranslations[text(row.area).toLowerCase()] || "";
  const source = [row.name, row.description, row.sources?.[0]?.raw_text].map(text).join(" ");
  let scope = "";
  if (row.category === "labor" && /\b(?:vinyl plank locking|lvp (?:click|locking)|lock lvp(?:\/lvt)?)\b/i.test(source)) {
    scope = "Монтаж замкового вінілового покриття";
    if (/\bLVP\/LVT\b/i.test(source)) scope += " LVP/LVT";
    if (/\bwith material delivery\b/i.test(source)) scope += " з доставкою матеріалів";
  }
  return [scope, area].filter(Boolean).join(". ");
}

export function scanInstructionText(instruction) {
  const original = text(instruction?.original);
  const ukrainian = text(instruction?.ukrainian);
  if (hasCyrillic(ukrainian) && (!original || !sameText(original, ukrainian))) {
    return { text: ukrainian, needsReview: false };
  }
  return { text: original ? "[Потрібен переклад] Оригінал: " + original : "", needsReview: true };
}

export function suggestedGeneralInstructions(value) {
  return text(value).split("\n").flatMap(line => {
    const match = /^\s*[•-]?\s*ЗАГАЛЬНА ІНСТРУКЦІЯ\s*:\s*(.+)$/iu.exec(line);
    return match && !match[1].startsWith("[Потрібен переклад]") && hasCyrillic(match[1])
      ? [stripWorkPrices(match[1])].filter(Boolean)
      : [];
  }).join("\n");
}

export function scanTranslation(data) {
  const rows = [data.work_types, data.work_orders, data.items].find(Array.isArray) ?? [];
  const workIds = new Set(rows.map(row => row?.id).filter(Boolean));
  const general = [];
  const unassigned = [];
  let needsReview = false;

  if (Array.isArray(data.instructions) && data.instructions.length) {
    for (const instruction of data.instructions) {
      const rendered = scanInstructionText(instruction);
      needsReview ||= rendered.needsReview;
      if (!rendered.text) continue;
      if (instruction.scope === "work" && workIds.has(instruction.work_type_id)) continue;
      if (instruction.scope === "general" && !instruction.work_type_id && !text(instruction.work_type)) {
        general.push("• ЗАГАЛЬНА ІНСТРУКЦІЯ: " + rendered.text.replace(/\s*\n\s*/g, " "));
      } else {
        unassigned.push(rendered.text);
      }
    }
  } else {
    const legacy = text(data.ai_translation) || text(data.instructions) || text(data.notes);
    for (const line of legacy.split("\n").filter(Boolean)) {
      if (suggestedGeneralInstructions(line)) general.push(line);
      else unassigned.push(line);
    }
  }

  return {
    text: [...new Set(general)].join("\n"),
    unassigned: [...new Set(unassigned)],
    needsReview: needsReview || unassigned.length > 0,
  };
}
