const spacing = "[\\t \\u00a0\\u202f]*";
const amount = String.raw`[+−-]?\d+(?:(?:[.,]|[ \u00a0\u202f](?=\d{3}(?!\d)))\d+)*`;
const currencyPrefix = String.raw`(?:[A-Z]{0,3}[$€£₴]|(?:CAD|USD|EUR)(?![\p{L}\p{N}]))`;
const currencySuffix = String.raw`(?:[$€£₴]|(?:CAD|USD|EUR|долар(?:ів|и|а)?|грн)(?![\p{L}\p{N}]))`;
const financialLabel = String.raw`(?<![\p{L}\p{N}])(?:labou?r\s+cost(?:\s+total)?|sub\s*total|total|unit\s+(?:price|rate|cost)|rate|price|amount|payment|cost|сума(?:\s+робіт)?|ставка|ціна|вартість|оплата|підсумок)(?![\p{L}\p{N}])`;
const separator = `${spacing}[:=]?${spacing}`;
const rateUnit = String.raw`(?:SF|SQ\.?\s*FT|LF|EA|HR|FT[²2]?|PC|M[²2]?|кв\.?\s*фут(?:ів|и|а)?|год(?:ину|ини)?|шт|м²)`;
const rateSuffix = String.raw`${spacing}(?:\/|per\b|за\s+)${spacing}${rateUnit}(?![\p{L}\p{N}])`;
const perUnit = `(?:${rateSuffix})?`;
const quantity = `${amount}(?:${spacing}[–—-]${spacing}(?:${currencyPrefix}${spacing})?${amount})?`;
const money = `(?:${currencyPrefix}${spacing}${quantity}|${quantity}${spacing}${currencySuffix})`;
const measurements = String.raw`(?:SF|SQ\.?\s*FT|FT[²2]?|LF|EA|HR|PC|MM|CM|M[²2]?|BOX(?:ES)?|CARTONS?|STEPS?|кв\.?\s*фут(?:ів|и|а)?|фут(?:ів|и|а)?|см|мм|м[²2]?|короб(?:ок|ки|ка)|шт|[′″'"])`;
const bareMoney = String.raw`${amount}(?!\d|[.,]\d|[ \u00a0\u202f]\d{3}(?!\d))(?!${spacing}${measurements}(?![\p{L}\p{N}]))`;
const standaloneRate = String.raw`(?<![\p{L}\p{N}.,/])${quantity}${rateSuffix}`;
// A decimal following a rate is the line total. Keep quantities with units.
const adjacentTotal = String.raw`(?:[ \t·|=]+\d+(?:[, \u00a0\u202f]\d{3})*[.,]\d{2}(?!\d|${spacing}${measurements}(?![\p{L}\p{N}])))?`;
const groupedTotal = String.raw`(?<![\p{L}\p{N}.,])\d{1,3}(?:,\d{3})+\.\d{2}(?!\d|[.,]\d|${spacing}${measurements}(?![\p{L}\p{N}]))`;
const labeledMoney = String.raw`${financialLabel}${separator}(?:${money}|${bareMoney})`;
const pricedText = new RegExp([
  String.raw`\(\s*${money}${perUnit}\s*\)`,
  `(?:${labeledMoney}|${money})(?:${rateSuffix}${adjacentTotal})?`,
  `${standaloneRate}${adjacentTotal}`,
  String.raw`(?<=(?:SF|FT²|EA|LF)\s*)@\s*${amount}${perUnit}${adjacentTotal}`,
  groupedTotal,
].join("|"), "giu");

export function stripWorkPrices(value) {
  if (typeof value !== "string") return "";
  return value.split("\n").map(line => {
    const cleaned = line.replace(pricedText, "");
    if (cleaned === line) return line;
    return cleaned.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+([,.;:])/g, "$1")
      .replace(/([.!?])(?:[ \t]*[.,;:])+(?=\s|$)/g, "$1")
      .replace(/^[\s,.;:·|–—-]+|[\s,;:·|–—-]+$/g, "");
  }).filter((line, index, lines) => line.trim() || (lines[index - 1]?.trim() && lines[index + 1]?.trim()))
    .join("\n").trim();
}


