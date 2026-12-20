import { useEffect, useRef, useState } from "react";
import { supabase } from "../supabaseClient";
import { FaClock } from "react-icons/fa";
import WorkTimeDetails from "./WorkTimeDetails";
import styles from "../Pages/WorkerPortal.module.css";

function ElapsedWorkTime({ startedAt }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  const seconds = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000));
  const elapsed = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(part => String(part).padStart(2, "0")).join(":");

  return <div className={styles.elapsedTime} role="timer" aria-live="off" aria-label="Час цієї роботи">
    <span>Відпрацьовано за завданням</span>
    <strong>{elapsed}</strong>
  </div>;
}

export default function WorkerWorkTime({ workId, workerId, day, editable, scheduledForLater, adminPreview, onReport, onSessionChange }) {
  const [entry, setEntry] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [available, setAvailable] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const saving = useRef(false);
  const loadVersion = useRef(0);
  useEffect(() => () => onSessionChange?.(null), [onSessionChange]);

  useEffect(() => {
    onSessionChange?.({ key: [workerId, workId, day].join("/"), started: Boolean(entry?.started_at) });
  }, [workerId, workId, day, entry?.started_at, onSessionChange]);

  useEffect(() => {
    if (scheduledForLater) return;
    let controller;
    const read = async () => {
      if (saving.current) return;
      const version = ++loadVersion.current;
      controller?.abort();
      const request = new AbortController();
      controller = request;
      const { data, error: loadError } = await supabase.from("worker_work_time")
        .select("started_at, finished_at").eq("work_type_id", workId)
        .eq("worker_id", workerId).eq("work_day", day).abortSignal(request.signal).maybeSingle();
      if (request.signal.aborted || version !== loadVersion.current) return;

      setLoaded(true);
      const missing = ["PGRST205", "42P01"].includes(loadError?.code);
      setAvailable(!missing);
      setError(loadError && !missing ? "Не вдалося завантажити час роботи." : "");
      if (!loadError || missing) setEntry(data ?? null);
    };
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") read();
    };
    read();
    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener("focus", refreshIfVisible);
    window.addEventListener("online", refreshIfVisible);
    return () => {
      controller?.abort();
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.removeEventListener("focus", refreshIfVisible);
      window.removeEventListener("online", refreshIfVisible);
    };
  }, [workId, workerId, day, scheduledForLater, retry]);

  async function record() {
    if (saving.current || !editable || !loaded || entry?.finished_at) return;
    saving.current = true;
    loadVersion.current += 1;
    setPending(true);
    setError("");
    try {
      const { data, error: saveError } = await supabase.rpc("record_worker_work_time", {
        target_work: workId, target_day: day, action: entry?.started_at ? "finish" : "start",
      });
      if (saveError || !data) throw saveError || new Error();
      setEntry(data);
    } catch {
      setError("Не вдалося підтвердити дію. Оновіть час, щоб побачити, чи її зафіксовано.");
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  const blockedMessage = scheduledForLater
    ? "Почати роботу можна з дати призначення за часом Альберти."
    : !available ? "Облік часу ще не підключено до бази цього сайту."
    : adminPreview && loaded && !entry && !error
      ? "Працівник ще не зафіксував початок. У перегляді доступні лише записи часу."
      : null;

  const finished = Boolean(entry?.finished_at);
  const started = Boolean(entry?.started_at);
  const status = finished ? "Завершено" : started ? "У роботі" : "Ще не розпочато";

  return (
    <section className={styles.workTime} aria-label="Мій час роботи">
      <header className={styles.workTimeHeader}>
        <h3><FaClock aria-hidden="true" /> Мій час роботи</h3>
        {!blockedMessage && loaded && (!error || entry) && <span role="status" className={styles.workTimeStatus}
          data-started={started} data-finished={finished}>{status}</span>}
      </header>
      {blockedMessage && <p>{blockedMessage}</p>}
      {blockedMessage && !adminPreview && (
        <button type="button" disabled className={styles.workTimeAction}>Почати роботу</button>
      )}
      {!blockedMessage && !loaded && <p role="status">Завантажуємо час роботи…</p>}
      {started && !finished && <ElapsedWorkTime startedAt={entry.started_at} />}
      {entry && <WorkTimeDetails entry={entry} day={day} />}
      {started && <p>Ваш час і звіт зберігаються окремо. Завершення не закриває роботу для колег.</p>}
      {!blockedMessage && loaded && editable && !entry && !error && <p>Почніть, коли беретеся до завдання. Ми зафіксуємо час для звіту.</p>}
      {!blockedMessage && loaded && editable && !error && (!finished || onReport) && (
        <button type="button" className={styles.workTimeAction}
          aria-controls={finished ? "worker-task-daily-report" : undefined}
          data-finish={started && !finished} aria-busy={pending} disabled={pending} onClick={finished ? onReport : record}>
          {pending ? "Зберігаємо…" : finished ? "Перейти до щоденного звіту" :
            started ? "Завершити мою роботу" : "Почати роботу"}
        </button>
      )}
      {error && <div role="alert" className={styles.workTimeError}>
        {error}{" "}
        <button type="button" onClick={() => {
          setError("");
          setLoaded(false);
          setRetry(value => value + 1);
        }}>Оновити</button>
      </div>}
    </section>
  );
}
