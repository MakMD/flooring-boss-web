import { StorageImage } from "./StorageMedia";
import { useEffect, useState } from "react";
import { FaBookOpen, FaBuilding, FaClock, FaClipboardList, FaChevronDown } from "react-icons/fa";
import { supabase } from "../supabaseClient";
import styles from "../Pages/WorkerPortal.module.css";

export function BuilderInstructionContent({ task }) {
  return (
    <div className={styles.builderInstructions}>
      {task.builder_instructions}
      {task.builder_instruction_image_url && (
        <StorageImage bucket="builder_instruction" className={styles.builderInstructionImage} loading="lazy" referrerPolicy="no-referrer"
          src={task.builder_instruction_image_url} alt="Інструкція білдера" />
      )}
    </div>
  );
}

function CompanyRules() {
  const [body, setBody] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    supabase.from("company_worker_rules").select("body").eq("id", 1)
      .abortSignal(controller.signal).maybeSingle().then(result => {
        if (controller.signal.aborted) return;
        setError(result.error);
        setBody(result.data?.body?.trim() ?? "");
      });
    return () => controller.abort();
  }, [attempt]);

  if (error?.code === "PGRST205" || error?.code === "42P01") {
    return <p className={styles.profileMuted}>Правила компанії ще недоступні.</p>;
  }
  if (error) {
    return <p className={styles.profileMuted} role="alert">Не вдалося завантажити правила.{" "}
      <button type="button" className={styles.profileRetry} onClick={() => {
        setError(null);
        setBody(null);
        setAttempt(value => value + 1);
      }}>Повторити</button>
    </p>;
  }
  if (body === null) return <p className={styles.profileMuted} role="status">Завантаження правил…</p>;
  return body
    ? <div className={styles.companyRulesText}>{body}</div>
    : <p className={styles.profileMuted}>Адміністратор ще не опублікував правила.</p>;
}

export default function WorkerReference({ tasks, loading }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const builders = new Map();
  for (const task of tasks) {
    if (!task.builder_name || (!task.builder_instructions?.trim() && !task.builder_instruction_image_url)) continue;
    const key = task.builder_id ?? task.builder_name;
    if (!builders.has(key)) builders.set(key, task);
  }
  const entries = [...builders].sort(([, a], [, b]) => a.builder_name.localeCompare(b.builder_name, "uk"));

  const filtered = entries.filter(([, task]) =>
    task.builder_name.toLocaleLowerCase("uk").includes(search.trim().toLocaleLowerCase("uk")));

  return (
    <details className={styles.referencePanel} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className={styles.referenceSummary}>
        <FaBookOpen aria-hidden="true" /> Довідка <FaChevronDown aria-hidden="true" />
      </summary>
      {open && <div className={styles.referenceBody}>
        <section className={styles.referenceSection + " " + styles.referenceGuide}>
          <h3><FaClock aria-hidden="true" /> Як відмітити роботу</h3>
          <ol>
            <li>У вкладці «Робота» відкрийте завдання на потрібний день.</li>
            <li>На об’єкті натисніть «Почати роботу». Наприкінці натисніть «Завершити роботу».</li>
            <li>У щоденному звіті вкажіть площу, додайте потрібні фото з коментарями та збережіть звіт.</li>
          </ol>
        </section>
        <section className={styles.referenceSection}>
          <h3><FaClipboardList aria-hidden="true" /> Правила компанії</h3>
          <CompanyRules />
        </section>
        <section className={styles.referenceSection}>
          <h3><FaBuilding aria-hidden="true" /> Інструкції білдерів</h3>
          {loading && !entries.length ? (
            <p className={styles.profileMuted} role="status">Завантаження інструкцій…</p>
          ) : entries.length === 0 ? (
            <p className={styles.profileMuted}>Для ваших робіт поки немає інструкцій білдерів.</p>
          ) : (
            <div className={styles.referenceBuilders}>
              {entries.length > 1 && <label className={styles.referenceSearch}>Пошук білдера
                <input type="search" value={search} onChange={event => setSearch(event.target.value)} />
              </label>}
              {filtered.length === 0 && <p className={styles.profileMuted}>Білдерів за цим запитом немає.</p>}
              {filtered.map(([key, task]) => (
                <details key={key} className={styles.referenceBuilder}>
                  <summary className={styles.referenceSummary}>{task.builder_name} <FaChevronDown aria-hidden="true" /></summary>
                  <BuilderInstructionContent task={task} />
                </details>
              ))}
            </div>
          )}
        </section>
      </div>}
    </details>
  );
}