// Translate only complete, recognized work clauses. Never drop an unknown qualifier.
const floorTerms = new Map(Object.entries({
  "whole main floor": "Увесь основний поверх", "main floor": "Основний поверх",
  "all areas": "Усі зони", "second floor": "Другий поверх", basement: "Підвал",
  laundry: "Пральня", "laundry room": "Пральня", bedroom: "Спальня", hallway: "Коридор",
  bathroom: "Ванна кімната", stairs: "Сходи", kitchen: "Кухня",
  "washer and dryer": "Пральна машина та сушарка",
  "lvp click install": "Монтаж замкового вінілу (LVP)",
  "lvp locking labor": "Монтаж замкового вінілу (LVP)",
  "vinyl plank locking": "Монтаж замкового вінілового покриття",
  "glue down lvp": "Клейовий монтаж LVP",
  "general prep work": "Підготовка основи",
  "floor leveling and sanding": "Вирівнювання та шліфування підлоги",
  "water or gas lines not included": "Підключення води або газу не входить до роботи",
  "upper bathrooms": "Ванні кімнати на верхньому поверсі",
  "main floor except mud room": "Основний поверх, крім передпокою (mud room)",
  "basement landing": "Сходовий майданчик у підвалі",
  "perpendicular to joists": "Перпендикулярно до балок",
  "do not silicone over glue or mud": "Не наносьте силікон поверх клею чи бруду",
  "do not silicone over glue": "Не наносьте силікон поверх клею",
  "water or gas lines are not included": "Підключення води або газу не входить до роботи",
  "see plans": "Звіртеся з планами",
}));

function translateLine(raw) {
  // Old scans can have a leftover @ and a sales contact after the quantity.
  const line = raw.replace(/\s+@(?=\.(?:\s|$)|$)/g, "");
  const ticket = line.match(/^(whole main floor|main floor|all areas|basement|second floor),\s*(lvp click install|glue down lvp|lvp locking labor),\s*([\d., ]+)\s*(?:sf|sq\.?\s*ft|ft²)\.?(?:\s+[A-Z][a-z'-]+\s+[A-Z][a-z'-]+\s*\/\s*[A-Za-z &'-]+ Homes\.?)?$/i);
  if (ticket) return floorTerms.get(ticket[1].toLowerCase()) + ". " +
    floorTerms.get(ticket[2].toLowerCase()) + " — " + ticket[3].trim() + " ft².";
  return line.replace(/(^|[,;·]\s*)([a-z][a-z /-]*?)(?=\s*[,;.]|\s*$)/gi,
    (all, prefix, term) => floorTerms.has(term.toLowerCase()) ? prefix + floorTerms.get(term.toLowerCase()) : all);
}

export function workTranslation(value) {
  return stripWorkPrices(value).split("\n").map(translateLine).join("\n");
}

// Enrich only the complete, unqualified installer duty. This same transformation
// lets evidence checks verify the exact sentence after adding the fitting type.
export function withTransitionType(text) {
  return text.replace(/^(монтажник (?:має |повинен )?(?:поставити|надати|забезпечити) (?:й|і|та) (?:установити|встановити) )(перехідний профіль для наданого матеріалу[.]?)$/iu,
    "$1гумовий або вініловий $2");
}

// Older imports appended catalog rows directly to the saved instructions.
export function workerTaskInstructions(value) {
  return workTranslation(value).split("\n")
    .filter(line => !/^\s*(?:Матеріал|Комплектуючі)\s*·/iu.test(line))
    .map(line => line
      .replace(/(?:^|[;,]\s*)(?:зазначена\s+)?зона\s*[:·]\s*(?:ALL AREAS|Усі зони)\s*(?=[.!?]|$)/iu, "")
      .replace(/^\s*(?:ALL AREAS|Усі зони)[.]?\s*$/iu, "")
      .replace(/^\s*Зона\s*·\s*/iu, "Зона: ")
      .replace(/^[\s·@|;]+|[\s·@|;]+$/gu, ""))
    .filter(line => line && !/^[\d.,]+$/u.test(line))
    .join("\n").trim();
}
