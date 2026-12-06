import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { transformWithEsbuild } from "vite";
import { handler as scanWorkOrder } from "../supabase/functions/scan-work-order/index.ts";
import { handler as sendSms } from "../supabase/functions/send-whatsapp-notification/index.ts";

const projectUrl = "https://flooring-boss.test.invalid";
const publicKey = "sb_publishable_test";
const secretKey = "sb_secret_sms_test";
const adminId = "f0000000-0000-4000-8000-000000000001";
const workerId = "f0000000-0000-4000-8000-000000000002";
const recipient = { id: 91, phone: "+12025550104", name: "Test Worker" };
const settings = {
  SUPABASE_URL: projectUrl,
  SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: publicKey }),
  SUPABASE_ANON_KEY: "legacy-anon-test",
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_default_test", sms: secretKey }),
  SUPABASE_SERVICE_ROLE_KEY: "legacy-service-test",
  SMS_SUPABASE_SECRET_KEY_NAME: "sms",
  TWILIO_ACCOUNT_SID: "test-sid",
  TWILIO_AUTH_TOKEN: "test-token",
  TWILIO_PHONE_NUMBER: "+12025550105",
  OPENAI_API_KEY: "test-openai",
  OCR_VERIFY_UNCERTAIN: "false",
};

function post(body, token = "valid-session") {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request("https://function.test.invalid/", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

const smsBody = { personId: recipient.id, address: "100 Test Ave", date: "2090-01-01" };

function mockSms(t, role, { inactive = false, expectedPublic = publicKey,
  expectedServer = secretKey, legacyServer = false } = {}) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    const headers = new Headers(options.headers);
    calls.push(url.pathname);

    if (url.origin === projectUrl && url.pathname === "/auth/v1/user") {
      assert.equal(headers.get("apikey"), expectedPublic);
      assert.equal(headers.get("authorization"), "Bearer valid-session");
      return inactive ? Response.json({}, { status: 401 }) : Response.json({ id: adminId });
    }
    if (url.origin === projectUrl && url.pathname === "/rest/v1/profiles") {
      assert.equal(url.searchParams.get("id"), `eq.${adminId}`);
      assert.equal(headers.get("apikey"), expectedPublic);
      assert.equal(headers.get("authorization"), "Bearer valid-session");
      return Response.json(role ? [{ role }] : []);
    }
    if (url.origin === projectUrl && url.pathname === "/rest/v1/people") {
      assert.equal(url.searchParams.get("id"), `eq.${recipient.id}`);
      assert.equal(headers.get("apikey"), expectedServer);
      assert.equal(headers.get("authorization"), legacyServer ? `Bearer ${expectedServer}` : null);
      return Response.json([recipient]);
    }
    assert.equal(url.origin, "https://api.twilio.com");
    assert.equal(options.method, "POST");
    assert.equal(options.body.get("To"), recipient.phone);
    assert.match(options.body.get("Body"), /100 Test Ave/);
    return Response.json({ sid: "test-message" });
  });
  return calls;
}

test("SMS accepts an admin using publishable and named server keys", async (t) => {
  const calls = mockSms(t, "admin");
  const response = await sendSms(post(smsBody), (name) => settings[name]);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true, messageId: "test-message" });
  assert.deepEqual(calls, [
    "/auth/v1/user", "/rest/v1/profiles", "/rest/v1/people",
    "/2010-04-01/Accounts/test-sid/Messages.json",
  ]);
});

test("SMS still accepts the previous server and public keys during rollout", async (t) => {
  mockSms(t, "admin", {
    expectedPublic: settings.SUPABASE_ANON_KEY,
    expectedServer: settings.SUPABASE_SERVICE_ROLE_KEY,
    legacyServer: true,
  });
  const { SUPABASE_PUBLISHABLE_KEYS, SUPABASE_SECRET_KEYS, SMS_SUPABASE_SECRET_KEY_NAME, ...legacy } = settings;
  const response = await sendSms(post(smsBody), (name) => legacy[name]);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).messageId, "test-message");
});

test("SMS denies anonymous, expired and worker sessions before privileged reads", async (t) => {
  const cases = [
    { token: null, role: "admin", status: 401, requests: [] },
    { token: "valid-session", inactive: true, role: "admin", status: 401, requests: ["/auth/v1/user"] },
    { token: "valid-session", role: "worker", status: 403, requests: ["/auth/v1/user", "/rest/v1/profiles"] },
    { token: "valid-session", role: null, status: 403, requests: ["/auth/v1/user", "/rest/v1/profiles"] },
  ];
  for (const scenario of cases) {
    await t.test(JSON.stringify([scenario.token, scenario.role, scenario.inactive]), async (step) => {
      const calls = mockSms(step, scenario.role, scenario);
      const response = await sendSms(post(smsBody, scenario.token), (name) => settings[name]);
      assert.equal(response.status, scenario.status);
      assert.deepEqual(calls, scenario.requests);
    });
  }
});

