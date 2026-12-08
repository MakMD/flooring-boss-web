export const workerReportBucket = "worker-daily-photos";
export const workerReportPhotoLimit = 8;
export const workerReportPhotoBytes = 8 * 1024 * 1024;
export const workerReportImageTypes = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

export const workerReportPhotoCommentLimit = 500;

export function workerReportPhotoPath(workerId, workId, day, extension, kind) {
  const id = crypto.randomUUID();
  const version = { damage: "8", tools: "7" }[kind];
  const photoId = version ? id.slice(0, 14) + version + id.slice(15) : id;
  return [workerId, workId, day, photoId + "." + extension].join("/");
}

export function workerReportPhotoKind(path) {
  const version = /\/[0-9a-f]{8}-[0-9a-f]{4}-([78])[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|avif)$/.exec(path)?.[1];
  return { 8: "damage", 7: "tools" }[version] ?? "materials";
}

export async function readWorkerDailyReports(query) {
  const result = await query(workerReportColumns + ", photo_comments");
  if (["42703", "PGRST204"].includes(result.error?.code) && result.error.message?.includes("photo_comments")) {
    return { ...await query(workerReportColumns), supportsComments: false };
  }
  return { ...result, supportsComments: true };
}

export function selectedPhotoComments(paths, comments) {
  return Object.fromEntries(paths.flatMap(path => {
    const comment = comments?.[path]?.trim();
    return comment ? [[path, comment]] : [];
  }));
}

export const workerReportTextFields = [
  { name: "damage", worker: "Пошкодження підлоги", admin: "Floor damage", placeholder: "Що пошкоджено і де" },
  { name: "materials", worker: "Використані матеріали", admin: "Materials used", placeholder: "Назва, кількість та одиниця" },
  { name: "sqft_note", worker: "Примітка до виконаної площі", admin: "Completed area note", placeholder: "Де або що виконано" },
];

export const workerReportToolLimit = 12;
export const workerReportColumns = "id, work_type_id, worker_id, report_day, worker_name, task_name, completed_sqft, damage, materials, tools_returned, photo_paths, revision, work_completed, sqft_note, company_tools, materials_shortage, materials_shortage_note, material_photo_paths";

export function dailyReportPayload(fields, materialPhotoPaths) {
  const completed = String(fields.completed_sqft ?? "").trim().replace(",", ".");
  if (completed && !/^\d+(?:\.\d{1,2})?$/.test(completed)) {
    throw new Error("Вкажіть площу числом із точністю до двох знаків.");
  }
  const completedSqFt = completed === "" ? null : Number(completed);
  if (completedSqFt !== null && completedSqFt > 99999999.99) {
    throw new Error("Вказана площа завелика.");
  }

  const details = Object.fromEntries(workerReportTextFields.map(
    ({ name }) => [name, (fields[name] ?? "").trim()],
  ));
  const shortage = Boolean(fields.materials_shortage);
  const shortageNote = shortage ? (fields.materials_shortage_note ?? "").trim() : "";
  if (shortage && !shortageNote) {
    throw new Error("Вкажіть, яких матеріалів бракує.");
  }
  if ([...Object.values(details), shortageNote].some(value => value.length > 2000)) {
    throw new Error("Скоротіть текст поля до 2000 символів.");
  }
  if (materialPhotoPaths.length > workerReportPhotoLimit) {
    throw new Error("До одного звіту можна додати до 8 фото.");
  }
  const tools = (fields.company_tools ?? []).map(({ name, returned }) => ({
    name: name.trim(), returned: Boolean(returned),
  })).filter(({ name, returned }) => name || returned);
  if (tools.length > workerReportToolLimit || tools.some(({ name }) => !name || name.length > 120)) {
    throw new Error("Вкажіть назву кожного виданого інструмента (до 120 символів).");
  }
  const done = Boolean(fields.work_completed);
  const hasPreviousContent = fields.tools_returned || fields.photo_paths?.length;
  if (completedSqFt === null && !Object.values(details).some(Boolean) && !materialPhotoPaths.length
      && !tools.length && !shortage && !done && !hasPreviousContent) {
    throw new Error("Заповніть хоча б одне поле або додайте фото.");
  }
  return {
    ...details, completed_sqft: completedSqFt, work_completed: done, company_tools: tools,
    materials_shortage: shortage, materials_shortage_note: shortageNote, material_photo_paths: materialPhotoPaths,
  };
}
