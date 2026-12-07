import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const service = readFileSync(new URL("../src/services/workTypeService.jsx", import.meta.url), "utf8")
  .replace(/^import .*;$/gm, "")
  .replaceAll("export const", "const");

function setup(responses) {
  const notices = [];
  const supabase = {
    from(table) {
      const filters = {};
      let operation = "read";
      let payload;
      const query = {
        select() { return query; },
        insert(values) { operation = "insert"; payload = values; return query; },
        update(values) { operation = "update"; payload = values; return query; },
        delete() { operation = "delete"; return query; },
        eq(key, value) { filters[key] = value; return query; },
        in(key, values) { filters[key] = values; return query; },
        is(key, value) { filters[key] = value; return query; },
        single() { return query; },
        maybeSingle() { return query; },
        then(resolve, reject) {
          return Promise.resolve().then(() => {
            const [expectedTable, expectedOperation, reply, inspect] = responses.shift() ?? [];
            assert.equal(table, expectedTable);
            assert.equal(operation, expectedOperation);
            inspect?.({ filters, payload });
            return reply;
          }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const toast = { success: message => notices.push(message), error: message => notices.push(message) };
  const methods = vm.runInNewContext(service +
    "\n({ addWorkTypeAndInvoice, updateWorkTypeAndInvoice, deleteWorkTypeAndInvoice })",
    { supabase, toast });
  return { ...methods, notices, done: () => assert.equal(responses.length, 0) };
}

const work = { id: 1, address_id: 4, person_id: 3, date: "2026-11-30", payment_amount: 0 };
const address = ["addresses", "read", { data: { date: "2026-11-20", address: "Synthetic", store_id: 2 } }];
const invoiceTable = ["invoice_tables", "read", { data: { id: 20 } }];
const missingInvoice = ["invoices", "read", { data: null }];

test("confirmed new work stays visible after invoice failure and saving it retries only the invoice", async () => {
  const api = setup([
    ["work_types", "insert", { data: work }],
    missingInvoice, address, invoiceTable,
    ["invoices", "insert", { error: { code: "TEST" } }],
    ["work_types", "update", { data: { id: 1 } }],
    missingInvoice, address, invoiceTable,
    ["invoices", "insert", { data: { id: 100 } }, ({ payload }) => {
      assert.equal(payload.work_type_id, 1);
      assert.equal(payload.date, "2026-11-30");
      assert.equal(payload.total_income, 0);
    }],
  ]);
  let confirmed;
  assert.equal(await api.addWorkTypeAndInvoice(work, row => { confirmed = row; }), work);
  assert.equal(confirmed.id, 1);
  assert.match(api.notices.at(-1), /Work added. Invoice sync failed/);
  assert.equal(await api.updateWorkTypeAndInvoice(work), true);
  api.done();
});

test("a rejected work deletion leaves its invoices untouched", async () => {
  const api = setup([
    ["invoices", "read", { data: [{ id: 9 }] }],
    ["work_types", "delete", { error: { code: "23503" } }],
  ]);
  assert.equal(await api.deleteWorkTypeAndInvoice(1), false);
  api.done();
});

test("confirmed work deletion cleans up only captured invoices that are still detached", async () => {
  const api = setup([
    ["invoices", "read", { data: [{ id: 9 }] }],
    ["work_types", "delete", { data: { id: 1 } }],
    ["invoices", "delete", { data: [] }, ({ filters }) => {
      assert.deepEqual(Array.from(filters.id), [9]);
      assert.equal(filters.work_type_id, null);
    }],
  ]);
  assert.equal(await api.deleteWorkTypeAndInvoice(1), true);
  assert.match(api.notices.at(-1), /cleanup was incomplete/);
  api.done();
});

test("retry after a lost invoice insert response updates the committed invoice", async () => {
  const api = setup([
    ["work_types", "insert", { data: work }],
    missingInvoice, address, invoiceTable,
    ["invoices", "insert", { error: { message: "Connection closed after commit" } }],
    ["work_types", "update", { data: { id: 1 } }],
    ["invoices", "read", { data: { id: 100 } }],
    address, invoiceTable,
    ["invoices", "update", { data: { id: 100 } }, ({ filters }) => {
      assert.equal(filters.id, 100);
      assert.equal(filters.work_type_id, 1);
    }],
  ]);
  const saved = await api.addWorkTypeAndInvoice(work);
  assert.equal(await api.updateWorkTypeAndInvoice(saved), true);
  api.done();
});

test("legacy Save never mutates the work or invoice after conversion to a crew", async () => {
  const api = setup([["work_types", "update", { error: { code: "23514", message: "legacy payment and assignment are locked" } }]]);
  assert.equal(await api.updateWorkTypeAndInvoice(work, () => assert.fail("Unexpected write")), false);
  assert.match(api.notices.at(-1), /legacy payment and assignment are locked/);
  api.done();
});

test("enabling crews still permits a legacy save when the job has no crew", async () => {
  const api = setup([
    ["work_types", "update", { data: { id: 1 } }],
    ["invoices", "read", { data: null }],
  ]);
  assert.equal(await api.updateWorkTypeAndInvoice({ ...work, person_id: null }), true);
  api.done();
});

test("saving an unpriced linked service preserves the assignment without adding an invoice", async () => {
  const api = setup([
    ["work_types", "update", { data: { id: 1 } }, ({ payload }) => {
      assert.equal(payload.person_id, 3);
      assert.equal(payload.payment_amount, null);
    }],
    missingInvoice,
  ]);
  assert.equal(await api.updateWorkTypeAndInvoice({ ...work, payment_amount: null },
    undefined, { skipUnpricedInvoice: true }), true);
  api.done();
});

test("quick assignment updates only the worker and syncs the invoice from the confirmed work", async () => {
  const saved = { ...work, date: "2026-11-25", payment_amount: 250 };
  const api = setup([
    ["work_types", "update", { data: saved }, ({ filters, payload }) => {
      assert.equal(filters.id, 1);
      assert.equal(filters.person_id, null);
      assert.equal(Object.keys(payload).join(","), "person_id");
      assert.equal(payload.person_id, 3);
    }],
    missingInvoice, address, invoiceTable,
    ["invoices", "insert", { data: { id: 34 } }, ({ payload }) => {
      assert.equal(payload.date, "2026-11-25");
      assert.equal(payload.total_income, 250);
    }],
  ]);
  assert.equal(await api.updateWorkTypeAndInvoice(work, undefined, { assignUnassigned: true }), true);
  api.done();
});

test("quick assignment leaves a work already claimed by another user and its invoice alone", async () => {
  const api = setup([["work_types", "update", { data: null }, ({ filters }) => {
    assert.equal(filters.person_id, null);
  }]]);
  assert.equal(await api.updateWorkTypeAndInvoice(work, () => assert.fail("Unexpected save"), { assignUnassigned: true }), false);
  api.done();
});
