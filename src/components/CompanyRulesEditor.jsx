import { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import styles from "../Pages/AdminPage.module.css";

export default function CompanyRulesEditor() {
  const [stored, setStored] = useState(null);
  const [draft, setDraft] = useState("");
  const [loadError, setLoadError] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [conflict, setConflict] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    supabase.from("company_worker_rules").select("body, revision").eq("id", 1)
      .abortSignal(controller.signal).single().then(({ data, error }) => {
        if (controller.signal.aborted) return;
        if (error) {
          setLoadError(["PGRST205", "42P01"].includes(error.code)
            ? "Company rules are unavailable until the database migration is applied."
            : "Could not load company rules.");
          return;
        }
        setStored(data);
        setDraft(data.body);
        setConflict(false);
      });
    return () => controller.abort();
  }, [attempt]);

  const reload = () => {
    setStored(null);
    setLoadError("");
    setFeedback(null);
    setAttempt(value => value + 1);
  };

  const save = async (event) => {
    event.preventDefault();
    if (!stored || saving || conflict || draft.trim() === stored.body) return;
    setSaving(true);
    setFeedback(null);
    try {
      const { data, error } = await supabase.from("company_worker_rules")
        .update({ body: draft.trim(), revision: stored.revision + 1 })
        .eq("id", 1).eq("revision", stored.revision).select("body, revision").maybeSingle();
      if (error) throw error;
      if (!data) {
        setConflict(true);
        setFeedback({ error: true, text: "The rules changed in another session. Copy your draft before reloading." });
        return;
      }
      setStored(data);
      setDraft(data.body);
      setFeedback({ text: data.body ? "Published in the worker profile." : "Rules cleared from the worker profile." });
    } catch {
      setFeedback({ error: true, text: "Could not save company rules. Try again." });
    } finally {
      setSaving(false);
    }
  };

  if (loadError) return <div className={styles.rulesEditor}>
    <p role="alert">{loadError}</p>
    <button type="button" className={styles.rulesSecondary} onClick={reload}>Retry</button>
  </div>;
  if (!stored) return <p role="status">Loading company rules…</p>;

  return (
    <form className={styles.rulesEditor} onSubmit={save}>
      <label htmlFor="company-worker-rules">Rules for workers</label>
      <textarea id="company-worker-rules" rows={8} maxLength={8000} value={draft} disabled={saving}
        aria-describedby="company-worker-rules-help" onChange={event => setDraft(event.target.value)} />
      <p id="company-worker-rules-help">Workers see this text under Profile → Довідка. Save an empty field to clear the rules.</p>
      <div className={styles.rulesActions}>
        <button type="submit" className={styles.rulesSave} disabled={saving || conflict || draft.trim() === stored.body}>
          {saving ? "Saving…" : "Save rules"}
        </button>
        {conflict && <button type="button" className={styles.rulesSecondary} onClick={reload}>Reload saved rules</button>}
      </div>
      {feedback && <p role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
    </form>
  );
}
