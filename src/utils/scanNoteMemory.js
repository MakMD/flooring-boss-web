import { stripWorkPrices, workTranslation } from "./workerInstructions.js";

// The installation is one Supabase project per business. Scope any explicit
// organization further, and never fall back to legacy, unscoped entries.
export function noteOwner(user, client) {
  if (!user?.id || !client?.supabaseUrl) return null;
  const { tenant_id, company_id, organization_id } = user.app_metadata ?? {};
  return JSON.stringify([client.supabaseUrl, tenant_id, company_id, organization_id, user.id]);
}

// Personal suggestions only. Never replay an amount, date, assignment or contact.
function eligible(text) {
  return typeof text === "string" && text.length >= 3 && text.length <= 350 &&
    /[а-яіїєґ]/iu.test(text) && stripWorkPrices(text) === text &&
    !/[@$€£₴<>]|\d{5}|https?:|телефон|код доступу|домофон|lockbox|access code|garage code|пароль|код дверей|код замка|(?:^|\s)\d{4}(?:\s|$)|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|(?:\d[ .()+-]*){7}/iu.test(text);
}

// Only a single unambiguous square-foot value may vary across otherwise identical notes.
const area = /(?<![\d.,])\b(\d+(?:[.,]\d+)?)\s*(?:ft²|sqft\b|sf\b)/gi;
function measure(text) {
  const matches = [...text.matchAll(area)];
  return matches.length === 1 && !/\d/.test(text.replace(area, "")) ? matches[0][1] : null;
}
function template(text) {
  return measure(text) ? text.replace(area, match => match.replace(/[\d.,]+/, "{area}")) : text;
}

function exceptions(text) {
  return text.match(/(?<!\p{L})(?:not|never|except|no|without|не|ні|крім|окрім|без|заборонено)(?!\p{L})/giu)?.length ?? 0;
}

function signature(text) {
  return JSON.stringify(text.match(/\d+(?:[.,]\d+)?|(?<![\p{L}])(?:ft²|sf|sqft|lf|ft|ea|mm|lvp|lvt)(?![\p{L}])/giu)?.map(t =>
    t.toLowerCase().replace(/^(?:sf|sqft)$/, "ft²")) ?? []);
}

export function canRemember(row) {
  return Boolean(row.scanName?.trim()) && row.category === "labor" && !row.excluded && row.notes !== row.scanNotes &&
    Boolean(row.scanNotes?.trim()) && eligible(row.notes) &&
    !/(?:код|пароль|pin|keypad|lockbox|домофон)\s*[:#-]?\s*\d+/iu.test(row.notes) &&
    exceptions(row.notes) === exceptions(row.scanNotes) && !row.notes.includes("{area}") && measure(row.notes) === measure(row.scanNotes) && signature(row.notes) === signature(row.scanNotes);
}

async function keyFor(row) {
  const normalized = value => value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  const text = JSON.stringify([normalized(row.scanName), normalized(template(workTranslation(row.scanNotes)))]);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2,"0")).join("");
}

const storageKey = user => "flooring:scan-notes:v1:" + user;
function read(user) {
  const items = JSON.parse(localStorage.getItem(storageKey(user)) || "[]");
  if (!Array.isArray(items)) return [];
  const active = items.filter(item => item?.expires > Date.now());
  if (active.length !== items.length) localStorage.setItem(storageKey(user), JSON.stringify(active));
  return active;
}

export async function rememberNotes(user, rows) {
  try {
    const edits = rows.filter(row => row.teachNotes && canRemember(row));
    if (!user || !edits.length) return 0;
    const entries = await Promise.all(edits.map(async row => ({
      key: await keyFor(row), text: template(row.notes), expires: Date.now() + 90 * 86400000,
    })));
    const items = new Map(read(user).map(entry => [entry.key,entry]));
    const distinct = new Map();
    for (const { key, text } of entries) {
      distinct.set(key, distinct.has(key) && distinct.get(key) !== text ? null : text);
    }
    for (const entry of entries) {
      items.delete(entry.key);
      if (distinct.get(entry.key)) items.set(entry.key,entry);
    }
    localStorage.setItem(storageKey(user), JSON.stringify([...items.values()].slice(-100)));
    return entries.filter(e => items.has(e.key)).length;
  } catch { return -1; }
}

export async function suggestNotes(user, rows) {
  try {
    if (!user) return rows;
    const items = read(user);
    if (!items.length) return rows;
    const lookup = new Map(items.map(item => [item.key, item.text]));
    return await Promise.all(rows.map(async row => {
      if (row.excluded || row.category !== "labor" || !row.scanNotes || !row.scanName) return row;
      const key = await keyFor(row);
      const notes = lookup.get(key)?.replace("{area}", measure(row.scanNotes) ?? "{area}");
      return canRemember({...row, notes}) ? {...row, suggestedNotes: notes} : row;
    }));
  } catch { return rows; }
}

export function forgetNotes(user) {
  localStorage.removeItem(storageKey(user));
}
