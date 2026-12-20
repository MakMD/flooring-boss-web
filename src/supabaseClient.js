import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublicKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

if (!supabaseUrl || !supabasePublicKey) {
  console.error(
    "Missing Supabase environment variables. Check your .env file.",
  );
}

async function monitoredFetch(input, options) {
  let status = 0;
  try {
    const response = await fetch(input, options);
    status = response.status;
    return response;
  } finally {
    if ((status >= 400 || !status) && !options?.signal?.aborted && typeof window !== "undefined") {
      try {
        const path = new URL(input?.url ?? input).pathname;
        const [, area, , name, rpc] = path.split("/");
        const operation = name === "rpc" ? rpc : name;
        const authOperation = ["token", "user", "logout", "signup", "recover"].includes(name) ? name : "request";
        const method = String(options?.method || input?.method || "GET").toUpperCase();
        // A bucket or object name can be personal data. Use fixed labels only.
        const storageOperation = name !== "object" ? "request" : rpc === "sign" ? "sign"
          : rpc === "list" ? "list" : ["GET", "HEAD"].includes(method) ? "download"
          : method === "DELETE" ? "remove" : ["POST", "PUT"].includes(method) ? "upload" : "request";
        if (!["record_diagnostic", "read_diagnostics"].includes(operation)) {
          const detail = {
            status, method,
            area: ["rest","functions","auth","storage"].includes(area) ? area : "other",
            operation: area === "auth" ? authOperation : area === "storage" ? storageOperation :
              ["rest","functions"].includes(area) && /^[a-z][a-z_-]{1,60}$/.test(operation) ? operation : "request",
          };
          window.dispatchEvent(new CustomEvent("fb-api-error", { detail }));
        }
      } catch {
        // Preserve the original response or network exception.
      }
    }
  }
}

export const supabase = createClient(supabaseUrl, supabasePublicKey, { global: { fetch: monitoredFetch } });
