const MIB = 1024 ** 2;
// Keep these in sync with the image limits in scan-work-order.
const MAX_PAGES = 10;
const MAX_PAGE_BYTES = 8 * MIB;
const MAX_TOTAL_BYTES = 24 * MIB;
const MAX_PDF_BYTES = 24 * MIB;
const PAGE_LONG_EDGE = 2500;
const MAX_TEXT_HINT = 3200;

export const scanFileAccept = "image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf";
const photoExtensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export function scanOriginalExtension(file) {
  if (isPdf(file)) return "pdf";
  if (Object.hasOwn(photoExtensions, file.type)) return photoExtensions[file.type];
  if (file.type && file.type !== "application/octet-stream") return "";
  const extension = /\.(jpe?g|png|webp)$/i.exec(file.name)?.[1]?.toLowerCase();
  return extension === "jpeg" ? "jpg" : extension ?? "";
}

function formatPageText(items, viewport) {
  const positioned = [];
  for (const item of items) {
    const text = typeof item.str === "string" ? item.str.replace(/[\p{Cc}\p{Cf}]+/gu, " ").trim() : "";
    if (!text || !item.transform) continue;
    const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    if (x < 0 || y < 0 || x > viewport.width || y > viewport.height) continue;
    positioned.push({ x, y, text });
  }
  positioned.sort((left, right) => left.y - right.y || left.x - right.x);
  const lines = [];
  for (const item of positioned) {
    if (!lines.length || item.y - lines.at(-1)[0].y > 2) lines.push([]);
    lines.at(-1).push(item);
  }
  return lines.map(line => line.sort((left, right) => left.x - right.x).map(item => item.text).join("  "))
    .join("\n").slice(0, MAX_TEXT_HINT);
}

async function pdfTextHint(page, viewport) {
  try {
    return formatPageText((await page.getTextContent()).items, viewport);
  } catch {
    return "";
  }
}

const isPdf = file => file.type === "application/pdf" || /\.pdf$/i.test(file.name);
let pdfEngine;

function loadRenderingEngine() {
  pdfEngine ??= Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]).then(([pdf, worker]) => {
    pdf.GlobalWorkerOptions.workerSrc = worker.default;
    return pdf;
  }).catch(error => {
    pdfEngine = undefined;
    throw error;
  });
  return pdfEngine;
}

async function renderPdf(file, remainingPages, addPage) {
  const { getDocument } = await loadRenderingEngine();
  const task = getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
  const canvas = document.createElement("canvas");

  try {
    let pdf;
    try {
      pdf = await task.promise;
    } catch (error) {
      if (error.name === "PasswordException") {
        throw new Error("PDF захищений паролем. Виберіть незахищену копію.");
      }
      throw new Error("Не вдалося відкрити PDF. Перевірте, чи файл не пошкоджено.");
    }

    if (pdf.numPages > remainingPages) {
      throw new Error("За раз можна сканувати до 10 сторінок PDF і фото разом.");
    }

    const stem = file.name.replace(/\.pdf$/i, "");
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      let page;
      let blob, textHint;
      try {
        page = await pdf.getPage(pageNumber);
        const original = page.getViewport({ scale: 1 });
        textHint = await pdfTextHint(page, original);
        const scale = PAGE_LONG_EDGE / Math.max(original.width, original.height);
        const viewport = page.getViewport({ scale });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvas, viewport, background: "white" }).promise;
        blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.92));
        if (!blob || blob.type !== "image/jpeg") throw new Error();
      } catch {
        throw new Error("Не вдалося підготувати сторінку " + pageNumber + " PDF для сканування.");
      } finally {
        page?.cleanup();
      }
      addPage(new File([blob], stem + "-page-" + pageNumber + ".jpg", { type: "image/jpeg" }), textHint);
    }
  } finally {
    canvas.width = canvas.height = 0;
    await task.destroy();
  }
}

export async function prepareScanFiles(files) {
  // Reject an impossible batch before rasterizing even the first PDF.
  if (files.length > MAX_PAGES) throw new Error("За раз можна сканувати до 10 сторінок PDF і фото разом.");
  let photoBytes = 0;
  for (const file of files) {
    if (/^image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) {
      throw new Error("Фото «" + file.name + "» у форматі HEIC/HEIF. Експортуйте копію в JPEG або PDF. Оригінал залиште без змін.");
    }
    const pdf = isPdf(file);
    if (pdf && (!file.size || file.size > MAX_PDF_BYTES)) {
      throw new Error("PDF порожній або перевищує 24 МіБ: " + file.name);
    }
    if (!pdf && (!file.size || file.size > MAX_PAGE_BYTES)) {
      throw new Error("Сторінка порожня або перевищує 8 МіБ: " + file.name);
    }
    if (!pdf) photoBytes += file.size;
  }
  if (photoBytes > MAX_TOTAL_BYTES) throw new Error("Підготовлені сторінки разом перевищують 24 МіБ.");
  const pages = [];
  const pageTextHints = [];
  const pagePdfGroups = [];
  let totalBytes = 0;
  const addPage = (page, textHint = "", pdfGroup = null) => {
    if (pages.length >= MAX_PAGES) {
      throw new Error("За раз можна сканувати до 10 сторінок PDF і фото разом.");
    }
    if (page.size === 0 || page.size > MAX_PAGE_BYTES) {
      throw new Error("Сторінка порожня або перевищує 8 МіБ: " + page.name);
    }
    totalBytes += page.size;
    if (totalBytes > MAX_TOTAL_BYTES) {
      throw new Error("Підготовлені сторінки разом перевищують 24 МіБ.");
    }
    pages.push(page);
    pageTextHints.push(textHint);
    pagePdfGroups.push(pdfGroup);
  };

  for (const [index, file] of files.entries()) {
    if (isPdf(file)) {
      await renderPdf(file, MAX_PAGES - pages.length, (page, hint) => addPage(page, hint, index));
    } else {
      await validateScanPhoto(file);
      addPage(file);
    }
  }
  return { pages, pageTextHints, pagePdfGroups };
}

export function scanPageBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onabort = () => reject(new Error("Читання файла скасовано."));
    reader.onerror = () => reject(new Error("Не вдалося прочитати " + file.name));
    reader.readAsDataURL(file);
  });
}

async function validateScanPhoto(file) {
  const extension = scanOriginalExtension(file);
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const starts = (bytes, offset = 0) => bytes.every((byte, index) => header[offset + index] === byte);
  const actual = starts([255, 216, 255]) ? "jpg"
    : starts([137, 80, 78, 71, 13, 10, 26, 10]) ? "png"
      : starts([82, 73, 70, 70]) && starts([87, 69, 66, 80], 8) ? "webp" : "";
  if (!extension || actual !== extension) {
    throw new Error("Непідтримуваний формат «" + file.name + "». Виберіть JPEG, PNG, WebP або PDF.");
  }
}
