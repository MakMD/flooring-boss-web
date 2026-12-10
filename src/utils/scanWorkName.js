import { maxCustomWorkNameLength } from "./workDetails.js";

const text = (value) => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
const nameKey = (value) => text(value).normalize("NFKC").toLowerCase()
  .replace(/[&+]/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const namesByAlias = new Map([
  ["lvp locking labor", "LVP Locking Labor"],
  ["lvp locking labour", "LVP Locking Labor"],
  ["lvp click install", "LVP Locking Labor"],
  ["vinyl plank locking", "Vinyl Plank Locking"],
  ["general prep work", "General Prep Work"],
  ["floor leveling and sanding", "Floor Leveling & Sanding"],
  ["floor levelling and sanding", "Floor Leveling & Sanding"],
  ["appliance manipulation per piece", "Move Appliances — Per Piece"],
  ["move appliances per piece", "Move Appliances — Per Piece"],
  ["tread and riser installation", "Stair Installation — Treads & Risers"],
  ["treads and risers installation", "Stair Installation — Treads & Risers"],
  ["install on treads risers stringers and capping", "Stair Installation — Treads, Risers, Stringers & Capping"],
  ["remove and dispose carpet per step", "Remove & Dispose of Carpet — Per Step"],
  ["remove dispose carpet per step", "Remove & Dispose of Carpet — Per Step"],
]);

function standardizeName(name) {
  const key = nameKey(name);
  const flooringInstall = /^installation of (lvt lvp|lvp lvt|lvp|lvt)(?: (renovation|new construction))?$/.exec(key);
  if (!flooringInstall) return namesByAlias.get(key) ?? name;
  const covering = flooringInstall[1].split(" ").join("/").toUpperCase();
  const context = flooringInstall[2];
  return covering + " Installation" +
    (context ? " — " + (context === "renovation" ? "Renovation" : "New Construction") : "");
}

const areaOnly = /^(?:basement|(?:main|ground|first|second|third|upper|lower) floor|stairs?|staircase)$/;
const namedOperation = /\b(?:install(?:ation)?|removal|repair|prep|replacement|levell?ing|sanding|delivery|labou?r|locking)\b/;
const genericName = /^(?:work|flooring|installation|install|labou?r|installation labou?r|task|service|miscellaneous|unknown(?: work)?|line \d+|all areas|lvp|lvt|vinyl plank|carpet|hardwood|laminate|tile|\d+)$/;

function isOperation(description) {
  const key = nameKey(description);
  return namesByAlias.has(key) || /^(?:installation|install|remove|repair|replace|deliver|level|sand|prep|move|supply|apply|grind|patch|restretch|reinstall) .+/.test(key);
}

function includesWords(title, part) {
  return (" " + nameKey(title) + " ").includes(" " + nameKey(part) + " ");
}

function matchTemplate(title, sourceName, templates) {
  const titleKey = nameKey(title);
  const active = templates.filter(({ name, is_archived }) =>
    typeof name === "string" && is_archived !== true && name.trim().length <= maxCustomWorkNameLength);

  // Prefer the exact printed title when it expresses the same complete scope.
  if (nameKey(standardizeName(sourceName)) === titleKey) {
    const printedMatches = active.filter((item) => nameKey(item.name) === nameKey(sourceName));
    if (printedMatches.length === 1) return printedMatches[0].name.trim();
  }

  const exact = active.filter((item) => nameKey(item.name) === titleKey);
  if (exact.length) return exact.length === 1 ? exact[0].name.trim() : title;
  const equivalent = active.filter((item) => nameKey(standardizeName(text(item.name))) === titleKey);
  return equivalent.length === 1 ? equivalent[0].name.trim() : title;
}

export function scanWorkName(row, templates) {
  const sourceName = [row.name, row.product_name, row.item].map(text).find(Boolean) || "";
  const description = text(row.description);
  if (row.category !== "labor") {
    return { name: sourceName || description || "Unknown Work", scanSourceName: sourceName };
  }

  const area = text(row.area);
  const sourceKey = nameKey(sourceName);
  const isAreaOnly = sourceKey.split(" and ").every((part) => areaOnly.test(part));
  const generic = !sourceKey || genericName.test(sourceKey) || isAreaOnly;
  const standardDetail = standardizeName(description);
  let name = standardizeName(sourceName);
  let detail = description;

  if (generic) {
    name = isOperation(description) ? standardDetail : "";
    detail = "";
  } else if (standardDetail.startsWith("Stair Installation —") && name === "LVP Locking Labor") {
    name = "LVP " + standardDetail;
    detail = "";
  } else if (isOperation(description) && !isOperation(sourceName) && !namedOperation.test(sourceKey)) {
    name = standardDetail;
    detail = sourceName;
  }

  if (!name) {
    return { name: "", scanSourceName: sourceName, needsNameReview: true };
  }

  const areaLabel = area || (isAreaOnly ? sourceName : "");
  const scope = [
    detail && !genericName.test(nameKey(detail)) && !includesWords(name, detail) ? detail : "",
    areaLabel && nameKey(areaLabel) !== "all areas" && !includesWords(name + " " + detail, areaLabel) ? areaLabel : "",
  ].filter(Boolean);

  const proposed = [name, ...scope].join(" — ");
  if (proposed.length <= maxCustomWorkNameLength) {
    return { name: matchTemplate(proposed, sourceName, templates), scanSourceName: sourceName };
  }

  // Preserve scope in the saved notes when the display title exceeds its limit.
  const boundedName = name.length <= maxCustomWorkNameLength
    ? name
    : name.slice(0, maxCustomWorkNameLength - 1).trimEnd() + "…";
  return {
    name: boundedName,
    scanSourceName: sourceName,
    needsNameReview: true,
    scopeNotes: [...new Set([sourceName || name, description, areaLabel].filter(Boolean))].join("\n"),
  };
}
