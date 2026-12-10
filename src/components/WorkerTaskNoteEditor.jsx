import { useId, useRef, useState } from "react";
import { FaInfoCircle, FaPaperclip } from "react-icons/fa";
import { supabase } from "../supabaseClient";
import { stripWorkPrices } from "../utils/workerInstructions.js";
import styles from "../Pages/WorkerPortal.module.css";

export function WorkerTaskNotes({ note }) {
  if (!note?.trim()) return null;
  return (
    <section className={`${styles.managerNoteBox} ${styles.attachedWorkNotes}`} aria-label="Прикріплені нотатки">
      <h4 className={styles.managerNoteHeader}>
        <FaInfoCircle aria-hidden="true" /> Прикріплені нотатки менеджера
      </h4>
      <div className={styles.attachedWorkNoteText}>{note}</div>
    </section>
  );
}

export default function WorkerTaskNoteEditor({ workId, draftKey, attachedNote, onAttached }) {
  const inputId = useId();
  const pending = useRef(false);
  const [draft, setDraft] = useState(() => {
    try { return localStorage.getItem(draftKey) ?? ""; }
    catch { return ""; }
  });
  const [draftStored, setDraftStored] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const saveDraft = (value) => {
    setDraft(value);
    try {
      if (value) localStorage.setItem(draftKey, value);
      else localStorage.removeItem(draftKey);
      setDraftStored(true);
    } catch {
      setDraftStored(false);
    }
  };

  const attach = async (event) => {
    event.preventDefault();
    if (pending.current || !draft.trim()) return;
    const instruction = stripWorkPrices(draft);
    if (!instruction) {
      setMessage("Додайте опис роботи або інструкцію.");
      return;
    }
    pending.current = true;
    setSaving(true);
    setMessage("");
    const previous = attachedNote ?? null;
    const note = previous?.trim() ? previous.trimEnd() + "\n\n" + instruction : instruction;
    try {
      let update = supabase.from("work_types").update({ admin_note: note }).eq("id", workId);
      update = previous === null ? update.is("admin_note", null) : update.eq("admin_note", previous);
      const { data, error } = await update.select("id, admin_note").maybeSingle();
      if (error) throw error;
      if (!data) {
        const latest = await supabase.from("work_types").select("admin_note").eq("id", workId).maybeSingle();
        if (latest.error || !latest.data) throw latest.error || new Error("Work note unavailable");
        onAttached(latest.data.admin_note);
        if (latest.data.admin_note !== note) {
          setMessage("Прикріплені нотатки змінилися. Перегляньте їх і натисніть «Прикріпити» ще раз.");
          return;
        }
      } else {
        onAttached(data.admin_note);
      }
      saveDraft("");
      setMessage("Нотатку прикріплено до роботи.");
    } catch {
      setMessage("Не вдалося підтвердити прикріплення. Чернетка залишилася у формі.");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return (
    <form className={styles.adminNote} onSubmit={attach}>
      <label className={styles.sectionLabel} htmlFor={inputId}>Нова нотатка для працівника</label>
      <textarea
        id={inputId}
        className={styles.textarea}
        value={draft}
        disabled={saving}
        placeholder="Напишіть нотатку до цієї роботи"
        onChange={event => { setMessage(""); saveDraft(event.target.value); }}
      />
      <p className={styles.adminNoteHint} role="status">
        {message || (!draftStored ? "Браузер не зміг зберегти чернетку." :
          draft ? "Чернетку збережено в цьому браузері." : "Працівник побачить текст після прикріплення.")}
      </p>
      <button type="submit" className={styles.adminNoteSave} disabled={saving || !draft.trim()}>
        <FaPaperclip aria-hidden="true" /> {saving ? "Прикріплюємо…" : "Прикріпити"}
      </button>
    </form>
  );
}
