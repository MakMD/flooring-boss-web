import { useEffect, useId, useMemo, useRef, useState } from "react";
import { addDays, format } from "date-fns";
import { uk } from "date-fns/locale";
import { formatWorkerDate } from "../utils/workerDate";
import { FaCheck, FaChevronLeft, FaChevronRight, FaRegCalendar, FaRegCalendarAlt, FaSearch } from "react-icons/fa";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import CalendarDayRow from "./CalendarDayRow.jsx";
import { calendarAddress, calendarDate, calendarDays } from "../utils/calendarView.js";
import { calendarProjectStatus } from "../utils/calendarWork.js";
import { workerTaskOnDay } from "../utils/workAssignments.js";
import calendar from "../Pages/CalendarPage.module.css";
import styles from "./WorkerCalendar.module.css";

const completed = ({ status }) => status === "Ready" || status === "Completed";

function WorkerCalendarCard({ task, teammates, onOpen }) {
  const address = calendarAddress(task.address);
  const teamId = useId();
  const ready = completed(task);
  const status = task.status === "Assigned" ? "Призначено" : calendarProjectStatus(task.status);
  const statusStyle = ready ? calendar.statusReady :
    task.status === "Not Finished" ? calendar.statusUnfinished : calendar.statusProgress;
  return (
    <article className={`${calendar.card} ${styles.workerCard}`}
      data-work-state={ready ? "ready" : task.status === "Not Finished" ? "unfinished" : "assigned"}>
      <button type="button" className={`${calendar.cardLink} ${styles.cardButton}`}
        aria-label={task.task_name + ", " + task.address}
        aria-describedby={teammates?.length ? teamId : undefined} onClick={onOpen}>
        <strong className={`${calendar.cardAddress} ${styles.address}`}>{address.street}</strong>
        {address.city && <span className={calendar.city}>{address.city}</span>}
        <span className={`${calendar.workSummary} ${styles.workName}`}>{task.task_name}</span>
        {task.builder_name && <span className={calendar.cardMeta}>{task.builder_name}</span>}
        {teammates?.length > 0 && <span id={teamId} className={styles.crewNames}>Колеги: {teammates.join(", ")}</span>}
        <span className={`${calendar.cardFooter} ${styles.cardFooter}`}>
          <span className={`${calendar.status} ${statusStyle}`}>{ready && <FaCheck aria-hidden="true" />} {status}</span>
        </span>
      </button>
    </article>
  );
}

