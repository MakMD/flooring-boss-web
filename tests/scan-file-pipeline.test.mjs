import test from "node:test";
import assert from "node:assert/strict";
import { buildResult, prepareImages, selectVerificationPage } from "../supabase/functions/scan-work-order/index.ts";
import { prepareScanFiles, scanOriginalExtension } from "../src/utils/scanFiles.js";

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2QAAAAASUVORK5CYII=";

test("a raw PDF fails the image API while a photo has no PDF text hint", async () => {
  await assert.rejects(prepareImages({ imagesBase64: [btoa("%PDF-1.4")] }), { code: "IMAGE_MIME_MISMATCH" });
  const file = new File([Buffer.from(png, "base64")], "photo.png", { type: "image/png" });
  assert.deepEqual(await prepareScanFiles([file]), { pages: [file], pageTextHints: [""], pagePdfGroups: [null] });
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

test("PDF groups align with request pages and remain optional for older clients", async () => {
  await assert.rejects(prepareImages({ imagesBase64: [png], pagePdfGroups: [] }), { code: "INVALID_PAGE_PDF_GROUPS" });
  await assert.rejects(prepareImages({ imagesBase64: [png], pagePdfGroups: [-1] }), { code: "INVALID_PAGE_PDF_GROUPS" });
  await assert.rejects(prepareImages({ imagesBase64: [png], pagePdfGroups: ["0"] }), { code: "INVALID_PAGE_PDF_GROUPS" });
  assert.equal((await prepareImages({ imageBase64: png, pagePdfGroups: [0] }))[0].pdfGroup, 0);
  assert.equal((await prepareImages({ imageBase64: png }))[0].pdfGroup, null);
});

const orderPage = (fields = {}) => ({
  is_work_order: true, multiple_orders: false, template: "floor_show",
  page_number: 1, page_count: 2, full_page_visible: true, all_rows_readable: true,
  order_number: "WO-123", builder_name: "Example Builder", store_name: "Example Flooring",
  address: "123 Test Street", document_type: "Address",
  install_date_raw: "12/05/2026", date_source: "install_field", date_format: "MDY",
  labor_total_raw: "", labor_total_scope: "unknown", rows: [], instructions: [], uncertainties: [],
  ...fields,
});

test("a PDF with a header only on page one retains its order number and continuation rows", () => {
  const secondPage = orderPage({
    page_number: null, page_count: null, order_number: "", address: "", builder_name: "", store_name: "",
    rows: [{
      printed_line_id: "", name: "Floor installation", description: "", category: "labor",
      area: "", quantity_raw: "120", unit_raw: "SF", rate_raw: "", amount_raw: "", raw_text: "Floor installation 120 SF",
    }],
  });
  const result = buildResult([
    { image: 1, pdfGroup: 0, page: orderPage() },
    { image: 2, pdfGroup: 0, page: secondPage },
  ]);

  assert.equal(result.work_order_number, "WO-123");
  assert.equal(result.work_types[0].name, "Floor installation");
  assert.equal(result.work_types[0].sq_ft, 120);
  assert.ok(result.issues.some(issue => issue.code === "ORDER_NUMBER_NOT_PRINTED_ON_PAGE" && issue.severity === "review"));
});

test("an unnumbered photo must match the address and printed pagination", () => {
  const anchor = { image: 1, page: orderPage() };
  const continuation = orderPage({ page_number: 2, order_number: "" });
  assert.equal(buildResult([anchor, { image: 2, page: continuation }]).work_order_number, "WO-123");
  for (const page of [
    { ...continuation, address: "" },
    { ...continuation, page_number: null },
    { ...continuation, page_number: 1 },
    { ...continuation, page_count: 3 },
  ]) {
    assert.throws(() => buildResult([anchor, { image: 2, page }]), { code: "UNCONFIRMED_PAGE_IDENTITY" });
  }
});

test("unlinked PDFs, different order numbers and conflicting addresses still fail", () => {
  const anchor = { image: 1, pdfGroup: 0, page: orderPage() };
  const otherPage = orderPage({ order_number: "", page_number: 2 });
  assert.throws(() => buildResult([anchor, { image: 2, pdfGroup: 1, page: otherPage }]), { code: "UNCONFIRMED_PAGE_IDENTITY" });
  assert.throws(() => buildResult([{ ...anchor, page: { ...anchor.page, order_number: "" } }, { image: 2, pdfGroup: 0, page: otherPage }]), { code: "UNCONFIRMED_PAGE_IDENTITY" });
  assert.throws(() => buildResult([anchor, { image: 2, pdfGroup: 0, page: { ...otherPage, order_number: "WO-456" } }]), { code: "MULTIPLE_ORDERS" });
  assert.throws(() => buildResult([anchor, { image: 2, pdfGroup: 0, page: { ...otherPage, address: "999 Other Street" } }]), { code: "HEADER_CONFLICT" });
});


test("the optional second read targets the actual affected page and prioritizes row and total evidence", () => {
  const first = { image: 1, page: orderPage() };
  const tenth = { image: 10, page: orderPage({ labor_total_scope: "order", labor_total_raw: "180.00" }) };
  const issue = (path, code = "OCR_UNCERTAINTY") => ({ path, code, severity: "review" });

  assert.equal(selectVerificationPage([first, tenth], [issue("images.10")]), tenth);
  assert.equal(selectVerificationPage([first, tenth], [
    issue("images.1", "ORDER_NUMBER_NOT_PRINTED_ON_PAGE"),
    issue("work_types.i10-r4.amount", "MISSING_NUMERIC_EVIDENCE"),
  ]), tenth);
  assert.equal(selectVerificationPage([first, tenth], [issue("total_amount", "LABOR_TOTAL_MISMATCH")]), tenth);
  assert.equal(selectVerificationPage([first, tenth], [issue("builder_name")]), first);
});
