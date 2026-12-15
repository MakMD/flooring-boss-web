import test from "node:test";
import assert from "node:assert/strict";
import { handler } from "../supabase/functions/admin-feedback/index.ts";

const config = {
  SUPABASE_URL: "https://example.invalid", SUPABASE_PUBLISHABLE_KEY: "test",
  FEEDBACK_SMS_TO: "+12025550101", TWILIO_PHONE_NUMBER: "+12025550102",
  TWILIO_ACCOUNT_SID: "test", TWILIO_AUTH_TOKEN: "fake",
};
const payload = { id: crypto.randomUUID(), message: "Private description", phone: "+12025550103" };
function run(body = payload, settings = config) {
  return handler(new Request("https://example.invalid", {
    method: "POST", headers: { Authorization: "Bearer mock" }, body: JSON.stringify(body),
  }), key => settings[key]);
}

test("feedback rejects blank messages and unsupported photos before contacting either provider", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw Error(); });
  for (const change of [{ message: "   " }, { message: "a".repeat(2001) }, { photo: "invalid" }, { id: "" }]) {
    assert.equal((await run({ ...payload, ...change })).status, 400);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("only a new authorized submission sends an SMS to the configured recipient", async t => {
  let decision = 403;
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    if (url.startsWith(config.SUPABASE_URL)) {
      return typeof decision === "number" ? new Response(null, { status: decision }) : Response.json(decision);
    }
    return new Response(null, { status: 201 });
  });
  assert.equal((await run()).status, 403);
  decision = 429;
  assert.equal((await run()).status, 429);
  decision = false;
  assert.deepEqual(await (await run()).json(), { saved: true, sms: false });
  assert.equal(calls.length, 3);
  decision = true;
  assert.deepEqual(await (await run()).json(), { saved: true, sms: true });
  assert.equal(calls.length, 5);
  assert.equal(calls[3].options.headers.Authorization, "Bearer mock");
  const sms = calls[4].options.body;
  assert.equal(sms.get("To"), config.FEEDBACK_SMS_TO);
  assert.ok(!sms.get("Body").includes(payload.message));
  assert.ok(sms.get("Body").includes("/admin/feedback"));
});

test("a provider outage does not mark saved feedback as failed", async t => {
  t.mock.method(globalThis, "fetch", async url => {
    if (url.startsWith(config.SUPABASE_URL)) return Response.json(true);
    throw Error("offline");
  });
  assert.deepEqual(await (await run()).json(), { saved: true, sms: false });
});
