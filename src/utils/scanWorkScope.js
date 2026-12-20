import { scanInstructionText } from "./scanTranslation.js";
import { stripWorkPrices } from "./workerInstructions.js";

const trades = {
  lvp: "LVP",
  carpet: "Carpet",
  tile: "Tile",
  laminate: "Laminate",
  hardwood: "Hardwood",
};
const terms = {
  lvp: /\b(?:LVP|LVT|vinyl plank|vinyl flooring)\b/i,
  carpet: /\bcarpet\b/i,
  tile: /\b(?:tile|ceramic|porcelain)\b/i,
  laminate: /\blaminate\b/i,
  hardwood: /\b(?:hardwood|wood flooring)\b/i,
};
const names = {
  lvp: "Монтаж вінілового покриття (LVP)",
  carpet: "Монтаж ковроліну (Carpet)",
  tile: "Монтаж плитки (Tile)",
  laminate: "Монтаж ламінату (Laminate)",
  hardwood: "Монтаж дерев’яної підлоги (Hardwood)",
};
const accessory = /\b(?:stair\s+(?:cap|nosing)|nosing|transition|reducer|accessories)\b/i;
const nonspecificArea = /^(?:all areas|entire (?:house|home)|whole (?:house|home))$/i;
const install = /\b(?:install(?:ation|ing)?|lock(?:ing)?|lay(?:ing)?|labou?r)\b/i;
const otherAction = /\b(?:remove|removal|repair|dispos(?:e|al)|prep(?:aration)?|delivery|levell?ing|sand(?:ing)?|stairs?|treads?|risers?|nosing|replacement|replace|reinstall|patch|caulk|silicone)\b/i;
const operationOnly = /^(?:install(?:ation)?|labou?r|work|task|unknown)$/i;
const stairWork = /\b(?:stairs?|staircase|treads?|risers?|stringers?)\b/i;

const clean = value => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
const normalized = value => clean(value).normalize("NFKC").toLowerCase();
const evidence = row => [row.name, row.description, ...(row.sources ?? []).map(source => source.raw_text)].filter(Boolean).join(" ");
const fromText = value => Object.keys(terms).filter(trade => terms[trade].test(value));

function tradeFor(row) {
  const title = fromText([row.name, row.description].filter(Boolean).join(" "));
  if (title.length === 1) return title[0];
  if (title.length > 1) return null;
  const found = fromText(evidence(row));
  return found.length === 1 ? found[0] : null;
}

export function scanRowCategory(row) {
  if (row.category === "labor") return "labor";
  if (row.category === "accessory" ||
      (["miscellaneous", "unknown", "material"].includes(row.category) && accessory.test(row.name ?? ""))) {
    return "accessory";
  }
  return row.category;
}

export function isFlooringInstallation(row) {
  const printed = [row.name, row.description].map(clean).filter(Boolean);
  const includedDelivery = /\b(?:with|includes?) materials? delivery\b/i;
  const actions = printed.join(" ").replace(includedDelivery, "");
  return Boolean(tradeFor(row) && printed.some(part => install.test(part) && !operationOnly.test(part)) &&
    !otherAction.test(actions) && !/^(?:not|no|do not|delivery|deliver|silicone|caulk)\b/i.test(clean(row.name)));
}

export function localizedScanWorkName(row) {
  const area = clean(row.area) || clean(row.name);
  const localizedArea = {
    basement: "Підвал",
    "main floor": "Основний поверх",
    "first floor": "Перший поверх",
    "second floor": "Другий поверх",
    "third floor": "Третій поверх",
    stairs: "Сходи",
  }[normalized(area)];
  if (isFlooringInstallation(row)) {
    const trade = tradeFor(row);
    let title = names[trade];
    if (trade === "lvp") {
      const source = evidence(row);
      if (/\b(?:glue[ -]?down|full[ -]?spread)\b/i.test(source)) title = "Монтаж клейового вінілу (Glue Down LVP)";
      else if (/\b(?:lock(?:ing)?|click)\b/i.test(source)) title = "Монтаж замкового вінілу (LVP)";
    }
    return [title, localizedArea].filter(Boolean).join(" — ");
  }
  const modelName = clean(stripWorkPrices(row.work_name_uk));
  return /\p{Script=Cyrillic}/u.test(modelName) && modelName.length <= 160 ? modelName : "";
}

