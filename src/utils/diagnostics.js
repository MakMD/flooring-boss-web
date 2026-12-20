// Only categorical labels and counts leave the browser. Never pass an exception,
// URL, original row, server message, or form values to the diagnostics RPC.
const routes = new Set(["login","register","worker-portal","worker-view","addresses","address",
  "store-invoices","builders","people","person","admin","inactive-workers","dashboard",
  "companies","inactive-companies","company","calendar"]);
const knownErrors = new Set(["TypeError","SyntaxError","ReferenceError","RangeError","ChunkLoadError","NetworkError"]);
const scanCode = code => typeof code === "string" && /^[A-Z][A-Z_]{2,55}$/.test(code) ? code : "UNKNOWN";
let client;
let disabledUntil = 0;
const recently = new Map();

export function report(kind, tags, metrics = {}, scan = null) {
  try {
    if (!client || Date.now() < disabledUntil) return;
    const section = location.pathname.split("/")[1];
    const route = routes.has(section) ? section : "other";
    if (kind === "error") {
      const key = JSON.stringify([route,tags,metrics]);
      const now = Date.now();
      for (const [k, t] of recently) if (now - t >= 30000) recently.delete(k);
      if (recently.has(key) || recently.size >= 20) return;
      recently.set(key, now);
    }
    const counts = Object.fromEntries(Object.entries(metrics).filter(([, v]) =>
      Number.isSafeInteger(v) && v >= 0 && v < 1e9));
    client.rpc("record_diagnostic", {
      kind_in: kind, route_in: route, scan_in: scan,
      tags_in: [...new Set(tags)].slice(0, 24), metrics_in: counts,
    }).then(({error}) => {
      if (error?.code === "PGRST202") disabledUntil = Date.now() + 300000;
    }).catch(() => {});
  } catch {
    // Monitoring cannot block a scan, save or navigation.
  }
}

export function errorDetails(error, origin, line, column) {
  const type = knownErrors.has(error?.name) ? error.name : "Error";
  const stack = typeof error?.stack === "string" ? error.stack : "";
  const match = stack.match(/\/(?:assets|src(?:\/[\w-]+)*)\/([A-Za-z][\w-]{0,56})\.[jt]sx?(?:\?[^:\n ]*)?:(\d+):(\d+)/);
  return {
    tags: [origin, type, ...(match ? [match[1]] : [])],
    metrics: { line: line || Number(match?.[2]), column: column || Number(match?.[3]) },
  };
}

export function recordError(error, origin, line, column) {
  if (error?.name === "AbortError") return;
  const info = errorDetails(error, origin, line, column);
  report("error", info.tags, { ...info.metrics, width: window.innerWidth });
}

export function installDiagnostics(supabase) {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    client = session?.user ? supabase : null;
  });
  const controller = new AbortController();
  const signal = controller.signal;
  window.addEventListener("error", e => {
    if (e.target === window) recordError(e.error, "JS", e.lineno, e.colno);
    else if (["IMG","LINK","SCRIPT"].includes(e.target?.tagName)) {
      const rel = e.target.rel?.toUpperCase();
      const kind = ["MODULEPRELOAD", "STYLESHEET"].includes(rel) ? [rel] : [];
      report("error", ["RESOURCE", e.target.tagName, ...kind]);
    }
  }, { capture: true, signal });
  window.addEventListener("vite:preloadError", () => report("error", ["RESOURCE","PRELOAD"]), {signal});
  window.addEventListener("unhandledrejection", e => recordError(e.reason, "PROMISE"), {signal});
  window.addEventListener("fb-api-error", e => {
    const { area, operation, method, status } = e.detail;
    const connection = status === 0 ? [window.navigator?.onLine === false ? "OFFLINE" : "NO_RESPONSE"] : [];
    report("error", ["API", area, method, operation, ...connection], {status});
  }, {signal});
  return () => { data.subscription.unsubscribe(); controller.abort(); client = null; };
}

export function scanReport(data, review, translation, missingBuilder, missingStore) {
  const meta = data.metadata ?? {};
  const rows = review.rows;
  const tags = [];
  if (translation) tags.push("TRANSLATION");
  if (missingBuilder) tags.push("BUILDER");
  if (missingStore) tags.push("STORE");
  if (review.unresolved.length) tags.push("NOTES");
  if (rows.some(row => row.needsNameReview)) tags.push("WORK_NAME");
  if (["failed","size_limit","deadline"].includes(meta.document_analysis)) tags.push("SEMANTIC_" + meta.document_analysis);
  if (["disagreed","failed","skipped_deadline"].includes(meta.verification)) tags.push("VERIFY_" + meta.verification);
  const issues = Array.isArray(data.issues) ? data.issues.filter(i => i?.severity === "review") : [];
  for (const issue of issues) tags.push(scanCode(issue.code));
  const kind = tags.length || review.needsReview ? "review" : "scan";
  if (kind === "review" && !tags.length) tags.push("CHECK_SOURCE");
  const location = issues.map(i => /i(\d+)-r(\d+)/.exec(i.path)).find(Boolean);
  const image = issues.map(i => /^images\.(\d+)/.exec(i.path)).find(Boolean);
  for (const evidence of Array.isArray(data.evidence) ? data.evidence : []) {
    if (["floor_show","touchtone","installation_costs","unknown"].includes(evidence.template)) tags.push("FORM_" + evidence.template);
  }
  const metrics = {
    page: Number(location?.[1] ?? image?.[1]), issueRow: Number(location?.[2]),
    pages: meta.images_processed, ms: meta.duration_ms, hints: meta.pages_with_text_hint,
    attempts: meta.api_attempts, labor: rows.filter(r => r.category === "labor").length,
    materials: review.materials.length, unresolved: review.unresolved.length,
    unknown: rows.filter(r => r.category === "unknown").length,
  };
  return {kind, tags, metrics};
}

export function savedReport(values) {
  const rows = values.pending_work_types;
  const metrics = {selected: rows.filter(r => !r.excluded).length};
  const tags = [];
  for (const [key, changed] of Object.entries({
    renamed: r => r.name !== r.scanName,
    notes: r => r.notes !== r.scanNotes,
    selection: r => r.excluded !== r.scanExcluded,
    amount: r => r.amountEdit !== undefined && (r.amount == null || !String(r.amountEdit).trim() || Number(String(r.amountEdit).replace(",", ".")) !== Number(r.amount)),
  })) {
    const edits = rows.filter(changed);
    if (edits.length) {
      tags.push("EDIT_" + key);
      metrics[key] = edits.length;
      metrics.editedRow ??= rows.indexOf(edits[0]) + 1;
    }
  }
  const fields = values.scan_review?.appliedFields ?? {};
  for (const key of ["planned_sqft","date","ai_translation","work_order_number","total_amount","address","builder_id","store_id"]) {
    if (Object.hasOwn(fields,key) && String(values[key] ?? "").trim() !== String(fields[key] ?? "").trim()) tags.push("EDIT_" + key);
  }
  return {kind: "saved", tags, metrics};
}

export function recordScan(id, makeEvent) {
  try {
    const {kind, tags, metrics} = makeEvent();
    report(kind, tags.map(t => /^[a-zA-Z][a-zA-Z_]{1,60}$/.test(t) ? t : "UNKNOWN"), metrics, id);
  } catch {
    // Ignore incompatible telemetry from older scan responses.
  }
}
