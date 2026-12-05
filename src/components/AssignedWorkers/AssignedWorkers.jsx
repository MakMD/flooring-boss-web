import { readCalendarPages } from "../../utils/calendarPagination.js";
import { assignmentPanelRows } from "../../utils/workAssignments.js";
import { readWithCustomWorkName, workDisplayName } from "../../utils/workDetails.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { FaUsers, FaSyncAlt, FaTimes, FaChevronLeft, FaChevronRight } from "react-icons/fa";
import { Link } from "react-router-dom";
import { supabase } from "../../supabaseClient";
import { assignmentOverview, assignmentWindow } from "../../utils/activeAssignments";
import styles from "./AssignedWorkers.module.css";
import { AssignedWorkersContext } from "./AssignedWorkersContext";

const dateLabel = (date, locale, options) => new Intl.DateTimeFormat(locale, {
  ...options, timeZone: "UTC",
}).format(new Date(date + "T12:00:00Z"));

const assignmentStatus = {
  Assigned: "Призначено",
  "In Process": "В процесі",
  "Not Finished": "Не завершено",
};

export default function AssignedWorkers({ children, pathname }) {
  const calendarDrawer = pathname?.replace(/\/$/, "") === "/calendar";
  const [period, setPeriod] = useState(null);
  const start = calendarDrawer ? period?.start : null;
  const end = calendarDrawer ? period?.end : null;
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 1101px)").matches);
  const [expanded, setExpanded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const scope = calendarDrawer ? String(start) + "/" + String(end) : "today-and-tomorrow";
  const [result, setResult] = useState(null);
  const loading = result?.scope !== scope;
  const error = !loading && result.error;
  const dialog = useRef(null);
  const trigger = useRef(null);
  const closeButton = useRef(null);
  const request = useRef(0);
  const inFlight = useRef(false);
  const pendingRefresh = useRef(false);
  const refresh = useCallback(async () => {
    if (calendarDrawer && (!start || !end)) return;
    if (inFlight.current) { pendingRefresh.current = true; return; }
    inFlight.current = true;
    const id = ++request.current;
    setRefreshing(true);
    try {
      const rows = [];
      const crewEnabled = import.meta.env.VITE_ENABLE_CREW_ASSIGNMENTS === "true";
      const { today, tomorrow } = assignmentWindow();
      const fields = custom => `id, date, status, person_id, ${custom}people(name), work_type_templates(name), addresses!inner(id, address, date, status, is_deleted, work_order_number)`;
      if (crewEnabled) {
        const firstDay = calendarDrawer ? start : today;
        const lastDay = calendarDrawer ? end : tomorrow;
        const scheduleFields = custom => fields(custom) + ", work_assignments(person_id, start_date, end_date, status, people(name))";
        const [legacy, periods] = await Promise.all([
          readCalendarPages((from, to) => readWithCustomWorkName(supabase, custom => {
            const query = supabase.from("work_types").select(scheduleFields(custom))
              .not("person_id", "is", null).eq("addresses.is_deleted", false);
            return (calendarDrawer ? query.gte("date", firstDay).lte("date", lastDay)
              : query.or(`and(date.gte.${today},date.lte.${tomorrow}),date.is.null`))
              .order("id").range(from, to);
          })),
          readCalendarPages((from, to) => readWithCustomWorkName(supabase, custom => supabase.from("work_assignments")
            .select("id, work_types!inner(" + scheduleFields(custom) + ")")
            .eq("status", "active").lte("start_date", lastDay).gte("end_date", firstDay)
            .eq("work_types.addresses.is_deleted", false).order("id").range(from, to))),
        ]);
        rows.push(...assignmentPanelRows(legacy, periods, firstDay, lastDay, !calendarDrawer));
      } else {
        // Preserve the old query and its today/tomorrow fallback.
        for (let from = 0; ; from += 500) {
          const { data, error: fetchError } = await readWithCustomWorkName(supabase, custom => {
            let query = supabase.from("work_types").select(fields(custom)).not("person_id", "is", null);
            query = calendarDrawer ? query.gte("date", start).lte("date", end)
              : query.or(`and(date.gte.${today},date.lte.${tomorrow}),date.is.null`);
            return query.or("status.is.null,status.neq.Ready")
              .eq("addresses.is_deleted", false).order("id").range(from, from + 499);
          });
          if (id !== request.current) return;
          if (fetchError) throw fetchError;
          rows.push(...(data || []));
          if ((data || []).length < 500) break;
        }
      }
      if (id !== request.current) return;
      setResult({ scope, rows, now: new Date(), error: false });
    } catch {
      if (id === request.current) setResult({ scope, rows: [], now: new Date(), error: true });
    } finally {
      if (id === request.current) {
        inFlight.current = false;
        setRefreshing(false);
        if (pendingRefresh.current) {
          pendingRefresh.current = false;
          refresh();
        }
      }
    }
  }, [calendarDrawer, scope, start, end]);

  useEffect(() => {
    setExpanded(false);
    dialog.current?.close();
  }, [pathname]);

  useEffect(() => {
    const channel = supabase
      .channel("active-worker-assignments")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "work_types" },
        refresh,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "addresses" },
        refresh,
      )
      .subscribe();
    const onVisible = () => {
      if (!document.hidden) refresh();
    };
    // Also refresh when Realtime is not enabled for these tables.
    const timer = window.setInterval(onVisible, 60000);
    window.addEventListener("focus", onVisible);
    window.addEventListener("assignments:refresh", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      request.current += 1;
      inFlight.current = false;
      pendingRefresh.current = false;
      clearInterval(timer);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("assignments:refresh", refresh);
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
    };
  }, [refresh]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1101px)");
    const onChange = () => {
      if (!calendarDrawer) {
        dialog.current?.close();
        setExpanded(false);
      }
      setDesktop(media.matches);
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [calendarDrawer]);

  const now = loading ? new Date() : result.now;
  const { today } = assignmentWindow(now);
  const { count, groups } = assignmentOverview(loading ? [] : result.rows, { start, end, now });
  const formatPeriodDate = date => dateLabel(date, "uk-UA", { day: "numeric", month: "long", year: "numeric" });
  const periodLabel = start ? (start === end ? formatPeriodDate(start) : formatPeriodDate(start) + " – " + formatPeriodDate(end)) : "…";
  const content = loading ? (
    <p className={styles.message} role="status">{calendarDrawer ? "Завантаження призначень…" : "Loading assignments…"}</p>
  ) : error ? (
    <div className={styles.message} role="alert">
      <p>{calendarDrawer ? "Не вдалося завантажити призначення." : "Unable to load assignments."}</p>
      <button className={styles.textButton} onClick={refresh}>{calendarDrawer ? "Повторити" : "Try again"}</button>
    </div>
  ) : count === 0 ? (
    <p className={styles.message}>{calendarDrawer ? "Немає активних призначень за вибраний період." : "No active assignments for today or tomorrow."}</p>
  ) : (
    <div className={styles.groups}>
      {groups.map(({ date, tasks: dayTasks }) => {
        const label = calendarDrawer
          ? dateLabel(date, "uk-UA", { weekday: "long" })
          : date === today ? "Today" : "Tomorrow";
        return (
          <section key={date} aria-label={`${label} assignments`}>
            <h3 className={styles.dayHeading}>
              <span>{label} <span className={styles.dayCount}>{dayTasks.length}</span></span>
              <time dateTime={date}>{dateLabel(date, calendarDrawer ? "uk-UA" : "en-CA", { day: "numeric", month: "short" })}</time>
            </h3>
            <ul className={styles.list}>
              {dayTasks.map((task) => (
                <li key={task.id} className={styles.task}>
                  <div className={styles.taskHeading}>
                    <strong>{task.people?.name || (calendarDrawer ? "Ім’я недоступне" : "Assigned worker")}</strong>
                    <span className={styles.status}>{calendarDrawer
                      ? assignmentStatus[task.status || "Assigned"] || task.status
                      : task.status || "Assigned"}</span>
                  </div>
                  <Link to={`/address/${task.addresses.id}`} onClick={() => dialog.current?.close()}>
                    {task.addresses.address}
                  </Link>
                  <span className={styles.workName}>{workDisplayName(task, "Work")}</span>
                  {task.addresses.work_order_number && <span className={styles.workName}>WO #{task.addresses.work_order_number}</span>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );

  const refreshButton = (
    <button className={styles.iconButton} onClick={refresh} disabled={refreshing}
      aria-label="Refresh assignments" title="Refresh assignments">
      <FaSyncAlt aria-hidden="true" className={refreshing ? styles.spinning : undefined} />
    </button>
  );

  const inlinePanel = desktop && !calendarDrawer;
  const triggerButton = <button ref={trigger} className={styles.toggleButton}
          aria-expanded={inlinePanel ? expanded : undefined}
          aria-controls={inlinePanel ? "assignments-panel" : "assignments-dialog"}
          aria-haspopup={inlinePanel ? undefined : "dialog"}
          onClick={() => {
            if (inlinePanel) setExpanded((value) => !value);
            else {
              dialog.current?.showModal();
              if (calendarDrawer) closeButton.current?.focus();
            }
            if (!inlinePanel || !expanded) refresh();
          }}>
          <FaUsers aria-hidden="true" />
          <span>{calendarDrawer ? "Виконавці" : "Assigned workers"}</span>
          {!loading && !error && <span title={calendarDrawer ? "Активні призначення" : undefined} aria-label={calendarDrawer ? `${count} активних призначень` : undefined} className={styles.count}>{count} {calendarDrawer ? "" : count === 1 ? "job" : "jobs"}</span>}
          {inlinePanel && (expanded ? <FaChevronLeft aria-hidden="true" /> : <FaChevronRight aria-hidden="true" />)}
        </button>;

  return (
    <AssignedWorkersContext.Provider value={calendarDrawer ? { button: triggerButton, setPeriod } : null}>
    <div className={`${styles.shell} ${inlinePanel && expanded ? styles.expanded : ""}`}>
      {!calendarDrawer && <div className={styles.toolbar}>
        {triggerButton}
        <span className={styles.period}>Today &amp; tomorrow · Calgary</span>
      </div>}

      {inlinePanel && expanded && (
        <aside id="assignments-panel" className={styles.panel} aria-label="Assigned workers"
          onKeyDown={(event) => {
            if (event.key === "Escape") { setExpanded(false); trigger.current?.focus(); }
          }}>
          <div className={styles.panelHeader}>
            <h2><FaUsers aria-hidden="true" /> Assigned workers</h2>
            {refreshButton}
            <button className={styles.iconButton} aria-label="Collapse assignments" onClick={() => {
              setExpanded(false);
              trigger.current?.focus();
            }}><FaTimes aria-hidden="true" /></button>
          </div>
          <p className={styles.caption}>Active jobs · Calgary time</p>
          {content}
        </aside>
      )}
      <div className={styles.page}>{children}</div>

      {!inlinePanel && <dialog id="assignments-dialog" ref={dialog} className={`${styles.dialog} ${calendarDrawer ? styles.calendarDrawer : ""}`}
        aria-labelledby="assignments-title" onClose={() => trigger.current?.focus({ preventScroll: true })}
        onKeyDown={(event) => {
          if (!calendarDrawer || event.key !== "Tab") return;
          const controls = [...event.currentTarget.querySelectorAll('button:not(:disabled), a[href], [tabindex="0"]')];
          const index = controls.indexOf(document.activeElement);
          if (index < 0 || (!event.shiftKey && index === controls.length - 1) || (event.shiftKey && index === 0)) {
            event.preventDefault();
            (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
          }
        }}
        onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }}>
        <div className={styles.panelHeader}>
          <h2 id="assignments-title"><FaUsers aria-hidden="true" /> {calendarDrawer ? "Виконавці" : "Assigned workers"}</h2>
          {refreshButton}
          <button ref={closeButton} autoFocus className={styles.iconButton} aria-label="Close assigned workers"
            onClick={() => dialog.current.close()}><FaTimes aria-hidden="true" /></button>
        </div>
        <p className={styles.caption}>{calendarDrawer ? `${periodLabel} · Calgary · за датою роботи` : "Today & tomorrow · Calgary time"}</p>
        {content}
      </dialog>}
    </div>
    </AssignedWorkersContext.Provider>
  );
}
