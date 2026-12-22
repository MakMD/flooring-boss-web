import { scanChecks } from "./scanChecks.js";
import { importedWorkAmount, plannedSquareFeet } from "./workDetails.js";
import { scanRowTranslation } from "./scanTranslation.js";
import { stripWorkPrices, workerTaskInstructions, withTransitionType } from "./workerInstructions.js";
import { scanWorkName } from "./scanWorkName.js";
import { checkRowOperation, isFlooringInstallation, localizedScanWorkName, scanMaterialLabel, scanRowCategory, scanWorkScope, surfaceScope } from "./scanWorkScope.js";

// Drop repeated summaries only. Linked source instructions remain verbatim for the evidence check.
const phrase = text => text.toLowerCase().replace(/[.!;]+$/u, "").replace(/\s+/gu, " ").trim()
  .replace(/монтажник (?:має |повинен )?(?:постачає та встановлює|надати та встановити|поставити та встановити)/gu, "монтажник постачає та встановлює")
  .replace(/вирівнювання та шліфування підлоги \(вирівнювальну суміш надає монтажник\)/gu,
    "вирівнювання та шліфування підлоги; вирівнювальну суміш надає монтажник");
// Compare only the generated zone label. Keep source notes, qualifiers and negations intact.
const zoneKey = text => phrase(text)
  .replace(/^(?:увесь|весь) основний(?: \(перший\))? поверх$/u, "увесь основний поверх")
  .replace(/сходовий майданчик/gu, "майданчик")
  .replace(/пральної та сушильної машин/gu, "пральна машина та сушарка")
  .replace(/(?<!\p{L})пральні(?!\p{L})/gu, "пральня")
  .replace(/(?<!\p{L})спальні(?!\p{L})/gu, "спальня")
  .replace(/(?<!\p{L})коридорі(?!\p{L})/gu, "коридор")
  .replace(/ та /gu, ", ");
function hasZone(body, label) {
  const key = zoneKey(label);
  return body.split(/[\n.!?]+/u).some(line => {
    const value = zoneKey(line.trim());
    if (value === key || value.startsWith(key + " — ") || value === "переміщення " + key) return true;
    // Only a positive installation statement can replace a generated room list.
    const action = /^(?:поставити (?:й|і|та) )?(?:укласти|вкласти|змонтувати|монтаж|зона)(?=[ :])/u;
    if (!action.test(line.trim().toLowerCase()) ||
        /(?<!\p{L})(?:не|ні|без|крім|окрім|виключити|винятком|тільки|лише|якщо)(?!\p{L})/iu.test(line)) return false;
    return [": ", ": у ", ": в ", " у ", " в "].some(prefix => value.endsWith(prefix + key));
  });
}
const sentences = text => text.split(/(?<=[.!?])\s+|\n+/u).filter(Boolean);
function taskNotes(parts, summary, area, allAreas) {
  const notes = [...new Set(parts.map(workerTaskInstructions).filter(Boolean))];
  const introParts = sentences(workerTaskInstructions(summary));
  // Never merge across rows, or across a qualifier such as a room, quantity or exclusion.
  const typedSummary = /^(?:постачання та монтаж гумового або вінілового перехідного профілю|(?:забезпечити|поставити|надати) (?:та|й|і) (?:установити|встановити) гумовий або вініловий перехідний профіль)\.?$/iu;
  const duty = notes.findIndex(text => withTransitionType(text) !== text);
  const merge = duty >= 0 && notes.length === 1 && introParts.some(text => typedSummary.test(text));
  if (merge) notes[duty] = withTransitionType(notes[duty]);
  const known = new Set(notes.flatMap(sentences).map(phrase));
  const intro = introParts.filter(sentence => {
    const key = phrase(sentence);
    if (merge && typedSummary.test(sentence)) return false;
    if (known.has(key)) return false;
    if (allAreas && notes.length && /^(?:усі|всі) зони$/u.test(key) &&
        notes.some(note => /^(?:укласти|вкласти|змонтувати) /iu.test(note))) return false;
    if (duty >= 0 && key === "постачання та монтаж перехідного профілю") return false;
    known.add(key);
    return true;
  });
  const zone = workerTaskInstructions(area);
  const body = [...intro, ...notes].join("\n");
  const places = {
    "main floor": "Основний поверх", "whole main floor": "Увесь основний поверх",
    "basement floor + landing only": "Лише підлога підвалу та майданчик",
    "basement floor: rec room": "Цокольний поверх: кімната відпочинку",
    "stairs to basement": "Сходи до підвалу", "washer and dryer": "Пральна машина та сушарка",
  };
  const place = zone.replace(/^Зона:\s*/u, "");
  const label = Object.hasOwn(places, phrase(place)) ? places[phrase(place)] : place;
  const showZone = label && !hasZone(body, label);
  return [...new Set([intro.join(" "), showZone && "Зона: " + label, ...notes].filter(Boolean))].join("\n");
}

