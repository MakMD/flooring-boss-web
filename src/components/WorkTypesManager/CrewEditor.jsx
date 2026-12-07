import { useRef, useState } from "react";
import { supabase } from "../../supabaseClient";
import styles from "./WorkTypesManager.module.css";

const fields = "id, person_id, start_date, end_date";

export default function CrewEditor({ work, people, onSaved, suggestedWorkDate, serviceAction }) {
  const [rows, setRows] = useState(null);
  const [draft, setDraft] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  async function run(action) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      setMessage(error.code === "23505"
        ? "У цього працівника вже є період. Відкрийте список і відредагуйте його."
        : "Не вдалося підтвердити зміни. Відкрийте список знову, щоб перевірити стан.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function open() {
    const { data, error } = await supabase.from("work_assignments")
      .select(fields).eq("work_type_id", work.id).eq("status", "active").order("id");
    if (error) throw error;
    setRows(data ?? []);
  }

  async function save() {
    const { id, person_id, start_date, end_date } = draft;
    if (!person_id || !start_date || !end_date || start_date > end_date) {
      setMessage("Виберіть виконавця й укажіть коректний період.");
      return;
    }
    await run(async () => {
      const dates = { start_date, end_date };
      const operation = id == null
        ? supabase.from("work_assignments").insert({ work_type_id: work.id, person_id, ...dates })
        : supabase.from("work_assignments").update(dates)
          .eq("id", id).eq("work_type_id", work.id).eq("status", "active");
      const { data, error } = await operation.select(fields).single();
      if (error) throw error;
      setRows(current => id == null ? [...current, data] : current.map(row => row.id === id ? data : row));
      setDraft(null);
      onSaved?.();
    });
  }

  async function remove(row) {
    await run(async () => {
      const { error } = await supabase.from("work_assignments").delete()
        .eq("id", row.id).eq("work_type_id", work.id).eq("status", "active").select("id").single();
      if (error) throw error;
      setRows(current => current.filter(item => item.id !== row.id));
      setDraft(null);
      onSaved?.();
    });
  }

  const personName = id => people.find(person => String(person.id) === String(id))?.name || "Виконавець";
  const legacyIsShown = rows && work.person_id != null &&
    !rows.some(row => String(row.person_id) === String(work.person_id));
  const change = ({ target: { name, value } }) => setDraft(current => ({ ...current, [name]: value }));
  const defaultDate = suggestedWorkDate || work.date || "";

  const close = () => { setRows(null); setDraft(null); setMessage(""); };

  return <div className={styles.crewEditor}>
    <div className={styles.workActions}>
      <button type="button" aria-expanded={rows !== null} disabled={busy} onClick={rows === null ? () => run(open) : close}>
        Виконавці та періоди
      </button>
      {serviceAction}
    </div>
    {rows !== null &&
      <fieldset disabled={busy}>
        <legend>Виконавці та періоди</legend>
        {legacyIsShown && <p>{personName(work.person_id)} · {work.date || "Без дати"} · чинне призначення</p>}
        {rows.map(row => <div className={styles.crewRow} key={row.id}>
          <span>{personName(row.person_id)} · {row.start_date} – {row.end_date}</span>
          <button type="button" onClick={() => { setMessage(""); setDraft(row); }}>Змінити дати</button>
          <button type="button" onClick={() => remove(row)}>Прибрати період</button>
        </div>)}
        {draft ? <div className={styles.crewRow}>
          <label>Виконавець<select name="person_id" value={draft.person_id} onChange={change} disabled={draft.id != null}>
            <option value="">Виберіть виконавця</option>
            {people.filter(person => String(person.id) === String(draft.person_id) ||
              (person.status === "active" && !rows.some(row => String(row.person_id) === String(person.id))))
              .map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select></label>
          <label>З<input name="start_date" type="date" value={draft.start_date} onChange={change} /></label>
          <label>До<input name="end_date" type="date" min={draft.start_date || undefined} value={draft.end_date} onChange={change} /></label>
          <button type="button" onClick={save}>Зберегти період</button>
          <button type="button" onClick={() => setDraft(null)}>Скасувати</button>
        </div> : <button type="button" onClick={() => setDraft({
          person_id: "", start_date: defaultDate, end_date: defaultDate,
        })}>Додати виконавця чи період</button>}
        <button type="button" onClick={close}>Закрити</button>
      </fieldset>}
    {message && <p role="status">{message}</p>}
  </div>;
}
