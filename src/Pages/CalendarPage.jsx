import { mergeCalendarProjects, readCalendarPages } from "../utils/calendarPagination.js";
import { createPortal } from "react-dom";
// src/Pages/CalendarPage.jsx
import { lazy, Suspense, useState, useEffect, useMemo, useCallback, useRef, useContext } from "react";
import { AssignedWorkersContext } from "../components/AssignedWorkers/AssignedWorkersContext";
import { needsMaterialPickup } from "../utils/servicePickup.js";
import CalendarPreview from "../components/CalendarPreview.jsx";
import { calendarWorkSummary, calendarProjectStatus, calendarWorkRows } from "../utils/calendarWork.js";
import { uk } from "date-fns/locale";
import { Link } from "react-router-dom";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import {
  format,
  addDays,
  subDays,
  startOfWeek,
  endOfWeek,
  addWeeks,
  subWeeks,
  startOfMonth,
  endOfMonth,
} from "date-fns";
import {
  FaChevronLeft,
  FaChevronRight,
  FaSyncAlt,
  FaRegCalendarAlt,
  FaRegCalendar,
  FaSearch,
  FaEye,
  FaBuilding,
  FaWrench,
  FaUser,
  FaCheck,
} from "react-icons/fa";
import { supabase } from "../supabaseClient";
import toast from "react-hot-toast";
import styles from "./CalendarPage.module.css";
import { calgaryToday, calendarDate, calendarDays, calendarWorkers, calendarProjectsOnDay, calendarSummary, calendarAddress, calendarUnassigned, filterCalendarEvents } from "../utils/calendarView.js";

const InlineAddressDetails = lazy(() => import("./AddressDetailsPage.jsx"));

const STORAGE_KEY = "calendar_state";
const EXPIRATION_TIME = 3 * 60 * 1000;

