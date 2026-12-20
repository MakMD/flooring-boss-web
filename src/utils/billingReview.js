const previewFields = ["address", "date", "total_amount", "work_order_number", "status"];
const workFields = ["address_id", "person_id", "payment_amount", "date", "work_type_template_id", "custom_name", "notes", "line_notes"];

function unchanged(before, after, fields) {
  return Boolean(before && after) && fields.every(field => before[field] === after[field]);
}

// Omitted rows may have been deliberately removed from the preview.
export function invoicePreviewCurrent(selected, fresh) {
  const current = new Map(fresh.map(row => [row.id, row]));
  return selected.length > 0 && new Set(selected.map(row => row.id)).size === selected.length &&
    selected.every(row => unchanged(row, current.get(row.id), previewFields));
}

export function sameStoredWork(initial, latest) {
  if (!initial || !latest || initial.id !== latest.id) return false;
  // HTML selects return string IDs even when Postgres returns a number.
  const normalize = row => ({
    ...row,
    person_id: String(row.person_id ?? ""),
    work_type_template_id: String(row.work_type_template_id ?? ""),
  });
  return unchanged(normalize(initial), normalize(latest), workFields);
}
