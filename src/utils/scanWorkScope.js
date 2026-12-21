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
  lvp: /\b(?:LVP|LVT|LVF|vinyl plank|vinyl flooring)\b/i,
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
const wallWork = /\b(?:feature wall|accent wall|wall installation|install(?:ation)? on (?:the )?wall)\b|акцентн\p{L}* стін/iu;
const ceilingWork = /\b(?:ceiling install(?:ation)?|install(?:ation)? on (?:the )?ceiling)\b/i;

// A repeated LVP labor title can describe a wall. Use only its own explicit
// operation note, never a direction such as "point arrows towards the ceiling".
export function surfaceScope(row, instructions) {
  if (row.category !== "labor") return "";
  const own = instructions.filter(note => note?.scope === "work" && row.id &&
    note.work_type_id === row.id && /\b(?:wall installation|ceiling install(?:ation)?)\b/i.test(note.original));
  const text = [row.name, row.description, ...own.map(note => note.original)].join(" ");
  if (/\b(?:do not|no|except|exclude[ds]?|by others)\b/i.test(text)) return "";
  if (ceilingWork.test(text)) return "ceiling";
  if (wallWork.test(text)) return /\bchevron\b/i.test(text) ? "wall-chevron" : "wall";
  return "";
}
const nonFloorWork = /\b(?:underlay(?:ment)?|patch(?:ing)?|skim coat|upcharge|surcharge|reducer|transition|stairnosing)\b/i;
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
  // An uncertain fitting task must remain available for manual selection.
  if (row.category === "unknown" && install.test([row.name, row.description].join(" "))) return "unknown";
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
  return Boolean(!row.surfaceScope && !ceilingWork.test(actions) && tradeFor(row) && printed.some(part => install.test(part) && !operationOnly.test(part)) &&
    !wallWork.test(actions) && !nonFloorWork.test(actions) && !otherAction.test(actions) && !/^(?:not|no|do not|delivery|deliver|silicone|caulk)\b/i.test(clean(row.name)));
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
    const action = [row.name, row.description].join(" ");
    let title = names[trade];
    if (trade === "lvp" && /\bLVF\b/i.test(action)) {
      title = /\bfloating\b/i.test(action) ? "Плаваючий монтаж вінілу (LVF)" : "Монтаж вінілового покриття (LVF)";
    }
    if (trade === "lvp") {
      const source = evidence(row);
      if (/\b(?:glue[ -]?down|full[ -]?spread)\b/i.test(source)) title = "Монтаж клейового вінілу (Glue Down LVP)";
      else if (/\b(?:lock(?:ing)?|click)\b/i.test(source)) title = "Монтаж замкового вінілу (LVP)";
    }
    const pattern = /\bherringbone\b/i.test(action) ? "ялинка" : /\bchevron\b/i.test(action) ? "шеврон" : "";
    return [title, pattern, localizedArea].filter(Boolean).join(" — ");
  }
  const modelName = clean(stripWorkPrices(row.work_name_uk));
  if (row.surfaceScope && tradeFor(row) === "lvp" && install.test(evidence(row)) && !otherAction.test(evidence(row))) {
    if (row.surfaceScope === "ceiling") return /стел/iu.test(modelName) ? modelName : "Монтаж LVP на стелю";
    if (/стін/iu.test(modelName) && (row.surfaceScope !== "wall-chevron" || /шеврон/iu.test(modelName))) return modelName;
    return "Монтаж LVP на стіну" + (row.surfaceScope === "wall-chevron" ? " — шеврон" : "");
  }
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
const transition = /\b(?:reducers?|transitions?)\b|перехідник|перехідн\p{L}* профіл|поріж/iu;
const siliconeBan = /\b(?:do not|don't|never|no)\s+(?:(?:apply|use|install)\s+)?silicone\b|не\s+(?:нанос|застосов|використов)\p{L}*\s+силікон/iu;
const operations = [
  { note: /\b(?:floor (?:levell?(?:ing|er)|sanding)|level(?:l?ing)? and sanding)\b|вирівнюв|шліфув/i,
    job: /\b(?:prep(?:aration)?|levell?ing|sanding|patch(?:ing)?|skim coat)\b|підготовк|вирівнюв|шліфув|шпаклюв/i },
  { note: /\b(?:water|gas|plumbing)(?:\s+(?:or|and|\/)\s+\w+)?\s+lines?\b|водопровідн|газов[іих]+ ліні/i,
    job: /\b(?:appliances?|washer|dryer|fridge|stove)\b|переміщення техніки|пральн\p{L}* машин/iu },
  { note: transition, job: transition },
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
  // Prep by area and leveler by bag may coexist. Keep a valid printed attachment.
  if (matches.length > 1 && matches.includes(physical) && (!route?.work_id || route.work_id === physical.id)) return physical;
  if (matches.length !== 1 || (route?.work_id && route.work_id !== matches[0].id)) return null;
  return matches[0];
}

export function scanWorkScope(rows, instructions, semantic) {
  const labor = rows.filter(row => row.category === "labor");
  const installations = labor.filter(isFlooringInstallation);
  const walls = labor.filter(work => work.surfaceScope?.startsWith("wall"));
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
    const onWall = physicalNotes.some(note => wallWork.test(note.original || note.ukrainian));
    const compatible = (onWall ? walls : installations).filter(work => (!trade || trade === tradeFor(work)) &&
      !scopeClashes(area, normalized(work.area)));
    const exactArea = compatible.filter(work => area && area === normalized(work.area));
    const sameLine = [...new Set([...compatible, ...labor.filter(work => material.category === "accessory" &&
      stairWork.test([work.name, work.description].join(" ")) && !scopeClashes(area, normalized(work.area)))])]
      .filter(work => sharePage(material, work, true));
    const sameQuantity = compatible.filter(work =>
      (exactArea.includes(work) || (trade && sharePage(material, work) && (!area || !normalized(work.area)))) &&
      material.unit === "SF" && work.unit === "SF" &&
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
    const text = clean(note.original || note.ukrainian);
    const compatible = installations.filter(work =>
      (!tradeList.length || tradeList.includes(tradeFor(work))) &&
      !scopeClashes(normalized(physical?.area), normalized(work.area)) &&
      (!physical?.sources?.length || !work.sources?.length || sharePage(physical, work)));
    const single = compatible.length === 1 ? compatible[0] : null;
    const agrees = work => work && (!route?.work_id || route.work_id === work.id);

    // Floor Show prints scope on a product above its SF and PC labor lines.
    // Only use a contiguous, same-image group. Never cross the next product.
    if (note.scope === "work" && physical?.category === "material" && !explicitTrades.length &&
        tradeFor(physical) === "lvp" && physical.unit === "SF" && !wallWork.test(text)) {
      const group = [];
      for (let k = rows.indexOf(physical) + 1; k < rows.length; k++) {
        const row = rows[k];
        if (row.category !== "labor" || !sharePage(physical, row)) break;
        if (tradeFor(row) === "lvp" && !scopeClashes(normalized(physical.area), normalized(row.area))) group.push(row);
      }
      const stairInstall = row => stairWork.test([row.name, row.description].join(" ")) &&
        !/\b(?:remov\w*|repair|upcharge|surcharge|disposal)\b/i.test(row.name + " " + row.description);
      const stairs = group.filter(stairInstall);
      // Some tickets put the stair charge first. Require an explicit model
      // link and a single compatible stair task on this page in that case.
      if (!stairs.length && route?.work_id) {
        const candidates = labor.filter(row => stairInstall(row) && tradeFor(row) === "lvp" &&
          sharePage(physical, row) && !scopeClashes(normalized(physical.area), normalized(row.area)));
        if (candidates.length === 1 && candidates[0].id === route.work_id &&
            rows.indexOf(candidates[0]) + 1 === rows.indexOf(physical)) stairs.push(candidates[0]);
      }
      const floors = group.filter(row => compatible.includes(row) && row.unit === "SF");
      const stairNote = stairWork.test(text);
      const layout = /\b(?:layout|front to back|perpendicular|degree angle|install (?:the )?.*floor)\b/i.test(text);
      if (stairNote && !stairs.length && !transition.test(text) &&
          labor.some(row => stairInstall(row) && tradeFor(row) === "lvp" && sharePage(physical, row))) {
        unresolved.push(note);
        continue;
      }
      if (stairNote && stairs.length && !transition.test(text)) {
        const mixed = /\b(?:floor(?:ing)? (?:and|including)|throughout|stairs and floor|main floor,|bedrooms?|bathrooms?|laundry)\b/i.test(text);
        if (!mixed && stairs.length === 1 && agrees(stairs[0])) add(stairs[0]);
        else unresolved.push(note);
        continue;
      }
      if (layout && !stairNote && !transition.test(text) && floors.length === 1 && stairs.length &&
          !otherAction.test(text) && (!exact || exact === floors[0])) {
        if (agrees(floors[0])) add(floors[0]);
        else unresolved.push(note);
        continue;
      }
    }
    if (wallWork.test(text) && !explicitTrades.length && physical?.category !== "labor") {
      const targets = walls.filter(work => (!tradeList.length || tradeList.includes(tradeFor(work))) &&
        !scopeClashes(normalized(physical?.area), normalized(work.area)) &&
        (!physical?.sources?.length || !work.sources?.length || sharePage(physical, work)));
      const wall = targets.includes(exact) ? exact : targets.length === 1 ? targets[0] : null;
      if (agrees(wall)) add(wall);
      else unresolved.push(note);
      continue;
    }
    if (transition.test(text) && !explicitTrades.length) {
      const separate = labor.filter(work => transition.test([work.name, work.description, work.work_name_uk].join(" ")));
      const target = separate.length ? operationTarget(note, physical, labor, route)
        : (exact && compatible.includes(exact) ? exact : single);
      if (agrees(target) && (!physical || physical.category !== "labor" || separate.length || physical === target)) add(target);
      else unresolved.push(note);
      continue;
    }

    // Only an unconditional, project-wide ban can be shared across several floor jobs.
    if (note.scope === "general" && !physical && !explicitTrades.length && !tradeList.length &&
        !route?.work_id && compatible.length > 1 &&
        /^(?:please\s+)?(?:do not|don't|never)\s+(?:apply\s+)?silicone\s*(?:[.!]|$|\s*[-–—]\s*\S+\s+will\s+silicone\b)/i.test(text) &&
        !/\b(?:except|unless|only|if|over|around|under|where)\b/i.test(text)) {
      compatible.forEach(add);
      general.push(note);
      continue;
    }
    // A prohibition still applies to our installer when another company does the sealing.
    if (siliconeBan.test(text) && !explicitTrades.length &&
        (!physical || exact === single) && agrees(single)) {
      add(single);
      if (note.scope === "general") general.push(note);
      continue;
    }
    // The installer may be unspecified. Keep this visible for review, never assign it by proximity.
    if (!physical && !explicitTrades.length && !tradeList.length &&
        /\bsilicone\b/i.test(text) && /\b(?:windows?|upper cabinets?)\b/i.test(text) && !route?.work_id) {
      unresolved.push(note);
      continue;
    }
    // Recover a missing scope only when both the row and the model point to the same job.
    if (note.scope === "unknown") {
      const target = operationTarget(note, physical, labor, route);
      if (exact && route?.work_id === exact.id && (target === undefined || target === exact) &&
          (!tradeList.length || tradeList.includes(tradeFor(exact)))) add(exact);
      else unresolved.push(note);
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