function separateFloorArea(rows, data) {
  if (rows.length !== 2 || data.validation?.labor_total_check !== "matched" ||
      rows.some(row => row.sources?.length !== 1 || !Number.isFinite(row.quantity) ||
        Math.abs(row.quantity * 100 - Math.round(row.quantity * 100)) > 1e-6) ||
      data.issues?.some(i => ["VERIFICATION_DISAGREEMENT", "MISSING_NUMERIC_EVIDENCE", "ROW_CONFLICT",
        "MISSING_ROW_EVIDENCE", "UNCONFIRMED_OVERLAP", "DUPLICATE_LINE_ID", "MISSING_PAGES"].includes(i.code))) return null;
  const zones = rows.map(row => row.area?.trim() || "");
  if (rows.some((row, i) => !row.sources[0]?.raw_text?.toLowerCase().replace(/\s+/g, " ")
    .includes(zones[i].toLowerCase()))) return null;
  if (!zones.some(zone => /^(?:whole |entire )?main floor$/i.test(zone)) ||
      !zones.some(zone => /^basement(?: floor)?(?: \+ landing)?(?: only)?$/i.test(zone))) return null;
  const sources = rows.map(row => row.sources?.[0]);
  if (!sources[0]?.image || sources[0].image !== sources[1]?.image ||
      !sources.every(s => s.line) || sources[0].line === sources[1].line ||
      !rows.every(row => row.unit === "SF" && row.quantity === row.sq_ft && row.quantity > 1 &&
        row.rate > 0 && row.amount > 0 && Math.abs(Math.round(row.quantity * row.rate * 100) - Math.round(row.amount * 100)) <= 1)) return null;
  const sum = rows.reduce((total, row) => total + Math.round(row.quantity * 100), 0) / 100;
  try { return plannedSquareFeet(sum); } catch { return null; }
}

const categoryLabels = {
  labor: "Робота",
  material: "Матеріал",
  accessory: "Комплектуючі",
  miscellaneous: "Інше",
  unknown: "Потребує перевірки",
};