function sharePage(a, b, sameLine = false) {
  return (a.sources ?? []).some(left =>
    (b.sources ?? []).some(right => Number.isInteger(left.image) && left.image === right.image &&
      (!sameLine || (left.line && String(left.line) === String(right.line)))));
}

function noteTrades(note) {
  const source = clean(note.original || note.ukrainian);
  const actors = source.matchAll(/\b(((?:tile|lvp|lvt|vinyl plank|carpet|laminate|hardwood)(?:\s*(?:,|and|\/|&)\s*)?)+)\s+(?:installers?|crews?)\b/gi);
  return [...new Set(Array.from(actors).flatMap(match => fromText(match[1])))];
}

function scopeClashes(a, b) {
  return Boolean(a && b && a !== b && !nonspecificArea.test(a) && !nonspecificArea.test(b));
}

function uniqueRows(items) {
  return [...new Map(items.map(item => [normalized(item.original || item.text), item])).values()];
}

// Physical row numbers can drift when a printed line contains material and labor.
const operations = [
  { note: /\b(?:floor (?:levell?(?:ing|er)|sanding)|level(?:l?ing)? and sanding)\b|вирівнюв|шліфув/i,
    job: /\b(?:prep(?:aration)?|levell?ing|sanding)\b|підготовк|вирівнюв|шліфув/i },
  { note: /\b(?:water|gas|plumbing)(?:\s+(?:or|and|\/)\s+\w+)?\s+lines?\b|водопровідн|газов[іих]+ ліні/i,
    job: /\b(?:appliances?|washer|dryer|fridge|stove)\b|переміщення техніки|пральн\p{L}* машин/iu },
  { note: /\b(?:reducers?|transitions?)\b|перехідник|поріж/i,
    job: /\b(?:reducers?|transitions?)\b|перехідник|поріж/i },
];

// A free-text row can contain two instructions. Flag a mismatch for the
// reviewer without moving, dropping or rewriting the original text.
export function checkRowOperation(row) {
  const title = [row.name, row.description, row.work_name_uk].join(" ");
  const notes = [row.line_notes, row.notes, row.details_uk].join(" ");
  return operations.some(op => op.note.test(notes) && !op.job.test(title));
}

function operationTarget(note, physical, labor, route) {
  const text = clean(note.original) || clean(note.ukrainian);
  const hints = operations.filter(op => op.note.test(text));
  if (!hints.length) return undefined;
  if (hints.length !== 1) return null;
  const matches = labor.filter(row => hints[0].job.test([row.name, row.description, row.work_name_uk].join(" ")) &&
    !scopeClashes(normalized(physical?.area), normalized(row.area)) &&
    (!physical?.sources?.length || !row.sources?.length || sharePage(physical, row)));
  if (matches.length !== 1 || (route?.work_id && route.work_id !== matches[0].id)) return null;
  return matches[0];
}

