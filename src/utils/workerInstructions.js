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

// Hide generated material metadata without removing installation instructions.
export function workerTaskInstructions(value) {
  return stripWorkPrices(value).split("\n")
    .filter(line => !/^\s*(?:Матеріал|Комплектуючі)\s*·/iu.test(line))
    .join("\n").trim();
}
