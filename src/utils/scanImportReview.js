import { importedWorkAmount, plannedSquareFeet } from "./workDetails.js";
import { scanRowTranslation } from "./scanTranslation.js";
import { stripWorkPrices, workerTaskInstructions } from "./workerInstructions.js";
import { scanWorkName } from "./scanWorkName.js";
import { checkRowOperation, isFlooringInstallation, localizedScanWorkName, scanMaterialLabel, scanRowCategory, scanWorkScope } from "./scanWorkScope.js";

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
    const notes = [...new Set([
      row.details_uk || row.category === "labor" ? translation : "",
      row.line_notes || row.notes,
      localized && row.area && !/^(?:all areas|whole house|entire house)$/i.test(row.area.trim()) ? "Зона · " + row.area : "",
      ...(scope.notesByWork.get(row) ?? []).map(note => note.text),
      fallback.scopeNotes,
    ].map(part => row.category === "labor" ? workerTaskInstructions(part) : stripWorkPrices(part)).filter(Boolean))].join("\n");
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

  const reviewMessages = Array.isArray(data.issues)
    ? data.issues.filter((issue) => issue?.severity === "review").map((issue) => issue.message)
    : data.warnings;
  const issues = Array.isArray(reviewMessages)
    ? reviewMessages.filter((message) => typeof message === "string" && message.trim())
    : [];
  if (translationNeedsReview) issues.push("Звірте переклад і те, до якої роботи належать інструкції.");
  if (scope.unresolved.length) issues.push("Є нотатки без однозначної роботи. Звірте їх з оригіналом.");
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

  // Different work lines can cover the same floor. Never sum their areas.
  const laborAreas = rows.filter((row) => row.category === "labor" && Number(row.sq_ft) > 0);
  const installationAreas = rows.filter((row, index) => row.category === "labor" && Number(row.sq_ft) > 0 &&
    isFlooringInstallation(sourceRows[index]));
  const areaRows = installationAreas.length && installationAreas.every(row => row.sources?.length) ? installationAreas : laborAreas;
  let plannedArea = null;
  let plannedAreaSource = null;
  if (areaRows.length === 1) {
    try {
      const row = areaRows[0];
      plannedArea = plannedSquareFeet(row.sq_ft);
      plannedAreaSource = { name: row.name, page: row.sources?.[0]?.page, image: row.sources?.[0]?.image };
    } catch {
      issues.push("Площа з ордера потребує ручної перевірки.");
    }
  } else if (areaRows.length > 1) {
    issues.push("У кількох роботах указано площу. Звірте загальну площу з ордером і введіть її вручну.");
  }
  if (rows.length === 0) issues.push("Звірте ордер перед збереженням проєкту без робіт.");

  const confirmedArea = installationAreas.length === 1 && installationAreas[0].sources?.length &&
    (Array.isArray(data.issues) ? data.issues : []).every(issue => !["ROW_CONFLICT", "DUPLICATE_LINE_ID", "UNCONFIRMED_OVERLAP",
      "MISSING_NUMERIC_EVIDENCE", "MISSING_ROW_EVIDENCE", "MISSING_PAGES", "VERIFICATION_DISAGREEMENT"].includes(issue?.code))
    ? plannedArea : null;
  return {
    rows, plannedArea, plannedAreaSource, confirmedArea, materials,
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

const storeAliases = [
  ["touchstone", "touchstone flooring", "touchtone", "touchtone flooring", "touch stone flooring", "touch tone flooring"],
  ["show floor", "floor show", "floor show flooring"],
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
