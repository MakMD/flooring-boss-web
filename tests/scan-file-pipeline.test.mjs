import test from "node:test";
import assert from "node:assert/strict";
import { prepareImages } from "../supabase/functions/scan-work-order/index.ts";
import { prepareScanFiles, scanOriginalExtension } from "../src/utils/scanFiles.js";

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2QAAAAASUVORK5CYII=";

test("a raw PDF fails the image API while a photo has no PDF text hint", async () => {
  await assert.rejects(prepareImages({ imagesBase64: [btoa("%PDF-1.4")] }), { code: "IMAGE_MIME_MISMATCH" });
  const file = new File([Buffer.from(png, "base64")], "photo.png", { type: "image/png" });
  assert.deepEqual(await prepareScanFiles([file]), { pages: [file], pageTextHints: [""] });
});

test("unsupported and mislabeled photos fail before upload or OCR", async () => {
  const claimedJpeg = new File([Buffer.from(png, "base64")], "wrong.jpg", { type: "image/jpeg" });
  const heic = new File(["HEIC"], "phone.heic", { type: "image/heic" });
  await assert.rejects(prepareScanFiles([claimedJpeg]), /wrong\.jpg/);
  await assert.rejects(prepareScanFiles([heic]), /phone\.heic/);
  assert.equal(scanOriginalExtension(new File([], "order.PDF")), "pdf");
  const noMime = new File([Buffer.from(png, "base64")], "phone.PNG");
  assert.deepEqual((await prepareScanFiles([noMime])).pages, [noMime]);
  await assert.rejects(prepareScanFiles([new File(["invalid"], "phone.PNG")]), /phone\.PNG/);
});

test("hints must align with request order and remain bounded", async () => {
  await assert.rejects(prepareImages({ imagesBase64: [png], pageTextHints: [] }), { code: "INVALID_PAGE_HINTS" });
  await assert.rejects(prepareImages({ imagesBase64: [png], pageTextHints: ["x".repeat(3201)] }), { code: "INVALID_PAGE_HINTS" });

  const pages = await prepareImages({ imagesBase64: [png, png], pageTextHints: ["First page", "Duplicate"] });
  assert.equal(pages.length, 1);
  assert.equal(pages[0].textHint, "First page");
  assert.equal((await prepareImages({ imageBase64: png }))[0].textHint, "");
});
