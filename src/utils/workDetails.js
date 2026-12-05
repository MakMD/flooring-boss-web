export const maxCustomWorkNameLength = 160;

export function workDisplayName(work, fallback = "") {
  const relation = work?.work_type_templates;
  const template = Array.isArray(relation) ? relation[0] : relation;
  return work?.custom_name?.trim() || template?.name?.trim() || fallback;
}

const legacyWorkClients = new WeakSet();

export async function readWithCustomWorkName(client, query) {
  if (!legacyWorkClients.has(client)) {
    const result = await query("custom_name, ");
    if (!["42703", "PGRST204"].includes(result.error?.code) ||
        !/\bcustom_name\b/i.test(result.error?.message ?? "")) return result;
    legacyWorkClients.add(client);
  }
  return query("");
}

export function plannedSquareFeet(value) {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!text) return null;
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(text)) {
    throw new Error("Enter a non-negative planned area with up to two decimal places.");
  }
  return Number(text);
}

export function formatSquareFeet(value) {
  if (value == null || String(value).trim() === "") return "—";
  return new Intl.NumberFormat("en-CA", { maximumFractionDigits: 2 }).format(value) + " ft²";
}

export function importedWorkAmount(work) {
  const fallback = String(work.price ?? "").trim() ? work.price : work.total;
  const value = work.amount !== undefined ? work.amount : fallback;
  if (value == null || String(value).trim() === "") return null;
  const cleaned = String(value).trim()
    .replace(/^(?:CAD|USD|CA\$|US\$)|(?:CAD|USD)$/gi, "")
    .replace(/[$,\s]/g, "");
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const amount = Number(cleaned);
  return Number.isFinite(amount) ? amount : null;
}