export function scanWorkScope(rows, instructions, semantic) {
  const labor = rows.filter(row => row.category === "labor");
  const installations = labor.filter(isFlooringInstallation);
  const materials = rows.filter(row => row.category === "material" || row.category === "accessory");
  const materialLinks = new Map();
  const notesByWork = new Map();
  const general = [];
  const otherTrades = [];
  const unresolved = [];

  const usableNotes = instructions.flatMap((note) => {
    if (!note) return [];
    const text = stripWorkPrices(scanInstructionText(note).text);
    return text ? [{ ...note, text }] : [];
  });

  for (const material of materials) {
    const physicalNotes = usableNotes.filter(note => note.scope === "work" && note.work_type_id === material.id);
    const hintedTrades = [...new Set(physicalNotes.flatMap(note => {
      const actors = noteTrades(note);
      return actors.length ? actors : fromText(note.original || note.ukrainian || "");
    }))];
    const trade = tradeFor(material) || (hintedTrades.length === 1 ? hintedTrades[0] : null);
    const area = normalized(material.area);
    const compatible = installations.filter(work => (!trade || trade === tradeFor(work)) &&
      !scopeClashes(area, normalized(work.area)));
    const exactArea = compatible.filter(work => area && area === normalized(work.area));
    const sameLine = [...new Set([...compatible, ...labor.filter(work => material.category === "accessory" &&
      stairWork.test([work.name, work.description].join(" ")) && !scopeClashes(area, normalized(work.area)))])]
      .filter(work => sharePage(material, work, true));
    const sameQuantity = exactArea.filter(work => material.unit === "SF" && work.unit === "SF" &&
      Number(material.quantity) > 0 && Number(material.quantity) === Number(work.quantity) &&
      (trade || sharePage(material, work)));
    let match;
    if (sameLine.length === 1) match = sameLine[0];
    else if (sameQuantity.length === 1) match = sameQuantity[0];
    else if (exactArea.length === 1 && (trade || material.category === "accessory") &&
      sharePage(material, exactArea[0])) match = exactArea[0];
    else if (trade && compatible.length === 1 &&
      semantic?.material_links?.some(link => link.source_id === material.id && link.work_id === compatible[0].id)) match = compatible[0];
    if (match) materialLinks.set(material, match);
  }

  for (const note of usableNotes) {
    const physical = rows.find(row => row.id && row.id === note.work_type_id);
    const explicitTrades = noteTrades(note);
    const exact = physical?.category === "labor" ? physical : materialLinks.get(physical);
    const route = semantic?.note_links?.find(link => note.id && link.note_id === note.id);
    const inferred = route?.trade === "project" ? []
      : Object.hasOwn(trades, route?.trade) ? [route.trade] : fromText(note.original || note.ukrainian || "");
    const tradeList = explicitTrades.length ? explicitTrades : inferred;
    const add = work => {
      const entries = notesByWork.get(work) ?? [];
      entries.push(note);
      notesByWork.set(work, entries);
    };
    if (note.scope === "unknown") {
      unresolved.push(note);
      continue;
    }
    if (note.scope === "work" && !explicitTrades.length) {
      const target = operationTarget(note, physical, labor, route);
      if (target !== undefined) {
        if (target) add(target);
        else unresolved.push(note);
        continue;
      }
      if (exact && route?.work_id && route.work_id !== exact.id) {
        unresolved.push(note);
        continue;
      }
    }
    if (note.scope === "work" && exact && (!explicitTrades.length || explicitTrades.includes(tradeFor(exact)))) {
      add(exact);
      continue;
    }
    if (tradeList.length) {
      for (const trade of tradeList) {
        const possible = installations.filter(work => tradeFor(work) === trade);
        if (!possible.length) otherTrades.push({ ...note, trade: trades[trade] });
        else if (possible.length === 1 && note.scope !== "work") add(possible[0]);
        else {
          const stated = normalized(note.original || note.ukrainian);
          const located = possible.filter(row => normalized(row.area) && !nonspecificArea.test(row.area) && stated.includes(normalized(row.area)));
          if (note.scope !== "work" && located.length === 1 && (!route?.work_id || route.work_id === located[0].id)) add(located[0]);
          else unresolved.push(note);
        }
      }
    } else if (note.scope === "general" && route?.trade !== "unknown") {
      general.push(note);
    } else {
      unresolved.push(note);
    }
  }

  return {
    materialLinks,
    notesByWork: new Map([...notesByWork].map(([row, notes]) => [row, uniqueRows(notes)])),
    general: uniqueRows(general),
    otherTrades: [...new Map(otherTrades.map(note => [note.trade + ":" + normalized(note.original || note.text), note])).values()],
    unresolved: uniqueRows(unresolved),
  };
}

export function scanMaterialLabel(row) {
  const product = row.product ?? {};
  const deduped = [...new Set([row.name, product.brand, product.collection, product.color, product.dimensions, product.code]
    .map(stripWorkPrices).filter(Boolean))].filter(part => part === row.name || !normalized(row.name).includes(normalized(part)));
  return deduped.join(" · ");
}
