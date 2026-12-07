type ServiceVisit = {
  phone: string;
  workerName: string | null;
  address: string;
  date: string;
  time: string;
};

type SmsProvider = {
  accountSid: string;
  authToken: string;
  fromPhone: string;
};

export function sendTwilioSms(provider: SmsProvider, phone: string, message: string) {
  const { accountSid, authToken, fromPhone } = provider;
  return fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
    {
      method: "POST",
      headers: { Authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}` },
      body: new URLSearchParams({ To: phone, From: fromPhone, Body: message }),
      signal: AbortSignal.timeout(10_000),
    },
  );
}

export async function dispatchServiceSms(
  url: string,
  serverHeaders: Headers,
  serviceId: string,
  provider: SmsProvider,
): Promise<{ status: string; messageId?: string }> {
  const headers = new Headers(serverHeaders);
  headers.set("Content-Type", "application/json");

  const claimResponse = await fetch(`${url}/rest/v1/rpc/claim_service_sms`, {
    method: "POST",
    headers,
    body: JSON.stringify({ p_service_id: serviceId }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!claimResponse.ok) throw new Error("Service SMS claim could not be confirmed.");

  const claim = await claimResponse.json() as { status: string } & Partial<ServiceVisit>;
  if (claim.status !== "claimed") return { status: claim.status };

  let status = "uncertain";
  let messageId: string | undefined;
  if (claim.phone && claim.address && claim.date && claim.time) {
    const greeting = claim.workerName ? `Привіт, ${claim.workerName}!` : "Привіт!";
    const message = `${greeting}\nСервісний виклик Flooring Boss\n${claim.date} о ${claim.time}\nАдреса: ${claim.address}\nДеталі в кабінеті працівника.`;
    try {
      const result = await sendTwilioSms(provider, claim.phone, message);
      if (!result.ok) {
        if (result.status >= 400 && result.status < 500) status = "rejected";
      } else {
        const { sid } = await result.json();
        if (typeof sid === "string" && sid) {
          status = "accepted";
          messageId = sid;
        }
      }
    } catch {
      // Twilio may have received the request. The recorded claim prevents another send.
    }
  }

  const filters = new URLSearchParams({ service_address_id: `eq.${serviceId}`, status: "eq.started" });
  try {
    await fetch(`${url}/rest/v1/service_sms_dispatches?${filters}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ status, provider_message_id: messageId ?? null }),
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    // If the outcome cannot be recorded, the existing claim still prevents a second send.
  }

  return { status, ...(messageId ? { messageId } : {}) };
}