export default function WorkerCalendar({ date, today, tasks, loading, viewMode, onViewModeChange, teams, onDateChange, onOpenTask }) {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchId = useId();
  const searchInput = useRef(null);
  const searchToggle = useRef(null);
  const selectedDay = format(date, "yyyy-MM-dd");
  const days = useMemo(() => calendarDays(selectedDay, viewMode), [selectedDay, viewMode]);

  const available = useMemo(() => {
    const query = search.trim().toLowerCase();
    return tasks.filter(task =>
      (task.address || "").toLowerCase().includes(query) ||
      (task.task_name || "").toLowerCase().includes(query),
    );
  }, [tasks, search]);
  const scheduled = available.filter(task => days.some(day => workerTaskOnDay(task, day)));
  const finishedCount = scheduled.filter(completed).length;
  const shown = scheduled.filter(task => filter === "all" || completed(task) === (filter === "completed"));
  const dayLabel = formatWorkerDate(selectedDay);
  const firstDay = calendarDate(days[0]);
  const lastDay = calendarDate(days.at(-1));
  const sameMonth = firstDay.getMonth() === lastDay.getMonth();
  const period = viewMode === "day" ? dayLabel :
    format(firstDay, sameMonth ? "d" : "d MMMM", { locale: uk }) +
    "–" + formatWorkerDate(format(lastDay, "yyyy-MM-dd"));
  const changePeriod = (direction) => onDateChange(addDays(date, direction * (viewMode === "week" ? 7 : 1)));

  useEffect(() => {
    if (searchOpen) searchInput.current?.focus();
  }, [searchOpen]);

  const dayContents = (day, value) => {
    const key = format(value, "yyyy-MM-dd");
    const dayTasks = tasks.filter(task => workerTaskOnDay(task, key));
    return <div className={calendar.dateCell}>{day}
      {dayTasks.length > 0 && <span className={`${calendar.indicator} ${dayTasks.every(completed) ?
        calendar.indicatorGreen : calendar.indicatorRed}`} />}
    </div>;
  };

  return (
    <section className={styles.workerCalendar} aria-label="Мій календар">
      <div className={`${calendar.stickyControls} ${styles.controls}`}>
        <div className={`${calendar.navbar} ${styles.toolbar}`}>
          <div className={`${calendar.navGroup} ${styles.dateNavigation}`}>
            <button type="button" className={calendar.iconBtn}
              aria-label={viewMode === "week" ? "Попередній тиждень" : "Попередній день"}
              onClick={() => changePeriod(-1)}><FaChevronLeft /></button>
            <DatePicker selected={date} onChange={value => { if (value) onDateChange(value); }}
              locale={uk} renderDayContents={dayContents} calendarClassName={calendar.customCalendar}
              customInput={<button type="button" className={calendar.datePickerBtn}>{period}<FaRegCalendarAlt /></button>} />
            <button type="button" className={calendar.iconBtn}
              aria-label={viewMode === "week" ? "Наступний тиждень" : "Наступний день"}
              onClick={() => changePeriod(1)}><FaChevronRight /></button>
          </div>
          <div className={`${calendar.dateExtras} ${styles.todayAction}`}>
            <button type="button" className={calendar.textBtn}
              onClick={() => onDateChange(calendarDate(today))}>
              {viewMode === "week" ? "Поточний тиждень" : "Сьогодні"}
            </button>
          </div>
          <div className={`${calendar.summaryBadges} ${styles.summary}`} role="status">
            <span>Робіт: {loading ? "…" : shown.length}</span>
          </div>
          <div className={`${calendar.viewControls} ${styles.viewModes}`} role="group" aria-label="Період календаря">
            <button type="button" className={calendar.textBtn} aria-pressed={viewMode === "day"}
              onClick={() => onViewModeChange("day")}><FaRegCalendar /> День</button>
            <button type="button" className={calendar.textBtn} aria-pressed={viewMode === "week"}
              onClick={() => onViewModeChange("week")}><FaRegCalendarAlt /> Тиждень</button>
          </div>
          <div className={`${calendar.filterBar} ${styles.filters}`}>
            <button type="button" ref={searchToggle} className={`${calendar.searchToggle} ${styles.searchButton}`}
              aria-expanded={searchOpen} aria-controls={searchId}
              onClick={() => setSearchOpen(value => !value)}>
              <FaSearch /><span>Пошук</span>
              {search.trim() && <span title={search} className={calendar.searchActive} aria-label="Пошук застосовано">●</span>}
            </button>
            <div className={`${calendar.projectTabs} ${styles.statusFilters}`} role="group" aria-label="Статус роботи">
              {[
                ["all", "Усі", scheduled.length],
                ["active", "В роботі", scheduled.length - finishedCount],
                ["completed", "Завершені", finishedCount],
              ].map(([key, label, count]) => (
                <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
                  {label} ({count})
                </button>
              ))}
            </div>
            <div id={searchId} className={styles.searchField} hidden={!searchOpen}>
              <FaSearch aria-hidden="true" />
              <input ref={searchInput} aria-label="Пошук за адресою або роботою"
                placeholder="Адреса або робота…" value={search}
                onChange={event => setSearch(event.target.value)} onKeyDown={event => {
                  if (event.key !== "Escape") return;
                  setSearchOpen(false);
                  searchToggle.current?.focus();
                }} />
              {search && <button type="button" className={styles.clearSearch} aria-label="Очистити пошук"
                onClick={() => {
                  setSearch("");
                  searchInput.current?.focus();
                }}>×</button>}
            </div>
          </div>
        </div>
      </div>
      {loading ? <p className={calendar.loadingText}>Завантаження робіт…</p> :
        <div className={`${calendar.weekRows} ${styles.days}`} data-view={viewMode}>
          {days.map(day => {
            const items = shown.filter(task => workerTaskOnDay(task, day));
            return <CalendarDayRow key={day} dateKey={day} items={items}
              today={day === today} showAll={viewMode === "day"} stackOnMobile datePattern="EEEEEE, d MMM" itemLabel="роботи"
              summary={"Робіт: " + items.length} emptyText="Немає робіт на цю дату."
              renderItem={task => <WorkerCalendarCard key={task.id} task={task}
                teammates={teams.get(day + "/" + task.id)}
                onOpen={event => onOpenTask(task, day, event.currentTarget)} />} />;
          })}
        </div>}
    </section>
  );
}
