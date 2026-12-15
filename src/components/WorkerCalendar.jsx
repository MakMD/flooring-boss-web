import { useId, useMemo, useRef, useState } from "react";
import { addDays, format } from "date-fns";
import { uk } from "date-fns/locale";
import { FaClock, FaSearch, FaTimes, FaUsers } from "react-icons/fa";
import { FiChevronDown, FiChevronLeft, FiChevronRight, FiNavigation, FiSliders } from "react-icons/fi";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { calendarDate, calendarDays } from "../utils/calendarView";
import { calendarProjectStatus } from "../utils/calendarWork";
import { formatWorkerDate } from "../utils/workerDate";
import { workerServiceTimeOnDay, workerTaskOnDay } from "../utils/workAssignments";
import calendar from "../Pages/CalendarPage.module.css";
import styles from "./WorkerCalendar.module.css";

const plural = new Intl.PluralRules("uk");
const workLabel = { one: "робота", few: "роботи", many: "робіт" };
const completed = ({ status }) => status === "Ready" || status === "Completed";

function WorkerCalendarCard({ task, day, teammates, onOpen }) {
  const address = task.address?.trim();
  const teamId = useId();
  const state = completed(task) ? "ready" : task.status === "Not Finished" ? "unfinished" : "assigned";
  const status = task.status === "Assigned" ? "Призначено" : calendarProjectStatus(task.status);
  const serviceTime = workerServiceTimeOnDay(task, day)?.slice(0, 5);

  return (
    <li className={styles.card} data-work-state={state}>
      <button type="button" className={styles.cardButton}
        aria-label={task.task_name + ", " + (task.address || "Адресу не вказано")}
        aria-describedby={teammates?.length ? teamId : undefined}
        onClick={event => onOpen(task, day, event.currentTarget)}>
        <strong>{address || "Адресу не вказано"}</strong>
        <FiChevronRight className={styles.arrow} aria-hidden="true" />
        <span>{task.task_name}{Number(task.planned_sqft) > 0 &&
          <span title="Планова площа об’єкта"> · {Number(task.planned_sqft).toLocaleString("uk-UA")} ft²</span>}</span>
        {serviceTime && <span className={styles.cardMeta}>
          <time dateTime={task.service_time}><FaClock aria-hidden="true" /> {serviceTime}</time>
        </span>}
        {teammates?.length > 0 && <span id={teamId} className={styles.crewNames}>
          <FaUsers aria-hidden="true" /> {teammates.join(", ")}
        </span>}
        {state !== "assigned" && <span className={styles.status}>{status}</span>}
      </button>
      {address && <a className={styles.route} target="_blank" rel="noopener noreferrer"
        href={"https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(address)}
        aria-label={"Маршрут до " + address}><FiNavigation aria-hidden="true" />Маршрут</a>}
    </li>
  );
}

export default function WorkerCalendar({ date, today, tasks, loading, viewMode, onViewModeChange, teams, onDateChange, onOpenTask, notifications }) {
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const searchId = useId();
  const searchInput = useRef(null);
  const filterId = useId();
  const selectedDay = format(date, "yyyy-MM-dd");
  const week = useMemo(() => calendarDays(selectedDay), [selectedDay]);
  const isWeek = viewMode === "week";
  const query = search.trim().toLocaleLowerCase("uk");
  const hasFilters = Boolean(query || filter !== "all");
  const weekTasks = useMemo(() => {
    const matches = tasks.filter(task =>
      (filter === "all" || completed(task) === (filter === "completed")) &&
      (!query || [task.address, task.task_name, task.builder_name].some(value =>
        value?.toLocaleLowerCase("uk").includes(query))),
    );
    return new Map(week.map(day => [day, matches.filter(task => workerTaskOnDay(task, day))]));
  }, [tasks, filter, query, week]);
  const visibleDays = isWeek ? week.filter(day => weekTasks.get(day).length > 0) :
    weekTasks.get(selectedDay).length > 0 ? [selectedDay] : [];

  const firstDay = calendarDate(week[0]);
  const lastDay = calendarDate(week.at(-1));
  const sameMonth = firstDay.getMonth() === lastDay.getMonth();
  const period = isWeek ? format(firstDay, sameMonth ? "d" : "d MMMM", { locale: uk }) +
    "–" + formatWorkerDate(week.at(-1)) : formatWorkerDate(selectedDay);

  function chooseDay(day) {
    onDateChange(calendarDate(day));
    onViewModeChange("day");
  }

  function resetFilters() {
    setSearch("");
    setFilter("all");
    setExpanded(true);
    searchInput.current?.focus();
  }

  function renderDatePickerDay(day, value) {
    const key = format(value, "yyyy-MM-dd");
    return <span className={styles.pickerDay}>{day}
      {tasks.some(task => workerTaskOnDay(task, key)) && <span aria-hidden="true" />}
    </span>;
  }

  return (
    <section className={styles.workerCalendar} aria-label="Мій календар">
      <div className={styles.scheduleControls}>
        <div className={styles.toolbar}>
          <div className={styles.dateNavigation}>
            <button type="button" aria-label={isWeek ? "Попередній тиждень" : "Попередній день"}
              onClick={() => onDateChange(addDays(date, isWeek ? -7 : -1))}>
              <FiChevronLeft aria-hidden="true" />
            </button>
            <DatePicker selected={date} onChange={value => { if (value) onDateChange(value); }}
              locale={uk} renderDayContents={renderDatePickerDay} calendarClassName={calendar.customCalendar}
              customInput={<button type="button" className={styles.datePicker} aria-label={"Вибрати дату, " + period}>
                <span>{format(date, "LLLL yyyy", { locale: uk })}</span><FiChevronDown aria-hidden="true" />
              </button>} />
            <button type="button" className={styles.today} onClick={() => chooseDay(today)}>Сьогодні</button>
            <button type="button" aria-label={isWeek ? "Наступний тиждень" : "Наступний день"}
              onClick={() => onDateChange(addDays(date, isWeek ? 7 : 1))}>
              <FiChevronRight aria-hidden="true" />
            </button>
          </div>

        </div>

        <div className={styles.weekStrip} role="group" aria-label="Дні тижня">
          {week.map(day => {
            const value = calendarDate(day);
            const count = weekTasks.get(day).length;
            return <button type="button" key={day} onClick={() => chooseDay(day)}
              aria-pressed={!isWeek && day === selectedDay} aria-current={day === today ? "date" : undefined}
              aria-label={formatWorkerDate(day) + (loading ? "" : ", робіт " + count)}>
              <span className={styles.weekday}>{format(value, "EEEEEE", { locale: uk })}</span>
              <strong>{value.getDate()}</strong>
            </button>;
          })}
        </div>

        <div className={styles.periodActions}>
          <div className={styles.viewModes} role="group" aria-label="Вигляд календаря">
            <button type="button" aria-pressed={!isWeek} onClick={() => onViewModeChange("day")}>День</button>
            <button type="button" aria-pressed={isWeek} onClick={() => onViewModeChange("week")}>Тиждень</button>
          </div>
          <button className={styles.toggle} type="button" aria-label="Пошук та фільтри"
            aria-expanded={expanded} data-active={hasFilters} onClick={() => setExpanded(!expanded)}><FiSliders /></button>
          {notifications}
        </div>
        {expanded && <div className={styles.filters}>
          <div className={styles.search}>
            <label htmlFor={searchId} className={styles.visuallyHidden}>Пошук за адресою, роботою або білдером</label>
            <FaSearch aria-hidden="true" />
            <input ref={searchInput} id={searchId} type="search" placeholder="Адреса, робота або білдер" value={search}
              onChange={event => setSearch(event.target.value)} />
            {search && <button type="button" aria-label="Очистити пошук" onClick={() => {
              setSearch("");
              searchInput.current?.focus();
            }}>
              <FaTimes aria-hidden="true" />
            </button>}
          </div>
          <label htmlFor={filterId} className={styles.visuallyHidden}>Статус роботи</label>
          <select id={filterId} value={filter} onChange={event => setFilter(event.target.value)}>
            <option value="all">Усі роботи</option>
            <option value="active">Незавершені</option>
            <option value="completed">Завершені</option>
          </select>
        </div>}
      </div>

      <h1 className={styles.heading}>Мої роботи</h1>
      {loading ? <p className={styles.feedback} role="status">Завантаження робіт…</p> :
        visibleDays.length === 0 ? <div className={styles.feedback}>
          <p role="status">{hasFilters ? "За цими умовами робіт немає." :
            isWeek ? "На цей тиждень робіт немає." : "На цей день робіт немає."}</p>
          {hasFilters && <button type="button" onClick={resetFilters}>Скинути фільтри</button>}
        </div> :
        <div aria-label="Заплановані роботи">
          {visibleDays.map(day => (
            <section key={day} className={styles.dayGroup} data-today={day === today}>
              {isWeek && <header className={styles.dayHeader}>
                <h2><time dateTime={day}>{formatWorkerDate(day)}</time></h2>
                <span>{day === today ? "Сьогодні · " : ""}{weekTasks.get(day).length} {workLabel[plural.select(weekTasks.get(day).length)] ?? "робіт"}</span>
              </header>}
              <ul className={styles.cardList}>
                {weekTasks.get(day).map(task => <WorkerCalendarCard key={task.id} task={task} day={day}
                  teammates={teams.get(day + "/" + task.id)} onOpen={onOpenTask} />)}
              </ul>
            </section>
          ))}
        </div>}
    </section>
  );
}