export function scanImportReview(data, translationNeedsReview = false, templates = []) {
  const sourceRows = ([data.work_types, data.work_orders, data.items].find(Array.isArray) ?? [])
    .filter(row => row && typeof row === "object")
    .map(row => ({ ...row, category: scanRowCategory(row) }));
  const instructions = Array.isArray(data.instructions) ? data.instructions : [];
  for (const row of sourceRows) row.surfaceScope = surfaceScope(row, instructions);
  const scope = scanWorkScope(sourceRows, instructions, data.semantic);
  const linkedMaterials = new Map();
  const materials = sourceRows.filter(row => ["material", "accessory"].includes(row.category)).map(row => {
    const work = scope.materialLinks.get(row);
    const item = {
      id: row.id, kind: row.category, name: scanMaterialLabel(row) || "Назва не розпізнана", product: row.product,
      quantity: row.quantity, unit: row.unit, area: row.area, work_id: work?.id, sources: row.sources ?? [],
    };
    if (work) linkedMaterials.set(work, [...(linkedMaterials.get(work) ?? []), item]);
    return item;
  });
  const rows = sourceRows.map((row) => {
    const fallback = scanWorkName({
      ...row, name: stripWorkPrices(row.name), description: stripWorkPrices(row.description),
    }, templates);
    const localized = row.category === "labor" && fallback.name ? localizedScanWorkName(row) : "";
    const name = localized || fallback.name;
    const needsNameReview = !localized && fallback.needsNameReview;
    const translation = scanRowTranslation(row);
    const materialsForWork = linkedMaterials.get(row) ?? [];
    const knownCategory = Object.hasOwn(categoryLabels, row.category);
    const excluded = knownCategory && row.category !== "labor";
    const area = localized && row.area && !/^(?:all areas|whole house|entire house)$/i.test(row.area.trim()) ? "Зона · " + row.area : "";
    const parts = [
      row.line_notes || row.notes,
      ...(scope.notesByWork.get(row) ?? []).map(note => note.text),
      fallback.scopeNotes,
    ];
    const notes = row.category === "labor" ? taskNotes(parts, translation, area, /^all areas$/i.test(row.area?.trim()))
      : [...new Set([row.details_uk ? translation : "", ...parts].map(stripWorkPrices).filter(Boolean))].join("\n");
    return {
      ...row,
      name,
      scanName: name,
      scanSourceName: fallback.scanSourceName,
      translation,
      materials: materialsForWork,
      needsNameReview,
      notes,
      scanNotes: notes,
      excluded,
      scanExcluded: excluded,
      categoryLabel: knownCategory ? categoryLabels[row.category] : "Без категорії",
      quantityLabel: row.quantity == null ? "" : [row.quantity, row.unit === "UNKNOWN" ? row.unit_raw : row.unit].filter((part) => part != null && part !== "").join(" "),
    };
  });

  // Group a repeated flooring warning on the same page for display only.
  const conflicts = new Set(Array.isArray(data.issues) ? data.issues
    .filter(i => i?.code === "FLOORING_TYPE_CONFLICT" && i.severity === "review").map(i => i.path) : []);
  const duplicatePlanWarning = i => i.code === "OCR_UNCERTAINTY" && i.path && conflicts.has(i.path) &&
    /^(?:у плані проєкту|у project plan|project plan) (?:зазначено |вказано )?(?:laminate|ламінат),? (?:а |тоді як )?[ву] рядку (?:монтажу [—–-]|робіт зазначено монтаж) (?:lvt\/lvp|lvp|вініл)(?:[;,] (?:тип покриття потребує уточнення|потрібна перевірка типу покриття))?[.]?$/iu.test((i.message ?? "").trim());
  // A specific unresolved direction already asks for its installer. Only suppress
  // a standalone "installer unspecified" warning for the same surfaces and page.
  const sealLocations = /^(?:нанести силікон|герметизувати силіконом) навколо (?:плінтусних )?лиштв на вікнах,? (?:а також|і|та) (?:уздовж нижнього боку|знизу|з нижнього боку) верхніх шаф[.]?$/iu;
  const sealPages = new Set(scope.unresolved.filter(note => sealLocations.test(note.text))
    .flatMap(note => (note.sources ?? []).map(source => "images." + source.image)));
  const duplicateInstallerWarning = i => i.code === "OCR_UNCERTAINTY" && sealPages.has(i.path) &&
    /^(?:не зазначено, хто відповідає за силіконування лиштв на вікнах і нижнього боку верхніх шаф|для герметизації лиштв на вікнах і нижнього боку верхніх шаф відповідального виконавця не зазначено)[.]?$/iu.test(i.message?.trim());
  const reviewMessages = Array.isArray(data.issues)
    ? data.issues.filter((issue) => issue?.severity === "review" && !duplicatePlanWarning(issue) && !duplicateInstallerWarning(issue)).map((issue) => issue.message)
    : data.warnings;
  const issues = Array.isArray(reviewMessages)
    ? reviewMessages.filter((message) => typeof message === "string" && message.trim())
    : [];
  if (translationNeedsReview) issues.push("Звірте переклад і те, до якої роботи належать інструкції.");
  for (const text of new Set(scope.unresolved.map(note => workerTaskInstructions(note.text)))) {
    issues.push(text ? "Нотатка без однозначної роботи · " + text : "Є нотатки без однозначної роботи. Звірте їх з оригіналом.");
  }
  if (rows.some((row) => row.needsNameReview && !row.name)) {
    issues.push("Для частини рядків не визначено назву роботи. Впишіть дію або виключіть рядок.");
  }
  if (rows.some((row) => row.needsNameReview && row.name)) {
    issues.push("Довгі назви скорочено. Повний текст і область роботи збережено в примітці рядка.");
  }
  if (rows.some(row => row.category === "unknown")) {
    issues.push("Перевірте рядки без визначеної категорії. Додайте їх, якщо це роботи.");
  }

  sourceRows.forEach((row, index) => {
    if (row.category === "labor" && checkRowOperation(row)) {
      issues.push("Рядок " + (index + 1) + " · інструкція може стосуватися іншої роботи. Звірте її з джерелом.");
    }
  });

  const chargeLines = new Map();
  rows.forEach((row, index) => {
    if (row.category !== "labor" || !row.name || !(row.amount > 0)) return;
    const key = JSON.stringify([row.name.trim().toLowerCase(), row.quantity, row.unit, Number(row.amount)]);
    const first = chargeLines.get(key);
    if (first) issues.push(`Рядки ${first} і ${index + 1} мають однакові назву, кількість і суму. Звірте зони та перевірте, чи це дві окремі роботи.`);
    else chargeLines.set(key, index + 1);
  });

  // Installation, prep and removal may overlap. Require explicitly disjoint levels.
  const laborAreas = rows.filter((row) => row.category === "labor" && !row.surfaceScope && Number(row.sq_ft) > 0);
  const installationAreas = rows.filter((row, index) => row.category === "labor" && Number(row.sq_ft) > 0 &&
    isFlooringInstallation(sourceRows[index]));
  const areaRows = installationAreas.length && installationAreas.every(row => row.sources?.length) ? installationAreas : laborAreas;
  const splitArea = installationAreas.length === sourceRows.filter(row => row.category === "labor" && isFlooringInstallation(row)).length
    ? separateFloorArea(installationAreas, data) : null;
  let plannedArea = null;
  let plannedAreaSource = null;
  const possibleMinimum = areaRows.length === 1 && Number(areaRows[0].sq_ft) === 1 &&
    materials.some(item => item.kind === "material" && item.unit === "SF" && Number(item.quantity) > 1);
  if (possibleMinimum) {
    issues.push("В ордері 1 ft² роботи й більша площа матеріалу. Звірте фактичну площу монтажу.");
  } else if (areaRows.length === 1) {
    try {
      const row = areaRows[0];
      plannedArea = plannedSquareFeet(row.sq_ft);
      plannedAreaSource = { name: row.name, page: row.sources?.[0]?.page, image: row.sources?.[0]?.image };
    } catch {
      issues.push("Площа з ордера потребує ручної перевірки.");
    }
  } else if (splitArea) {
    plannedArea = splitArea;
    plannedAreaSource = { name: "Основний поверх + підвал", image: installationAreas[0].sources[0].image };
    issues.push("Площу складено з двох зон (основний поверх і підвал). Звірте межі зон.");
  } else if (areaRows.length > 1) {
    issues.push("У кількох роботах указано площу. Звірте загальну площу з ордером і введіть її вручну.");
  }
  if (rows.length === 0) issues.push("Звірте ордер перед збереженням проєкту без робіт.");

  const installation = installationAreas[0];
  const areaIssues = Array.isArray(data.issues) ? data.issues : [];
  const reliableArea = installationAreas.length === 1 && installation.sources?.length &&
    sourceRows.filter(row => row.category === "labor" && isFlooringInstallation(row)).length === 1 &&
    areaIssues.every(issue => {
      if (["MISSING_NUMERIC_EVIDENCE", "MISSING_ROW_EVIDENCE"].includes(issue?.code)) {
        const [, id, field] = /^work_types\.([^.]+)(?:\.(\w+))?$/.exec(issue.path || "") || [];
        return Boolean(id && installation.id && (id !== installation.id || ["rate", "amount"].includes(field)));
      }
      return !["ROW_CONFLICT", "DUPLICATE_LINE_ID", "UNCONFIRMED_OVERLAP",
        "MISSING_PAGES", "PDF_LABOR_MISMATCH"].includes(issue?.code);
    });
  const disagreement = areaIssues.some(issue => issue.code === "VERIFICATION_DISAGREEMENT");
  const confirmedArea = reliableArea && !disagreement ? plannedArea : null;
  // The second read may differ only in wording. Prefill for review only if
  // the linked product and the installation independently print the same area.
  const repeatedArea = reliableArea && disagreement && plannedArea > 0 &&
    materials.some(item => item.kind === "material" && item.work_id && item.work_id === installation.id &&
      item.unit === "SF" && Number(item.quantity) === plannedArea && item.sources.length &&
      !areaIssues.some(issue => issue.path === "work_types." + item.id + ".quantity"));
  if (repeatedArea) issues.push("Площу взято з двох однакових значень. Звірте її з нарядом.");
  const evidenceStatus = scanChecks(data, rows, scope, issues);
  return {
    evidenceStatus,
    sourceRowCount: sourceRows.length, laborRowCount: sourceRows.filter(row => row.category === "labor").length,
    rows, plannedArea, plannedAreaSource, confirmedArea, materials,
    prefillArea: splitArea ?? (repeatedArea ? plannedArea : confirmedArea),
    generalInstructions: scope.general.map(note => note.text).join("\n"),
    otherTrades: scope.otherTrades, unresolved: scope.unresolved,
    jobNumber: data.job_number || "", reference: data.reference || "",
    issues: [...new Set(issues)], needsReview: Boolean(data.needs_review || issues.length),
  };
}