test("a missing named key fails, and past work skips Twilio", async (t) => {
  const calls = mockSms(t, "admin");
  let response = await sendSms(post(smsBody), (name) =>
    name === "SMS_SUPABASE_SECRET_KEY_NAME" ? "missing" : settings[name]
  );
  assert.equal(response.status, 500);
  response = await sendSms(post({ ...smsBody, date: "2000-01-01" }), (name) => settings[name]);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).messageId, "skipped_past_date");
  assert.deepEqual(calls, ["/auth/v1/user", "/rest/v1/profiles", "/auth/v1/user", "/rest/v1/profiles"]);
});

test("OCR authenticates with a publishable key and calls only the mocked model", async (t) => {
  globalThis.Deno = { env: { get: (name) => settings[name] } };
  t.after(() => delete globalThis.Deno);
  const calls = [];
  const page = {
    is_work_order: true, multiple_orders: false, template: "floor_show",
    page_number: 1, page_count: 1, full_page_visible: true, all_rows_readable: true,
    order_number: "TEST-100", builder_name: "Test Builder", store_name: "Test Store",
    address: "100 Test Ave", document_type: "Address",
    install_date_raw: "2090-01-01", date_source: "install_field", date_format: "ISO",
    labor_total_raw: "", labor_total_scope: "unknown", rows: [], instructions: [],
    uncertainties: [],
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push(url);
    if (url === `${projectUrl}/auth/v1/user`) {
      const headers = new Headers(options.headers);
      assert.equal(headers.get("apikey"), publicKey);
      assert.equal(headers.get("authorization"), "Bearer valid-session");
      return Response.json({ id: adminId });
    }
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    return Response.json({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(page) } }],
    });
  });
  const imageBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2QAAAAASUVORK5CYII=";
  let response = await scanWorkOrder(post({ imageBase64 }, null));
  assert.equal(response.status, 401);
  assert.deepEqual(calls, []);
  response = await scanWorkOrder(post({ imageBase64 }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).address, page.address);
  assert.deepEqual(calls, [`${projectUrl}/auth/v1/user`, "https://api.openai.com/v1/chat/completions"]);
});

test("Vite frontend signs in admin and worker and reads calendar and reports with their session", async (t) => {
  const sourceUrl = new URL("../src/supabaseClient.js", import.meta.url);
  const source = (await readFile(sourceUrl, "utf8")).replace(
    'from "@supabase/supabase-js"',
    `from ${JSON.stringify(import.meta.resolve("@supabase/supabase-js"))}`,
  );
  for (const scenario of [
    { id: adminId, role: "admin", publishable: publicKey, calendar: "addresses" },
    { id: workerId, role: "worker", publishable: publicKey, calendar: "work_types" },
    { id: workerId, role: "worker", publishable: "", calendar: "work_types" },
  ]) {
    const mode = `${scenario.role}-${scenario.publishable ? "publishable" : "legacy"}`;
    await t.test(mode, async (step) => {
      const user = {
        id: scenario.id, aud: "authenticated", role: "authenticated",
        app_metadata: {}, user_metadata: {}, created_at: "2026-12-05T00:00:00Z",
      };
      const accessToken = "synthetic-user-session";
      const paths = [];
      step.mock.method(globalThis, "fetch", async (input, options) => {
        const request = new Request(input, options);
        const url = new URL(request.url);
        assert.equal(url.origin, projectUrl);
        assert.equal(request.headers.get("apikey"), scenario.publishable || settings.SUPABASE_ANON_KEY);
        paths.push(url.pathname);
        if (url.pathname === "/auth/v1/token") {
          return Response.json({ access_token: accessToken, refresh_token: "synthetic-refresh",
            token_type: "bearer", expires_in: 3600, user });
        }
        assert.equal(request.headers.get("authorization"), `Bearer ${accessToken}`);
        if (url.pathname === "/rest/v1/profiles") {
          assert.equal(url.searchParams.get("id"), `eq.${scenario.id}`);
          return Response.json([{ role: scenario.role }]);
        }
        assert.ok([scenario.calendar, "worker_daily_updates"].includes(url.pathname.split("/").at(-1)));
        return Response.json([{ id: 100 }]);
      });
      const { code } = await transformWithEsbuild(source, fileURLToPath(sourceUrl), {
        format: "esm",
        define: {
          "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(projectUrl),
          "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(scenario.publishable),
          "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify(settings.SUPABASE_ANON_KEY),
        },
      });
      const { supabase } = await import(`data:text/javascript,${encodeURIComponent(code)}#${mode}`);
      try {
        const login = await supabase.auth.signInWithPassword({
          email: `${scenario.role}@test.invalid`, password: "local-test-password",
        });
        assert.equal(login.error, null);
        assert.equal(login.data.user.id, scenario.id);
        const profile = await supabase.from("profiles").select("role").eq("id", scenario.id).maybeSingle();
        assert.equal(profile.data?.role, scenario.role);
        const calendar = await supabase.from(scenario.calendar).select("id");
        assert.deepEqual(calendar.data, [{ id: 100 }]);
        const report = await supabase.from("worker_daily_updates").select("id");
        assert.deepEqual(report.data, [{ id: 100 }]);
        assert.deepEqual(paths, ["/auth/v1/token", "/rest/v1/profiles",
          `/rest/v1/${scenario.calendar}`, "/rest/v1/worker_daily_updates"]);
      } finally {
        await supabase.auth.stopAutoRefresh();
      }
    });
  }
});
