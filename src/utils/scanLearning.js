import { stripWorkPrices } from "./workerInstructions.js";

const clean = value => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
const templates = { installation_costs: "Installation Costs", floor_show: "Floor Show", touchtone: "TouchTone" };

function safeTitle(value) {
  return value.length >= 3 && value.length <= 160 && /\p{L}/u.test(value) &&
    !/[$€₴£@<>]|\d{3}|\d[.,]\d|https?:\/\/|(?:\d[ .()–+-]*){7}/i.test(value) &&
    stripWorkPrices(value) === value;
}

// Match the original labor scope, never the project address, quantity or rate.
async function exampleFor(row, evidence, namespace) {
  if (row.category !== "labor" || !row.unit || row.unit === "UNKNOWN") return null;
  const template = evidence?.find(page => page.image === row.sources?.[0]?.image)?.template;
  if (!Object.hasOwn(templates, template)) return null;
  const title = clean(row.scanSourceName);
  if (!safeTitle(title) || /^(?:labou?r|install|work|miscellaneous|other)$/i.test(title)) return null;
  const area = clean(row.area);
  const source = [templates[template], title, area, row.unit].filter(Boolean).join(" · ");
  if (!safeTitle(source)) return null;
  const parts = [template, title, clean(row.description), area, row.unit];
  if (namespace) parts.unshift(namespace);
  const input = JSON.stringify(parts.map(s => s.normalize("NFKC").toLowerCase()));
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return {
    fingerprint: Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join(""),
    source_title: source,
  };
}

export async function applyNameRules(client, rows, evidence, user) {
  try {
    const { tenant_id, company_id, organization_id } = user?.app_metadata ?? {};
    const org = [tenant_id, company_id, organization_id];
    // Existing single-business deployments have a dedicated project.
    const namespace = org.some(id => id != null) ? JSON.stringify(org) : "";
    const examples = await Promise.all(rows.map(row => exampleFor(row, evidence, namespace)));
    const keys = [...new Set(examples.filter(Boolean).map(item => item.fingerprint))];
    if (!keys.length) return rows;
    const { data, error } = await client.rpc("match_scan_names", { keys_in: keys })
      .abortSignal(AbortSignal.timeout(3000));
    if (error || !Array.isArray(data)) return rows;
    const rules = new Map(data.map(rule => [rule.fingerprint, rule.replacement]));
    return rows.map((row, i) => {
      const example = examples[i];
      if (!example) return row;
      const name = clean(rules.get(example.fingerprint));
      if (!safeTitle(name) || name === row.name) return { ...row, example };
      return { ...row, example, originalName: row.name, name, scanName: name };
    });
  } catch {
    return rows;
  }
}

export function nameSuggestion(row) {
  const replacement = clean(row.name);
  if (!row.example || row.excluded || row.category !== "labor" ||
      !safeTitle(replacement) || replacement === clean(row.scanName)) return null;
  return { ...row.example, replacement };
}

export async function suggestNames(client, importId, rows) {
  try {
    const examples = rows.filter(row => row.teachName).map(nameSuggestion).filter(Boolean);
    if (!examples.length) return "none";
    const { error } = await client.rpc("suggest_scan_names", { import_id: importId, examples })
      .abortSignal(AbortSignal.timeout(5000));
    return error ? "error" : "sent";
  } catch {
    return "error";
  }
}
