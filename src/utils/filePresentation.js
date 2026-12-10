const floorPlanPrefix = /^floor-plan-[a-f0-9-]{36}__/i;

function storageFileName(reference) {
  const path = /^https?:\/\//i.test(reference) ? new URL(reference).pathname : String(reference).split(/[?#]/)[0];
  const name = path.split('/').at(-1) || 'Файл';
  try { return decodeURIComponent(name); } catch { return name; }
}
export function workerDocumentSource(document) {
  return document.file_url?.trim() || document.document_url?.trim() || "";
}

export function fileName(reference) {
  return storageFileName(reference).replace(floorPlanPrefix, "");
}

export function isFloorPlanFile(reference) {
  return Boolean(reference && floorPlanPrefix.test(storageFileName(reference)));
}

export function floorPlanObjectName(file) {
  const match = /\.(pdf|jpe?g|png|gif|webp|bmp|avif)$/i.exec(file.name);
  if (!match || !file.size) throw new Error("Виберіть непорожній PDF або зображення.");
  if (file.size > 20 * 1024 * 1024) throw new Error("План має бути не більшим за 20 МБ.");
  const title = file.name.slice(0, match.index).replace(/[^a-z0-9_-]+/gi, "_").replace(/^_+|_+$/g, "").slice(0, 120);
  return `floor-plan-${crypto.randomUUID()}__${title || "plan"}${match[0]}`;
}

export function isImageFile(reference) {
  if (!reference) return false;
  return /\.(jpe?g|png|gif|webp|bmp|avif)$/i.test(fileName(reference));
}

export function fileType(reference) {
  return /[^.]\.([a-z0-9]{1,8})$/i.exec(fileName(reference))?.[1].toUpperCase() ?? "Файл";
}
