import { importedWorkAmount, plannedSquareFeet } from "./workDetails.js";

const categoryLabels = {
  labor: "Робота",
  material: "Матеріал",
  accessory: "Комплектуючі",
  miscellaneous: "Інше",
};

export function scanImportReview(data, translationNeedsReview = false) {
  const sourceRows = [data.work_types, data.work_orders, data.items].find(Array.isArray) ?? [];
  const rows = sourceRows.filter((row) => row && typeof row === "object").map((row) => ({
    ...row,
    name: [row.name, row.product_name, row.description, row.item]
      .find((name) => typeof name === "string" && name.trim())?.trim() || "Unknown Work",
    notes: row.line_notes || row.notes || "",
    excluded: ["material", "accessory"].includes(row.category),
    categoryLabel: Object.hasOwn(categoryLabels, row.category) ? categoryLabels[row.category] : "Без категорії",
    quantityLabel: row.quantity == null ? "" : [row.quantity, row.unit === "UNKNOWN" ? row.unit_raw : row.unit].filter((part) => part != null && part !== "").join(" "),
  }));

  const reviewMessages = Array.isArray(data.issues)
    ? data.issues.filter((issue) => issue?.severity === "review").map((issue) => issue.message)
    : data.warnings;
  const issues = Array.isArray(reviewMessages)
    ? reviewMessages.filter((message) => typeof message === "string" && message.trim())
    : [];
  if (translationNeedsReview) issues.push("Для частини інструкцій потрібно перевірити переклад.");

  // Different work lines can cover the same floor. Never sum their areas.
  const laborAreas = rows.filter((row) => row.category === "labor" && Number(row.sq_ft) > 0);
  let plannedArea = null;
  let plannedAreaSource = null;
  if (laborAreas.length === 1) {
    try {
      const row = laborAreas[0];
      plannedArea = plannedSquareFeet(row.sq_ft);
      plannedAreaSource = { name: row.name, page: row.sources?.[0]?.page, image: row.sources?.[0]?.image };
    } catch {
      issues.push("Площа з ордера потребує ручної перевірки.");
    }
  } else if (laborAreas.length > 1) {
    issues.push("У кількох роботах указано площу. Звірте загальну площу з ордером і введіть її вручну.");
  }
  if (rows.length === 0) issues.push("Звірте ордер перед збереженням проєкту без робіт.");

  return { rows, plannedArea, plannedAreaSource, issues: [...new Set(issues)], needsReview: Boolean(data.needs_review || issues.length) };
}

export function scannedRowAmount(row) {
  if (row.amountEdit === undefined) return importedWorkAmount(row);
  const text = row.amountEdit.trim().replace(",", ".");
  return text ? Number(text) : null;
}

export function applyScanFields(current, fields) {
  const previous = current.scan_review?.appliedFields ?? {};
  const appliedFields = {};
  const next = { ...current };
  let clearedFields = false;
  for (const [field, value] of Object.entries(fields)) {
    if (value != null && value !== "") {
      appliedFields[field] = value;
      next[field] = value;
    } else if (Object.hasOwn(previous, field) && String(current[field]) === String(previous[field])) {
      next[field] = field === "project_type" ? "Address" : "";
      clearedFields = true;
    }
  }
  return { next, appliedFields, clearedFields };
}
