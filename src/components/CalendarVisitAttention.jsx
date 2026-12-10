import { useEffect, useState } from "react";
import { FaExclamationCircle } from "react-icons/fa";
import { Link } from "react-router-dom";
import { supabase } from "../supabaseClient";
import { visitBriefUnavailable } from "../utils/workerVisitBrief.js";
import { groupCalendarDayWorks } from "../utils/calendarWork.js";
import styles from "../Pages/CalendarPage.module.css";

const smsMessages = {
  rejected: "SMS відхилено",
  uncertain: "Доставку SMS не підтверджено",
  started: "Очікується підтвердження SMS",
};

export default function CalendarVisitAttention({ day, projects }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState({ rows: null, error: false, unavailable: false });

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setResult(previous => ({ ...previous, error: false }));
    supabase.rpc("get_worker_visit_attention", { target_day: day })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return;
        setResult({
          rows: error ? null : data ?? [],
          error: Boolean(error),
          unavailable: visitBriefUnavailable(error),
        });
      });
    return () => controller.abort();
  }, [day, open]);

  const { rows, error, unavailable } = result;
  const unassigned = groupCalendarDayWorks(projects).find(group => group.id == null)?.entries ?? [];
  const addresses = new Map((rows ?? []).map(entry => [String(entry.address_id), { ...entry, work: [] }]));
  for (const { project, work } of unassigned) {
    const key = String(project.id);
    if (!addresses.has(key)) addresses.set(key, { address_id: project.id, address: project.address, work: [] });
    addresses.get(key).work.push(work);
  }
  const entries = [...addresses.values()].sort((a, b) => (a.address ?? "").localeCompare(b.address ?? "", "uk"));

  return (
    <details className={styles.dayAttention} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>
        <FaExclamationCircle aria-hidden="true" />
        <span>Потребує уваги</span>
        {entries.length > 0 && <span className={styles.dayAttentionCount} aria-label="Адреси з відкритими питаннями">{entries.length}</span>}
      </summary>
      {unavailable ? <p>Перевірка звітів і SMS стане доступною після оновлення бази.</p>
        : error ? <p role="alert">Не вдалося перевірити звіти й SMS. Згорніть і відкрийте блок ще раз.</p>
        : rows === null ? <p role="status">Перевіряємо звіти та SMS…</p> : null}
      {entries.length > 0 ? <ul>{entries.map(entry => (
        <li key={entry.address_id}>
          <Link to={`/address/${entry.address_id}`}>{entry.address || "Адреса не вказана"}</Link>
          <span>
            {entry.work.map(work => (
              <Link key={work.id} to={`/address/${entry.address_id}#work-date-${work.id}`}>
                Без виконавця · {work.name}
              </Link>
            ))}
            {entry.missing_report_count > 0 && <span>Завершені роботи без звіту · {entry.missing_report_count}</span>}
            {smsMessages[entry.sms_status] && <span>{smsMessages[entry.sms_status]}</span>}
          </span>
        </li>
      ))}</ul> : rows && <p>Немає робіт без виконавця, незбережених звітів або проблем з SMS.</p>}
    </details>
  );
}