export function scannedProjectSaveMessage(error) {
  if (["PGRST202", "PGRST204", "PGRST205", "42P01", "42703"].includes(error?.code)) {
    return "У підключеній базі ще не ввімкнено збереження сканів. Дані й вибрані файли залишилися у відкритій формі.";
  }
  return error?.message || "Не вдалося зберегти сканований проєкт. Спробуйте ще раз.";
}

export async function verifyScannedProjectSchema(client, withDetails = false) {
  // Read no project data. Check the migration before uploading original documents.
  const { error } = await client.from("addresses").select("scan_import_id").limit(0);
  if (error) throw new Error(scannedProjectSaveMessage(error));
  if (withDetails) {
    const { error: detailsError } = await client.from("work_order_scan_details").select("address_id").limit(0);
    if (detailsError) throw new Error(scannedProjectSaveMessage(detailsError));
  }
}

export function scanTotalDiffers(value, printed) {
  if (value == null || String(value).trim() === "" || printed == null) return false;
  const entered = Number(value);
  return Number.isFinite(entered) && Number.isFinite(Number(printed)) &&
    Math.round(entered * 100) !== Math.round(Number(printed) * 100);
}

export function scannedRowAmount(row) {
  if (row.amountEdit === undefined) return importedWorkAmount(row);
  const text = row.amountEdit.trim().replace(",", ".");
  return text ? Number(text) : null;
}

