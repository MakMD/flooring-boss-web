import { hasCrew } from "./workAssignments.js";

// Coverage of project rows, not a promise of availability on a specific day.
export function projectCoverage(works = []) {
  const pending = works.filter(work => !["Ready", "Completed"].includes(work.status));
  const total = pending.length;
  if (works.length && !total) return { label: "Роботи завершено", complete: true };
  const assigned = pending.filter(work => work.person_id != null || hasCrew(work)).length;
  if (!assigned) return { label: "Непризначено", complete: false };
  return assigned === total
    ? { label: "Призначено", complete: true }
    : { label: "Частково " + assigned + "/" + total, complete: false };
}

export function mergeProjects(previous, incoming) {
  const byId = new Map(previous.map(item => [item.id, item]));
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()];
}

// One lookahead row replaces exact count. Extra today rows never shift the
// main query offset. A new query per range avoids mutating an in-flight request.
export async function loadProjectWindow(read, { page, size, reset, today, date, current, pinnedIds = new Set() }) {
  const rows = [];
  const visited = new Set();
  function checkPage(data) {
    if (!data.length) return;
    if (visited.has(data[0].id)) throw new Error("Repeated project page");
    visited.add(data[0].id);
  }
  let more = false;
  for (let offset = reset ? 0 : (page - 1) * size; offset < page * size; offset += size) {
    const result = await read(date, offset, offset + size);
    if (!current()) return null;
    if (result.error) throw result.error;
    const batch = result.data.slice(0, size);
    checkPage(batch);
    more = result.data.length > size;
    // Large Today groups are already visible. Don't require extra clicks to cross them.
    if (!reset && !date && more && batch.every(row => pinnedIds.has(row.id))) {
      page += 1;
      continue;
    }
    rows.push(...batch);
    if (!more) break;
  }

  if (reset && !date && more && rows.at(-1)?.date >= today) {
    const pinned = [];
    visited.clear();
    for (let offset = 0; ; offset += size) {
      const result = await read(today, offset, offset + size);
      if (!current()) return null;
      if (result.error) throw result.error;
      checkPage(result.data);
      pinned.push(...result.data.slice(0, size));
      if (result.data.length <= size) break;
    }
    const combined = mergeProjects(rows, pinned);
    if (rows.at(-1).date === today && combined.length > rows.length) {
      // All future rows and today's rows are visible. Probe just beyond them
      // to avoid an empty "Load more" when the last day spans multiple pages.
      const next = await read(null, combined.length, combined.length);
      if (!current()) return null;
      if (next.error) throw next.error;
      more = next.data.length > 0;
      page = Math.floor(combined.length / size);
    }
    return { rows: combined, more, page };
  }
  return { rows, more, page };
}
