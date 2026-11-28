const MIB = 1024 ** 2;
// Keep these in sync with the image limits in scan-work-order.
const MAX_PAGES = 10;
const MAX_PAGE_BYTES = 8 * MIB;
const MAX_TOTAL_BYTES = 24 * MIB;
const MAX_PDF_BYTES = 24 * MIB;
const PAGE_LONG_EDGE = 2500;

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
  if (file.size > MAX_PDF_BYTES) {
    throw new Error("PDF перевищує 24 МіБ.");
  }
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
      let blob;
      try {
        page = await pdf.getPage(pageNumber);
        const original = page.getViewport({ scale: 1 });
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
      addPage(new File([blob], stem + "-page-" + pageNumber + ".jpg", { type: "image/jpeg" }));
    }
  } finally {
    canvas.width = canvas.height = 0;
    await task.destroy();
  }
}

export async function prepareScanFiles(files) {
  const pages = [];
  let totalBytes = 0;
  const addPage = page => {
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
  };

  for (const file of files) {
    if (isPdf(file)) await renderPdf(file, MAX_PAGES - pages.length, addPage);
    else addPage(file);
  }
  return pages;
}

export function scanPageBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(new Error("Не вдалося прочитати " + file.name));
    reader.readAsDataURL(file);
  });
}