const scanFieldDefault = (field) => field === "project_type" ? "Address" : "";
const compareField = (value) => String(value ?? "").trim();

export function applyScanFields(current, fields) {
  const previous = current.scan_review?.appliedFields ?? {};
  const appliedFields = {};
  const suggestions = {};
  const next = { ...current };
  let clearedFields = false;
  for (const [field, value] of Object.entries(fields)) {
    const hadScanValue = Object.hasOwn(previous, field);
    const lastValue = hadScanValue ? previous[field] : scanFieldDefault(field);
    const hasValue = compareField(value) !== "";
    if (compareField(current[field]) !== compareField(lastValue)) {
      if (hadScanValue) appliedFields[field] = lastValue;
      if (hasValue && compareField(current[field]) !== compareField(value)) suggestions[field] = value;
    } else if (hasValue) {
      appliedFields[field] = value;
      next[field] = value;
    } else if (hadScanValue) {
      next[field] = scanFieldDefault(field);
      clearedFields = true;
    }
  }
  return { next, appliedFields, clearedFields, suggestions };
}


function scanPartyKey(name) {
  return (typeof name === "string" ? name : "").normalize("NFKC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim()
    .replace(/^the +/, "")
    .replace(/(?: +(ltd|limited|inc|incorporated|corp|corporation))+$/, "");
}

const floorShowNames = ["show floor", "floor show", "floor show flooring"];
const storeAliases = [
  ["touchstone", "touchtone canada", "touchstone canada", "touchstone flooring", "touchtone", "touchtone flooring", "touch stone flooring", "touch tone flooring"],
  ["on side restoration services", "on side restoration", "onside restoration", "onside restoration services"],
  floorShowNames,
];

export function matchScanParty(name, options = [], kind = "builder") {
  const key = scanPartyKey(name);
  if (!key) return null;
  const matches = options.filter((option) => scanPartyKey(option.name) === key);
  if (matches.length) return matches.length === 1 ? matches[0] : null;

  const aliases = kind === "store" && storeAliases.find((group) => group.includes(key));
  if (!aliases) return null;
  const candidates = options.filter((option) => aliases.includes(scanPartyKey(option.name)));
  return candidates.length === 1 ? candidates[0] : null;
}

// Floor Show uses Reference for the builder. Other templates can put job codes there.
export function scanBuilder(data, builders = []) {
  const printed = /^(?:n\/a|unknown(?: builder)?|none|—|-)$/i.test(data.builder_name?.trim()) ? "" : data.builder_name?.trim() || "";
  const floorShow = data.evidence?.some(page => page.template === "floor_show") ||
    floorShowNames.includes(scanPartyKey(data.store_name));
  const reference = floorShow ? data.reference?.trim() || "" : "";
  const name = printed || reference;
  const key = value => scanPartyKey(value).replace(/^street side(?= |$)/, "streetside")
    .replace(/^streetside developments?$/, "streetside");
  if (printed && reference && key(printed) !== key(reference)) {
    return { name: printed + " / " + reference, match: null };
  }
  // A regional alias must never select the Edmonton branch for another city.
  const edmonton = /\b(?:edmonton|edm)\b/i.test(data.address || "");
  const candidates = key(name) ? (builders ?? []).filter(builder => key(builder.name) === key(name) ||
    (edmonton && key(name) === "streetside" && /^streetside developments? (?:edm|edmonton)$/.test(key(builder.name)))) : [];
  return { name, match: candidates.length === 1 ? candidates[0] : null };
}

function rowIdentity(row) {
  const normalize = (text) => compareField(text).toLowerCase().replace(/\s+/g, " ");
  const source = row.sources?.[0];
  return JSON.stringify([
    normalize(row.scanSourceName || row.scanName), normalize(row.description),
    row.category, normalize(row.area), row.unit, row.quantity,
    source?.page ?? null, source?.line ?? null,
  ]);
}

export function reconcileScanRows(previousRows, scannedRows, sameOrder) {
  const rows = [...scannedRows];
  const previousKeys = previousRows.map(rowIdentity);
  const scannedKeys = scannedRows.map(rowIdentity);
  let hasUnmatchedEdits = false;

  for (const [previousIndex, previous] of previousRows.entries()) {
    const nameEdited = previous.name !== previous.scanName;
    const selectionEdited = previous.excluded !== previous.scanExcluded;
    const amountEdited = previous.amountEdit !== undefined;
    const notesEdited = previous.notes !== previous.scanNotes;
    if (!nameEdited && !selectionEdited && !amountEdited && !notesEdited) continue;

    const identity = previousKeys[previousIndex];
    const index = scannedKeys.indexOf(identity);
    if (!sameOrder || index === -1 || scannedKeys.lastIndexOf(identity) !== index ||
        previousKeys.lastIndexOf(identity) !== previousKeys.indexOf(identity)) {
      hasUnmatchedEdits = true;
      continue;
    }
    rows[index] = {
      ...rows[index],
      ...(nameEdited ? { name: previous.name } : {}),
      ...(selectionEdited ? { excluded: previous.excluded } : {}),
      ...(amountEdited ? { amountEdit: previous.amountEdit } : {}),
      ...(notesEdited ? { notes: previous.notes } : {}),
    };
  }
  return { rows, hasUnmatchedEdits };
}