const CalendarPage = () => {
  const assignments = useContext(AssignedWorkersContext);
  const assignedWorkersButton = assignments?.button;
  const setAssignmentPeriod = assignments?.setPeriod;
  const [selectedDate, setSelectedDate] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Date.now() - parsed.timestamp < EXPIRATION_TIME) {
          const restored = parsed.dateKey ? calendarDate(parsed.dateKey) : new Date(parsed.selectedDate);
          if (Number.isFinite(restored.getTime())) return restored;
        }
      }
    } catch (e) {
      console.error("Помилка читання збереженої дати:", e);
    }
    return calgaryToday();
  });

  const [viewMode, setViewMode] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Date.now() - parsed.timestamp < EXPIRATION_TIME) {
          return parsed.viewMode === "day" ? "day" : "week";
        }
      }
    } catch {
      /* ignore */
    }
    return "week";
  });

  const [openAddress, setOpenAddress] = useState(null);
  const inlinePanel = useRef(null);
  const addressTrigger = useRef(null);
  const [projectTab, setProjectTab] = useState("Address");

  const [allEvents, setAllEvents] = useState([]); // ЗБЕРІГАЄМО ВСІ ПОДІЇ
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBuilder, setSelectedBuilder] = useState("All");
  const [selectedStore, setSelectedStore] = useState("All");
  const [selectedStatus, setSelectedStatus] = useState("All");
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInput = useRef(null);
  const searchToggle = useRef(null);
  useEffect(() => { if (searchOpen) searchInput.current?.focus(); }, [searchOpen]);
  const container = useRef(null);

  useEffect(() => {
    const header = document.querySelector("main")?.previousElementSibling;
    if (!header) return;
    const toolbar = container.current?.firstElementChild;
    const measure = () => {
      container.current?.style.setProperty("--calendar-header-height", `${header.getBoundingClientRect().height}px`);
      if (container.current && toolbar) {
        const top = container.current.getBoundingClientRect().top + window.scrollY + toolbar.getBoundingClientRect().height;
        container.current.style.setProperty("--calendar-content-top", `${top}px`);
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    if (toolbar) observer.observe(toolbar);
    measure();
    return () => observer.disconnect();
  }, []);

  const [calendarMonth, setCalendarMonth] = useState(selectedDate);
  const [monthEvents, setMonthEvents] = useState([]);

  const [loadError, setLoadError] = useState(false);
  const requestVersion = useRef(null);
  const weekStartsOn = 1;

  useEffect(() => {
    const stateToSave = {
      selectedDate: selectedDate.toISOString(),
      dateKey: format(selectedDate, "yyyy-MM-dd"),
      viewMode,
      timestamp: Date.now(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stateToSave));
  }, [selectedDate, viewMode]);

  const fetchEvents = useCallback(async ({ background = false } = {}) => {
    const request = Symbol("calendar-request");
    requestVersion.current = request;
    if (!background) {
      setLoading(true);
      setLoadError(false);
    }

    let startDate, endDate;
    if (viewMode === "day") {
      startDate = format(selectedDate, "yyyy-MM-dd");
      endDate = format(selectedDate, "yyyy-MM-dd");
    } else {
      startDate = format(
        startOfWeek(selectedDate, { weekStartsOn }),
        "yyyy-MM-dd",
      );
      endDate = format(endOfWeek(selectedDate, { weekStartsOn }), "yyyy-MM-dd");
    }

    // Завантажуємо ВСІ події, без фільтрації по типу проекту, щоб порахувати бейджі
    try {
    const crewEnabled = import.meta.env.VITE_ENABLE_CREW_ASSIGNMENTS === "true";
    const addressQuery = () => supabase.from("addresses")
      .select(crewEnabled
        ? "*, builders(name), stores(name), work_types(id, date, status, person_id, people(name), work_type_templates(name), work_assignments(person_id, start_date, end_date, status, people(name)))"
        : "*, builders(name), stores(name), work_types(id, date, status, person_id, people(name), work_type_templates(name))")
      .eq("is_deleted", false);
    const datedQuery = () => addressQuery().gte("date", startDate).lte("date", endDate)
      .order("date").order("service_time", { nullsFirst: false });
    let events;
    if (crewEnabled) {
      const [primary, assignments] = await Promise.all([
        readCalendarPages((from, to) => datedQuery().order("id").range(from, to)),
        readCalendarPages((from, to) => supabase.from("work_assignments")
          .select("id, work_types!inner(address_id)").eq("status", "active")
          .lte("start_date", endDate).gte("end_date", startDate).order("id").range(from, to)),
      ]);
      if (request !== requestVersion.current) return;
      const ids = assignments.map(row => String(row.work_types?.address_id ?? "")).filter(id => /^\d+$/.test(id));
      events = await mergeCalendarProjects(primary, ids, batch => readCalendarPages((from, to) =>
        addressQuery().in("id", batch).order("id").range(from, to)));
      events.sort((a, b) => (a.date || "").localeCompare(b.date || "") ||
        (a.service_time || "~").localeCompare(b.service_time || "~") ||
        String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
    } else {
      const { data, error } = await datedQuery();
      if (error) throw error;
      events = data || [];
    }
    if (request !== requestVersion.current) return;
    setAllEvents(events);
    setLoadError(false);
    } catch {
      if (request !== requestVersion.current) return;
      if (!background) {
        setAllEvents([]);
        setLoadError(true);
      }
      toast.error("Could not fetch calendar events.");
    } finally {
      if (request === requestVersion.current) setLoading(false);
    }
  }, [selectedDate, viewMode]);

  const refreshCurrentPeriod = useRef(null);
  useEffect(() => {
    refreshCurrentPeriod.current = () => fetchEvents({ background: true });
    return () => { refreshCurrentPeriod.current = null; };
  }, [fetchEvents]);

  useEffect(() => {
    fetchEvents();
    return () => { requestVersion.current = null; };
  }, [fetchEvents]);

  useEffect(() => {
    const fetchMonthEvents = async () => {
      const start = format(startOfMonth(calendarMonth), "yyyy-MM-dd");
      const end = format(endOfMonth(calendarMonth), "yyyy-MM-dd");

      const { data, error } = await supabase
        .from("addresses")
        .select("date, status")
        .eq("is_deleted", false)
        .eq("project_type", projectTab)
        .gte("date", start)
        .lte("date", end);

      if (!error && data) {
        setMonthEvents(data);
      }
    };
    fetchMonthEvents();
  }, [calendarMonth, projectTab]);

  const getDayStatus = useCallback(
    (date) => {
      if (!monthEvents || monthEvents.length === 0) return null;

      const formattedDate = format(date, "yyyy-MM-dd");
      const jobsOnDay = monthEvents.filter((job) => job.date === formattedDate);

      if (jobsOnDay.length === 0) return null;

      const hasUnfinished = jobsOnDay.some(
        (job) => job.status !== "Ready" && job.status !== "Completed",
      );

      return hasUnfinished ? "red" : "green";
    },
    [monthEvents],
  );

  const renderDayContents = useCallback(
    (day, date) => {
      const status = getDayStatus(date);
      return (
        <div className={styles.dateCell}>
          <span>{day}</span>
          {status && (
            <div
              className={`${styles.indicator} ${
                status === "red" ? styles.indicatorRed : styles.indicatorGreen
              }`}
            />
          )}
        </div>
      );
    },
    [getDayStatus],
  );

  const handleNext = () => {
    const newDate =
      viewMode === "day" ? addDays(selectedDate, 1) : addWeeks(selectedDate, 1);
    setSelectedDate(newDate);
    setCalendarMonth(newDate);
  };

  const handlePrev = () => {
    const newDate =
      viewMode === "day" ? subDays(selectedDate, 1) : subWeeks(selectedDate, 1);
    setSelectedDate(newDate);
    setCalendarMonth(newDate);
  };

  const dateKey = format(selectedDate, "yyyy-MM-dd");
  const datesToRender = useMemo(() => calendarDays(dateKey, viewMode), [dateKey, viewMode]);
  const filteredEvents = useMemo(() => filterCalendarEvents(allEvents, {
    projectTab, searchQuery, selectedBuilder, selectedStore, selectedStatus, onlyUnassigned, days: datesToRender,
  }), [allEvents, projectTab, searchQuery, selectedBuilder, selectedStore, selectedStatus, onlyUnassigned, datesToRender]);

  const uniqueBuilders = useMemo(
    () =>
      [
        "All",
        ...new Set(
          allEvents
            .filter((e) => e.project_type === projectTab)
            .map((e) => e.builders?.name)
            .filter(Boolean),
        ),
      ].sort(),
    [allEvents, projectTab],
  );

  const uniqueStores = useMemo(
    () =>
      [
        "All",
        ...new Set(
          allEvents
            .filter((e) => e.project_type === projectTab)
            .map((e) => e.stores?.name)
            .filter(Boolean),
        ),
      ].sort(),
    [allEvents, projectTab],
  );

  const uniqueStatuses = useMemo(
    () =>
      [
        "All",
        ...new Set(
          allEvents
            .filter((e) => e.project_type === projectTab)
            .map((e) => e.status)
            .filter(Boolean),
        ),
      ].sort(),
    [allEvents, projectTab],
  );


  useEffect(() => {
    setAssignmentPeriod?.({ start: datesToRender[0], end: datesToRender.at(-1) });
  }, [datesToRender, setAssignmentPeriod]);
  const inlineAddress = viewMode === "day" && openAddress?.day === dateKey
    ? allEvents.find(event => event.id === openAddress.id && event.project_type === projectTab)
    : null;
  const activeAddressId = inlineAddress?.id;
  useEffect(() => { setOpenAddress(null); }, [dateKey, viewMode, projectTab]);
  useEffect(() => {
    if (activeAddressId == null) return;
    inlinePanel.current?.focus({ preventScroll: true });
  }, [activeAddressId]);
  const openInlineAddress = (id, trigger, workId) => {
    if (trigger && !trigger.closest("dialog")) addressTrigger.current = trigger;
    setOpenAddress({ id, day: dateKey, workId });
  };
  const closeInlineAddress = () => {
    setOpenAddress(null);
    addressTrigger.current?.focus({ preventScroll: true });
  };
  const inlineIndex = filteredEvents.findIndex(event => event.id === activeAddressId);
  const previousAddress = inlineIndex > 0 ? filteredEvents[inlineIndex - 1] : null;
  const nextAddress = inlineIndex >= 0 ? filteredEvents[inlineIndex + 1] : null;
  const summary = calendarSummary(filteredEvents, datesToRender);
  const todayKey = format(calgaryToday(), "yyyy-MM-dd");
  const addressCount = allEvents.filter((event) => event.project_type === "Address").length;
  const serviceCount = allEvents.filter((event) => event.project_type === "Service").length;
  const goToCurrentWeek = () => {
    const today = calgaryToday();
    setSelectedDate(today);
    setCalendarMonth(today);
    setViewMode("week");
  };
  const firstDay = calendarDate(datesToRender[0]);
  const lastDay = calendarDate(datesToRender.at(-1));
  const headerText = viewMode === "day" ? format(selectedDate, "d MMMM yyyy", { locale: uk })
    : `${format(firstDay, format(firstDay, "yyyy-MM") === format(lastDay, "yyyy-MM") ? "d" : "d MMMM", { locale: uk })}–${format(lastDay, "d MMMM yyyy", { locale: uk })}`;

  const activeFilters = [selectedBuilder, selectedStore, selectedStatus].filter(value => value !== "All").length;
  return <section ref={container} className={styles.calendarContainer} aria-label="Calendar">
    <div className={styles.stickyControls}>
    <div className={styles.navbar}>
      <div className={styles.navGroup}>
        <button type="button" onClick={handlePrev} className={styles.iconBtn} aria-label={viewMode === "week" ? "Previous week" : "Previous day"}><FaChevronLeft /></button>
        <DatePicker selected={selectedDate} onChange={(date) => { if (date) { setSelectedDate(date); setCalendarMonth(date); } }}
          onMonthChange={setCalendarMonth} calendarStartDay={1}
          customInput={<button type="button" className={styles.datePickerBtn}>{headerText}<FaRegCalendarAlt /></button>}
          renderDayContents={renderDayContents} calendarClassName={styles.customCalendar} />
        <button type="button" onClick={handleNext} className={styles.iconBtn} aria-label={viewMode === "week" ? "Next week" : "Next day"}><FaChevronRight /></button>
      </div><div className={styles.dateExtras}>
        <button type="button" className={styles.textBtn} onClick={goToCurrentWeek}>Поточний тиждень</button>
        <button type="button" onClick={fetchEvents} disabled={loading} className={styles.iconBtn} aria-label="Refresh calendar"><FaSyncAlt /></button>
      </div>
      <div className={styles.summaryBadges} role="status" title="Кількість проєктів за поточними фільтрами">
        {loading ? "Завантаження…" : loadError ? "Календар недоступний" : <>
          <span>{summary.total} проєктів</span>
          <span className={styles.summaryUnassigned}>{summary.unassigned} непризначених</span>
        </>}
      </div>
      <div className={styles.viewControls}>
        <button type="button" aria-pressed={viewMode === "day"} onClick={() => setViewMode("day")} className={styles.textBtn}><FaRegCalendar /> День</button>
        <button type="button" aria-pressed={viewMode === "week"} onClick={() => setViewMode("week")} className={styles.textBtn}><FaRegCalendarAlt /> Тиждень</button>
      </div>
    <div className={`${styles.filterBar} ${filtersOpen ? styles.mobileFiltersOpen : ""}`}>
      <button ref={searchToggle} type="button" className={styles.searchToggle} aria-label="Пошук" aria-expanded={searchOpen} aria-controls="calendar-search" onClick={() => { setSearchOpen(value => !value); setFiltersOpen(false); }}><FaSearch /><span>Пошук</span>{searchQuery && <span title={searchQuery} aria-label={`Пошук застосовано: ${searchQuery}`} className={styles.searchActive}>●</span>}</button>
      <label id="calendar-search" className={`${styles.searchContainer} ${searchOpen ? styles.searchOpen : ""}`}><FaSearch /><input ref={searchInput} onKeyDown={(event) => { if (event.key === "Escape") { setSearchOpen(false); searchToggle.current?.focus(); } }} aria-label="Пошук за адресою, WO, роботою або виконавцем" placeholder="Адреса, WO, робота, виконавець…" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} /></label>
      <button type="button" className={styles.expandButton} aria-pressed={onlyUnassigned} onClick={() => setOnlyUnassigned(value => !value)}>Лише непризначені</button>
      <button type="button" className={`${styles.expandButton} ${styles.filterToggle}`} aria-expanded={filtersOpen} aria-controls="calendar-filters" onClick={() => { setFiltersOpen(value => !value); setSearchOpen(false); }}>Фільтри ({activeFilters})</button>
      <div className={styles.workersControl}>{assignedWorkersButton}</div>
      <div id="calendar-filters" className={`${styles.extraFilters} ${filtersOpen ? styles.filtersOpen : ""}`}>
      <select aria-label="Builder filter" value={selectedBuilder} onChange={(event) => setSelectedBuilder(event.target.value)}>{uniqueBuilders.map((name) => <option key={name} value={name}>{name === "All" ? "All Builders" : name}</option>)}</select>
      <select aria-label="Store filter" value={selectedStore} onChange={(event) => setSelectedStore(event.target.value)}>{uniqueStores.map((name) => <option key={name} value={name}>{name === "All" ? "All Stores" : name}</option>)}</select>
      <select aria-label="Status filter" value={selectedStatus} onChange={(event) => setSelectedStatus(event.target.value)}>{uniqueStatuses.map((name) => <option key={name} value={name}>{name === "All" ? "All Statuses" : name}</option>)}</select>
      </div>
      <div className={styles.projectTabs}>
        <button type="button" disabled={loading || loadError || !filteredEvents.length}
          onClick={() => window.print()}>Друк</button>
        <button type="button" aria-pressed={projectTab === "Address"} onClick={() => setProjectTab("Address")}><FaBuilding /> Адреси ({loading ? "…" : addressCount})</button>
        <button type="button" aria-pressed={projectTab === "Service"} onClick={() => setProjectTab("Service")}><FaWrench /> Сервіси ({loading ? "…" : serviceCount})</button>
      </div>
    </div>
    </div>
    </div>
    {!loading && !loadError && <CalendarPrint events={filteredEvents} days={datesToRender}
      period={headerText} category={projectTab === "Service" ? "Сервіси" : "Адреси"} />}
    {loading ? <p className={styles.loadingText}>Loading schedule...</p> : loadError ? <div role="alert" className={styles.empty}>Не вдалося завантажити календар. <button type="button" onClick={fetchEvents}>Спробувати ще раз</button></div> :
      <div className={`${styles.weekRows} ${viewMode === "week" ? styles.fillWeek : ""}`}>{datesToRender.map((key) => <CalendarDay key={key} dateKey={key}
        events={calendarProjectsOnDay(filteredEvents, key)} today={key === todayKey}
        showAll={viewMode === "day"} openInline={viewMode === "day" ? openInlineAddress : null} activeId={activeAddressId} />)}</div>}
    {inlineAddress && <section ref={inlinePanel} tabIndex={-1} id="calendar-inline-address"
      className={styles.inlineAddress} aria-label="Відкрита адреса"
      onKeyDown={event => {
        if (event.key === "Escape" && !event.defaultPrevented) closeInlineAddress();
      }}>
      <nav className={styles.inlineNavigation} aria-label="Перемикання між адресами дня">
        <button type="button" disabled={!previousAddress} onClick={() => openInlineAddress(previousAddress.id)}>← Попередня адреса</button>
        <button type="button" disabled={!nextAddress} onClick={() => openInlineAddress(nextAddress.id)}>Наступна адреса →</button>
        <button type="button" onClick={closeInlineAddress}>Закрити</button>
      </nav>
      <Suspense fallback={<p role="status">Завантаження адреси…</p>}>
        <InlineAddressDetails key={inlineAddress.id} embeddedAddressId={inlineAddress.id}
          focusWorkId={openAddress.workId}
          onSaved={() => refreshCurrentPeriod.current?.()} />
      </Suspense>
    </section>}
  </section>;
};

function CalendarPrint({ events, days, period, category }) {
  return createPortal(
    <section className={styles.printSheet} aria-label="Календар для друку">
      <h1>Календар · {category}</h1>
      <p>{period} · Calgary · За поточними фільтрами</p>
      {days.map((day) => {
        const projects = calendarProjectsOnDay(events, day);
        if (!projects.length) return null;
        return (
          <section key={day}>
            <h2>Розклад · {day}</h2>
            {projects.map((event) => {
              const works = calendarWorkRows(event, day);
              return (
                <article key={event.id}>
                  <h3>{event.address || "Адреса не вказана"}</h3>
                  <p>WO {event.work_order_number || "—"} · {calendarProjectStatus(event.status)}</p>
                  {works.length ? (
                    <table>
                      <thead><tr><th scope="col">Робота</th><th scope="col">Дата роботи</th><th scope="col">Виконавець</th></tr></thead>
                      <tbody>{works.map((work, index) => (
                        <tr key={work.id ?? index}><td>{work.name}</td><td>{work.date || "—"}</td><td>{work.worker}</td></tr>
                      ))}</tbody>
                    </table>
                  ) : <p>Роботи відсутні або недоступні.</p>}
                </article>
              );
            })}
          </section>
        );
      })}
    </section>, document.body,
  );
}

const MOBILE_CAROUSEL = "(max-width: 767px)";

function CalendarDay({ dateKey, events, today, showAll, openInline, activeId }) {
  const grid = useRef(null);
  const [manuallyExpanded, setManuallyExpanded] = useState(false);
  const expanded = showAll || manuallyExpanded;
  const [preview, setPreview] = useState(null);
  const [position, setPosition] = useState({ first: 0, last: 0, current: 1, back: false, next: false });
  const eventIds = events.map(event => event.id).join(",");
  useEffect(() => {
    const element = grid.current;
    const measure = () => {
      const mobile = window.matchMedia(MOBILE_CAROUSEL).matches;
      const current = mobile ? Math.round(element.scrollLeft / Math.max(1, element.clientWidth)) + 1 : 1;
      const bounds = element.getBoundingClientRect();
      const visible = [...element.children].map((child, index) => ({ bounds: child.getBoundingClientRect(), index }))
        .filter(child => child.bounds.right > bounds.left + 2 && child.bounds.left < bounds.right - 2);
      setPosition({ first: visible.length ? visible[0].index + 1 : 0,
        last: visible.length ? visible.at(-1).index + 1 : 0,
        current,
        back: element.scrollLeft > 4,
        next: element.scrollLeft + element.clientWidth < element.scrollWidth - 4 });
    };
    element.scrollLeft = 0;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => { observer.disconnect(); element.removeEventListener("scroll", measure); };
  }, [eventIds]);
  const scrollCards = (direction) => {
    const element = grid.current;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
    if (window.matchMedia(MOBILE_CAROUSEL).matches) {
      const current = Math.round(element.scrollLeft / element.clientWidth);
      const target = Math.max(0, Math.min(element.children.length - 1, current + direction));
      element.scrollTo({ left: target * element.clientWidth, behavior });
      return;
    }
    element.scrollBy({ left: direction * element.clientWidth, behavior });
  };
  const date = calendarDate(dateKey);
  return <section className={`${styles.dayRow} ${today ? styles.today : ""}`} aria-label={format(date, "EEEE, MMM d, yyyy")}>
    <header className={styles.dayLabel}>
      <h2><time dateTime={dateKey}>{format(date, "EEEEEE, d", { locale: uk })}</time></h2>
      <span>{events.length} проєктів · {calendarSummary(events).unassigned} непризначених</span>{today && <small>Сьогодні</small>}
      {!expanded && events.length > 0 && <div className={`${styles.scrollControls} ${!position.back && !position.next ? styles.allVisible : ""}`}>
        <button type="button" aria-label={`Попередні проєкти ${dateKey}`} aria-controls={`calendar-${dateKey}`} disabled={!position.back} onClick={() => scrollCards(-1)}><FaChevronLeft /></button>
        <span className={styles.desktopCardRange} aria-live="polite" aria-atomic="true">{position.first}–{position.last} / {events.length}</span>
        <span className={styles.mobileCardPosition} aria-live="polite" aria-atomic="true">{position.current} / {events.length}</span>
        <button type="button" aria-label={`Наступні проєкти ${dateKey}`} aria-controls={`calendar-${dateKey}`} disabled={!position.next} onClick={() => scrollCards(1)}><FaChevronRight /></button>
      </div>}
      {!showAll && events.length > 1 && <button type="button" className={styles.expandDay} aria-expanded={expanded}
        aria-controls={"calendar-" + dateKey} onClick={() => setManuallyExpanded(value => !value)}>
        {expanded ? "Згорнути" : "Усі картки (" + events.length + ")"}
      </button>}
    </header>
    <div className={`${styles.dayBody} ${!expanded && position.next ? styles.hasMoreCards : ""}`}>
      <div ref={grid} id={`calendar-${dateKey}`} className={`${styles.cardsGrid} ${expanded ? styles.expandedCards : ""} ${!position.back && !position.next ? styles.allVisible : ""}`} tabIndex={events.length ? 0 : undefined}
        role="region" aria-label={`Проєкти ${dateKey}`} onKeyDown={(event) => {
          if (!expanded && event.target === event.currentTarget && ["ArrowLeft", "ArrowRight"].includes(event.key)) {
            event.preventDefault(); scrollCards(event.key === "ArrowLeft" ? -1 : 1);
          }
        }}>
        {events.map((event) => {
          const workers = calendarWorkers(event);
          // Only the address/project status marks the whole card complete.
          const ready = ["Ready", "Completed"].includes(event.status);
          const address = calendarAddress(event.address);
          const status = calendarProjectStatus(event.status);
          return <article key={event.id} className={`${styles.card} ${ready ? styles.ready : event.status === "In Process" ? styles.inProgress : ""}`}><Link className={styles.cardLink} title={event.address}
            aria-current={event.id === activeId ? "true" : undefined}
            onClick={openInline ? (click) => {
              if (click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return;
              click.preventDefault();
              openInline(event.id, click.currentTarget);
            } : undefined} to={`/address/${event.id}`}>
            <strong className={styles.cardAddress}>{address.street}</strong>
            {event.id === activeId && <span className={styles.openAddressLabel}>Відкрито</span>}
            {address.city && <span className={styles.city}>{address.city}</span>}
            <span className={styles.cardMeta}>WO #{event.work_order_number || "N/A"} · {event.builders?.name || "Unknown Builder"}</span>
            <span className={styles.store}>{event.stores?.name || "Unknown Store"}{event.project_type === "Service" && ` · Service${event.service_time ? ` · ${event.service_time}` : ""}`}</span>
            {event.project_type === "Service" && event.notes && <span className={styles.notes}>{event.notes}</span>}
            {calendarWorkSummary(event) && <span className={styles.workSummary}>{calendarWorkSummary(event)}</span>}
            <span className={styles.cardFooter}>
              {needsMaterialPickup(event) && <span className={`${styles.status} ${styles.pickupLabel}`}>Забрати матеріал</span>}
              <span className={styles.workers}>{workers.length ? workers.map((name, index) => <span key={index} className={styles.worker}><FaUser aria-hidden="true" /> {name}</span>)
                : calendarUnassigned(event) && <span className={styles.unassignedLabel}>Непризначено</span>}</span>
              <span title={event.status} className={`${styles.status} ${ready ? styles.statusReady : event.status === "Not Finished" ? styles.statusUnfinished : styles.statusProgress}`}>{ready && <FaCheck aria-hidden="true" />} {status}</span>
            </span>
          </Link><button type="button" className={styles.previewButton} aria-label="Швидкий перегляд" title="Швидкий перегляд"
            onClick={e => setPreview({ event, anchor: e.currentTarget })}><FaEye aria-hidden="true" /></button></article>;
        })}
      </div>
      {!expanded && position.next && <button type="button" className={styles.edgeNext} aria-label={`Гортати далі ${dateKey}`} onClick={() => scrollCards(1)}><FaChevronRight /></button>}
      {preview && <CalendarPreview event={preview.event} anchor={preview.anchor} onClose={() => setPreview(null)}
        onOpenInline={openInline ? (workId) => {
          openInline(preview.event.id, preview.anchor, workId);
          setPreview(null);
        } : undefined} />}
      {!events.length && <p className={styles.empty}>Немає проєктів за поточними фільтрами.</p>}
    </div>
  </section>;
}

export default CalendarPage;
