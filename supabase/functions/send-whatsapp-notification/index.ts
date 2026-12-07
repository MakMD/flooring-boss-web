import { namedApiKey, publicApiKey } from "../_shared/apiKeys.ts";
import type { ReadEnvironment } from "../_shared/apiKeys.ts";
import { dispatchServiceSms, sendTwilioSms } from "./serviceSms.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function respond(body: Record<string, unknown>, status = 200): Response {
  return Response.json(body, { status, headers: corsHeaders });
}

export async function handler(
  req: Request,
  env: ReadEnvironment = (name) => Deno.env.get(name),
): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return respond({ error: "Потрібен запит POST." }, 405);
  }

  const authorization = req.headers.get("authorization");
  const unauthorized = { error: "Потрібна чинна сесія Supabase." };
  const unavailable = { error: "Сервіс авторизації тимчасово недоступний." };
  if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) {
    return respond(unauthorized, 401);
  }

  const supabaseUrl = env("SUPABASE_URL")?.trim();
  const publicKey = publicApiKey(env);
  if (!supabaseUrl || !publicKey) {
    return respond({ error: "Авторизацію Supabase не налаштовано." }, 500);
  }

  const url = supabaseUrl.replace(/\/$/, "");
  const userHeaders = { apikey: publicKey, Authorization: authorization };

  try {
    const userResponse = await fetch(`${url}/auth/v1/user`, {
      headers: userHeaders,
      signal: AbortSignal.timeout(10_000),
    });
    if (userResponse.status === 401 || userResponse.status === 403) {
      return respond(unauthorized, 401);
    }
    if (!userResponse.ok) return respond(unavailable, 503);

    const user = await userResponse.json();
    if (typeof user?.id !== "string" || !user.id) {
      return respond(unauthorized, 401);
    }

    const query = new URLSearchParams({ select: "role", id: `eq.${user.id}` });
    const profileResponse = await fetch(`${url}/rest/v1/profiles?${query}`, {
      headers: userHeaders,
      signal: AbortSignal.timeout(10_000),
    });
    if (profileResponse.status === 401) return respond(unauthorized, 401);
    if (profileResponse.status === 403) {
      return respond({ error: "SMS доступні лише адміністраторам." }, 403);
    }
    if (!profileResponse.ok) return respond(unavailable, 503);

    const profiles = await profileResponse.json();
    if (!Array.isArray(profiles) || profiles[0]?.role !== "admin") {
      return respond({ error: "SMS доступні лише адміністраторам." }, 403);
    }
  } catch {
    return respond(unavailable, 503);
  }

  let payload: { serviceId?: unknown; personId?: unknown; address?: unknown; date?: unknown } | null;
  try {
    payload = await req.json();
  } catch {
    return respond({ error: "Некоректний формат запиту." }, 400);
  }

  const { personId, address, date } = payload ?? {};
  const isService = Object.hasOwn(payload ?? {}, "serviceId");
  const id = String((isService ? payload?.serviceId : personId) ?? "");
  if (isService && !/^[1-9]\d{0,18}$/.test(id)) {
    return respond({ error: "Вкажіть сервісний виклик." }, 400);
  }

  if (!isService && (!/^[1-9]\d*$/.test(id) || typeof address !== "string" || !address.trim())) {
    return respond({ error: "Вкажіть працівника й адресу." }, 400);
  }

  if (!isService && date) {
    if (typeof date !== "string" || !Number.isFinite(Date.parse(date))) {
      return respond({ error: "Некоректна дата роботи." }, 400);
    }
    const projectDate = new Date(date);
    const today = new Date();
    projectDate.setHours(0, 0, 0, 0);
    today.setHours(0, 0, 0, 0);
    if (projectDate < today) {
      return respond({ success: true, messageId: "skipped_past_date" });
    }
  }

  const secretKeyName = env("SMS_SUPABASE_SECRET_KEY_NAME")?.trim();
  const secretKey = namedApiKey(
    env("SUPABASE_SECRET_KEYS"),
    secretKeyName || "default",
  );
  const legacyKey = secretKeyName ? undefined : env("SUPABASE_SERVICE_ROLE_KEY")?.trim();
  const serverKey = secretKey || legacyKey;
  if (!serverKey) {
    return respond({ error: "Серверний ключ Supabase не налаштовано." }, 500);
  }

  const accountSid = env("TWILIO_ACCOUNT_SID");
  const authToken = env("TWILIO_AUTH_TOKEN");
  const fromPhone = env("TWILIO_PHONE_NUMBER");
  if (!accountSid || !authToken || !fromPhone) {
    return respond({ error: "Ключі Twilio не налаштовані на сервері." }, 500);
  }

  const provider = { accountSid, authToken, fromPhone };
  const serverHeaders = new Headers({ apikey: serverKey });
  if (!secretKey) serverHeaders.set("Authorization", `Bearer ${serverKey}`);

  if (isService) {
    try {
      return respond(await dispatchServiceSms(url, serverHeaders, id, provider));
    } catch {
      return respond({ error: "Не вдалося підтвердити результат сервісного SMS." }, 502);
    }
  }

  try {
    const query = new URLSearchParams({ select: "phone,name", id: `eq.${id}` });

    const personResponse = await fetch(`${url}/rest/v1/people?${query}`, {
      headers: serverHeaders,
      signal: AbortSignal.timeout(10_000),
    });
    if (!personResponse.ok) {
      return respond({ error: "Не вдалося отримати контакт працівника." }, 502);
    }
    const [person] = await personResponse.json();
    if (!person?.phone) {
      return respond({ error: "Працівника або номер телефону не знайдено." }, 400);
    }

    const message = `Привіт, ${person.name}!\nТебе призначено на новий об'єкт 🛠\n📍 Адреса: ${address}\n📅 Дата: ${date || "Не вказана"}\nЗайди у свій кабінет Flooring Boss для перегляду деталей.`;
    const result = await sendTwilioSms(provider, person.phone, message);
    if (!result.ok) return respond({ error: "Помилка відправки через Twilio." }, 502);

    const { sid } = await result.json();
    return respond({ success: true, messageId: sid });
  } catch {
    return respond({ error: "Не вдалося відправити SMS." }, 502);
  }
}

if (typeof Deno !== "undefined") {
  Deno.serve((request) => handler(request));
}
