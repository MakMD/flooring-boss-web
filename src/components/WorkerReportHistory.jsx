import { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import { formatWorkerDate } from "../utils/workerDate";
import WorkerDailyReport from "./WorkerDailyReport";
import styles from "../Pages/WorkerPortal.module.css";

export default function WorkerReportHistory({ workerId, tasks, enabled }) {
  const [rows, setRows] = useState(null);
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!enabled || !workerId) return;
    const controller = new AbortController();
    setRows(null);
    setOpen(null);
    async function load() {
      try {
        const { data, error } = await supabase.from("worker_daily_updates")
          .select("id, work_type_id, report_day, completed_sqft")
          .eq("worker_id", workerId).order("report_day", { ascending: false }).order("id")
          .range(page * 20, page * 20 + 20).abortSignal(controller.signal);
        if (!controller.signal.aborted) setRows(error ? false : data);
      } catch {
        if (!controller.signal.aborted) setRows(false);
      }
    }
    load();
    return () => controller.abort();
  }, [workerId, enabled, page, retry]);

  return <section className={styles.history}>
    {!enabled || !workerId ? <p>Щоденні звіти недоступні для цього профілю.</p> :
      rows === false ? <p>Не вдалося завантажити звіти. <button onClick={() => setRetry(n => n + 1)}>Повторити</button></p> :
      !rows ? <p role="status">Завантаження…</p> :
      !rows.length ? <p>Збережених звітів ще немає.</p> :
      rows.slice(0, 20).map(row => {
        const task = tasks.find(item => item.id === row.work_type_id);
        return <article key={row.id}>
          <button type="button" aria-expanded={open === row.id}
            onClick={() => setOpen(open === row.id ? null : row.id)}>
            <strong>{task?.address || "Щоденний звіт"}</strong>
            {task?.task_name && <span>{task.task_name}</span>}
            <span>{formatWorkerDate(row.report_day)}{row.completed_sqft != null && " · " + row.completed_sqft + " ft²"}</span>
          </button>
          {open === row.id && <WorkerDailyReport workId={row.work_type_id} workerId={workerId}
            day={row.report_day} editable={false} />}
        </article>;
      })}
    {page > 0 && <button onClick={() => setPage(page - 1)}>Новіші</button>}
    {rows?.length > 20 && <button onClick={() => setPage(page + 1)}>Старіші</button>}
  </section>;
}
