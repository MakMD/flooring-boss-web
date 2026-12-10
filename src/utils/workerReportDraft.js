const draftFields = ["completed_sqft", "materials_shortage", "materials_shortage_note"];

export function workerReportDraftKey(workerId, workId, day) {
  return ["flooring-boss", "daily-report", workerId, workId, day].join(":");
}

export function captureWorkerReportDraft(base, form, files, uploaded, missingPhotos = 0) {
  const paths = new Set([...form.material_photo_paths, ...files.filter(({ path }) => uploaded.has(path)).map(({ path }) => path)]);
  const basePaths = new Set(base.material_photo_paths);
  const fields = Object.fromEntries(draftFields.filter(name =>
    String(base[name] ?? "") !== String(form[name] ?? "")).map(name => [name, form[name]]));
  const comments = Object.fromEntries([...paths].filter(path =>
    (form.photo_comments[path] ?? "") !== (base.photo_comments[path] ?? ""))
    .map(path => [path, form.photo_comments[path] ?? ""]));

  return {
    revision: base.revision,
    fields,
    comments,
    addedPaths: [...paths].filter(path => !basePaths.has(path)),
    removedPaths: [...basePaths].filter(path => !paths.has(path)),
    pendingPhotos: missingPhotos + files.filter(({ path }) => !uploaded.has(path)).length,
  };
}

export function restoreWorkerReportDraft(latest, draft) {
  const removed = new Set(draft.removedPaths);
  const material_photo_paths = [...new Set([...latest.material_photo_paths, ...draft.addedPaths])]
    .filter(path => !removed.has(path));
  const photo_comments = Object.fromEntries(material_photo_paths.flatMap(path => {
    const value = draft.comments[path] ?? latest.photo_comments[path];
    return typeof value === "string" && value ? [[path, value]] : [];
  }));
  const fields = Object.fromEntries(draftFields.filter(name => Object.hasOwn(draft.fields, name))
    .map(name => [name, draft.fields[name]]));

  return { ...latest, ...fields, material_photo_paths, photo_comments };
}

export function readWorkerReportDraft(key) {
  try {
    const draft = JSON.parse(globalThis.localStorage.getItem(key));
    if (draft && Number.isInteger(draft.revision) && Number.isInteger(draft.pendingPhotos) &&
        draft.fields && draft.comments && Array.isArray(draft.addedPaths) && Array.isArray(draft.removedPaths)) return draft;
  } catch { /* Browsers may restrict storage. */ }
  return null;
}

export function saveWorkerReportDraft(key, draft, owner) {
  try {
    globalThis.localStorage.setItem(key, JSON.stringify({ ...draft, owner }));
    return true;
  } catch { return false; }
}

export function discardWorkerReportDraft(key, owner) {
  try {
    if (readWorkerReportDraft(key)?.owner === owner) globalThis.localStorage.removeItem(key);
  } catch { /* Leave the saved report available if storage is blocked. */ }
}
