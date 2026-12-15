import { publicApiKey, type ReadEnvironment } from "../_shared/apiKeys.ts";
import { sendTwilioSms } from "../send-whatsapp-notification/serviceSms.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export async function handler(req: Request, env: ReadEnvironment = key => Deno.env.get(key)) {
  const reply = (status: number, sms = false) =>
    Response.json({ saved: status === 200, sms }, { status, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply(405);
  const authorization = req.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return reply(401);
  const url = env("SUPABASE_URL");
  const apikey = publicApiKey(env);
  if (!url || !apikey) return reply(503);
  if (Number(req.headers.get("content-length")) > 900000) return reply(413);
  const data = await req.json().catch(() => null);
  if (typeof data?.message !== "string" || !data.message.trim() || data.message.length > 2000 ||
      typeof data.id !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(data.id) ||
      (data.photo != null && (typeof data.photo !== "string" || data.photo.length > 819200 ||
        !data.photo.startsWith("/9j/")))) return reply(400);

  // PostgREST verifies the caller JWT. The RPC checks admin rights, limits and retry identity.
  try {
    const result = await fetch(url + "/rest/v1/rpc/submit_admin_feedback", {
      method: "POST",
      headers: { apikey, Authorization: authorization, "Content-Type": "application/json" },
      body: JSON.stringify({ request_id: data.id, body: data.message.trim(), jpeg: data.photo ?? null }),
      signal: AbortSignal.timeout(15000),
    });
    if (!result.ok) return reply(result.status);
    const inserted = await result.json();
    if (inserted === false) return reply(200);
    if (inserted !== true) return reply(503);
  } catch {
    return reply(503);
  }

  // Never send the report, photo, sender or a client-provided URL through SMS.
  const phone = env("FEEDBACK_SMS_TO")?.trim();
  const accountSid = env("TWILIO_ACCOUNT_SID");
  const authToken = env("TWILIO_AUTH_TOKEN");
  const fromPhone = env("TWILIO_PHONE_NUMBER");
  if (!phone || !/^\+[1-9]\d{7,14}$/.test(phone) || !accountSid || !authToken || !fromPhone) return reply(200);
  try {
    const sms = await sendTwilioSms({ accountSid, authToken, fromPhone }, phone,
      "Flooring Boss: нове звернення. https://flooring-boss.vercel.app/admin/feedback");
    return reply(200, sms.ok);
  } catch {
    return reply(200);
  }
}

if (typeof Deno !== "undefined") Deno.serve(request => handler(request));
