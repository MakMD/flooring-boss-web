import { useAuth } from "../contexts/AuthContext";
import { FiCalendar, FiUsers, FiSliders, FiChevronDown, FiRefreshCw, FiNavigation, FiPrinter } from "react-icons/fi";
import { mergeCalendarProjects, readCalendarPages } from "../utils/calendarPagination.js";
import { createPortal, flushSync } from "react-dom";
// src/Pages/CalendarPage.jsx
import { Fragment, lazy, Suspense, useState, useEffect, useMemo, useCallback, useRef } from "react";
import { needsMaterialPickup } from "../utils/servicePickup.js";
import { hasCrew } from "../utils/workAssignments.js";
import { readWithCustomWorkName } from "../utils/workDetails.js";
import CalendarPreview from "../components/CalendarPreview.jsx";
import CalendarDayRow from "../components/CalendarDayRow.jsx";
import CalendarVisitAttention from "../components/CalendarVisitAttention.jsx";
import { calendarDayPeople, calendarDayProjects, calendarWorkSummary, calendarPrintPersonName, calendarProjectStatus, calendarWorkRows, groupCalendarDayWorks, groupDayPeopleByAddress } from "../utils/calendarWork.js";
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
  FaChevronDown,
  FaSyncAlt,
  FaRegCalendarAlt,
  FaRegCalendar,
  FaSearch,
  FaEye,
  FaTrash,
  FaBuilding,
  FaWrench,
  FaUser,
  FaUserSlash,
  FaUsers,
  FaCheck,
} from "react-icons/fa";
import { supabase } from "../supabaseClient";
import toast from "react-hot-toast";
import styles from "./CalendarPage.module.css";
import { useAlbertaDay } from "../hooks/useAlbertaDay.js";
import { calgaryToday, calendarDate, calendarDays, calendarWorkers, calendarProjectsOnDay, calendarSummary, calendarAddress, calendarUnassigned, calendarFilterOptions, filterCalendarEvents, calendarOrderNumber, calendarOrderDate } from "../utils/calendarView.js";

const InlineAddressDetails = lazy(() => import("./AddressDetailsPage.jsx"));
const QuickWorkEditor = lazy(() => import("../components/WorkTypesManager/WorkTypesManager.jsx"));

const EXPIRATION_TIME = 3 * 60 * 1000;

// Preview, quick assignment and service context only. The full project is
// fetched by ID on open. Older deployments may lack optional service fields.
const calendarFields = [
  "id", "address", "date", "status", "project_type", "service_time", "notes", "work_order_number",
  "planned_sqft", "service_request_id", "source_address_id", "source_order_date", "source_work_order_number",
  "material_pickup_required",
].join(",");

async function readPeriodEvents(startDate, endDate, dayView, cancelled) {
  try {
    return await readEventRows(startDate, endDate, dayView, cancelled, calendarFields);
  } catch (error) {
    if (cancelled()) return [];
    if (["42703", "PGRST204"].includes(error?.code) &&
        /planned_sqft|service_request_id|source_address_id|source_order_date|source_work_order_number|material_pickup_required/.test(error.message ?? "")) {
      return readEventRows(startDate, endDate, dayView, cancelled, "*");
    }
    throw error;
  }
}

async function readEventRows(startDate, endDate, dayView, cancelled, fields) {
  const crewEnabled = import.meta.env.VITE_ENABLE_CREW_ASSIGNMENTS === "true";
  const addressQuery = custom => supabase.from("addresses")
    .select(`${fields}, builders(name), stores(name), work_types(id, date, status, person_id, ${custom}people(name), work_type_templates(name)${
      crewEnabled ? ", work_assignments(person_id, start_date, end_date, status, people(name))" : ""
    })`)
    .eq("is_deleted", false);
  const datedQuery = custom => addressQuery(custom).gte("date", startDate).lte("date", endDate)
    .order("date").order("service_time", { nullsFirst: false });
  let events;
  if (crewEnabled || dayView) {
    const [primary, assignments, datedWorks] = await Promise.all([
      readCalendarPages((from, to) => readWithCustomWorkName(supabase, custom =>
        datedQuery(custom).order("id").range(from, to))),
      crewEnabled ? readCalendarPages((from, to) => supabase.from("work_assignments")
        .select("id, work_types!inner(address_id)").eq("status", "active")
        .lte("start_date", endDate).gte("end_date", startDate).order("id").range(from, to)) : [],
      dayView ? readCalendarPages((from, to) => supabase.from("work_types")
        .select("id, address_id").eq("date", startDate).order("id").range(from, to)) : [],
    ]);
    if (cancelled()) return [];
    const ids = [...datedWorks.map(row => row.address_id), ...assignments.map(row => row.work_types?.address_id)]
      .map(id => String(id ?? "")).filter(id => /^\d+$/.test(id));
    events = await mergeCalendarProjects(primary, ids, batch => readCalendarPages((from, to) =>
      readWithCustomWorkName(supabase, custom => addressQuery(custom).in("id", batch).order("id").range(from, to))));
    events.sort((a, b) => (a.date || "").localeCompare(b.date || "") ||
      (a.service_time || "~").localeCompare(b.service_time || "~") ||
      String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
  } else {
    events = await readCalendarPages((from, to) => readWithCustomWorkName(supabase, custom =>
      datedQuery(custom).order("id").range(from, to)));
  }
  return events;
}

const CalendarPage = () => {
  const { user } = useAuth();
  const storageKey = user?.id ? "calendar_state:" + user.id : null;
  const [mobile, setMobile] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const calendarScroll = useRef(0);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const sync = () => {
      setMobile(media.matches);
      if (!media.matches) setPeopleOpen(false);
    };
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const [selectedDate, setSelectedDate] = useState(() => {
    try {
      const saved = storageKey && localStorage.getItem(storageKey);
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
      const saved = storageKey && localStorage.getItem(storageKey);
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
  const [deletingId, setDeletingId] = useState(null);
  const deletingAddress = useRef(false);
  const deleteCalendarAddress = async project => {
    if (deletingAddress.current || !window.confirm(`Видалити «${project.address}» з активних проєктів і календаря? Записи та файли залишаться збереженими.`)) return;
    deletingAddress.current = true;
    setDeletingId(project.id);
    try {
      const { data, error } = await supabase.from("addresses").update({ is_deleted: true })
        .eq("id", project.id).eq("is_deleted", false).select("id").single();
      if (error || !data) throw new Error("Не вдалося видалити адресу. Оновіть календар і спробуйте ще раз.");
      setAllEvents(events => events.filter(event => event.id !== project.id));
      setOpenAddress(current => current?.id === project.id ? null : current);
      setQuickAssignment(current => current?.event.id === project.id ? null : current);
      toast.success("Адресу прибрано з активних проєктів.");
      window.dispatchEvent(new Event("assignments:refresh"));
      refreshCurrentPeriod.current?.();
    } catch (error) {
      toast.error(error.message || "Не вдалося видалити адресу.");
    } finally {
      deletingAddress.current = false;
      setDeletingId(null);
    }
  };
  const [quickAssignment, setQuickAssignment] = useState(null);
  const inlinePanel = useRef(null);
  const addressTrigger = useRef(null);
  const [projectTab, setProjectTab] = useState("Address");
  const [dayPrintMode, setDayPrintMode] = useState("works");
  const [summaryPreviewOpen, setSummaryPreviewOpen] = useState(false);
  const [summaryCompact, setSummaryCompact] = useState(false);
  const summaryPreviewTrigger = useRef(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [dayJobsOpen, setDayJobsOpen] = useState(true);
  const dayView = viewMode === "day";
  const needsPeople = dayView || peopleOpen;
  const [people, setPeople] = useState(null);
  const [peopleError, setPeopleError] = useState(false);
  const [peopleRetry, setPeopleRetry] = useState(0);
  useEffect(() => {
    if (!needsPeople) return;
    let active = true;
    setPeople(null);
    setPeopleError(false);
    readCalendarPages((from, to) => supabase.from("people")
      .select("id, name").eq("status", "active").order("id").range(from, to))
      .then(rows => { if (active) setPeople(rows); })
      .catch(() => { if (active) setPeopleError(true); });
    return () => { active = false; };
  }, [needsPeople, peopleRetry]);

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
    const toolbar = container.current?.firstElementChild;
    const measure = () => {
      container.current?.style.setProperty("--calendar-header-height", `${header?.getBoundingClientRect().height ?? 0}px`);
      if (container.current && toolbar) {
        const top = container.current.getBoundingClientRect().top + window.scrollY + toolbar.getBoundingClientRect().height;
        container.current.style.setProperty("--calendar-content-top", `${top}px`);
        container.current.style.setProperty("--calendar-toolbar-height", `${toolbar.getBoundingClientRect().height}px`);
      }
    };
    const observer = new ResizeObserver(measure);
    if (header) observer.observe(header);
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
    try {
      if (storageKey) localStorage.setItem(storageKey, JSON.stringify(stateToSave));
    } catch { /* The calendar also works without device storage. */ }
  }, [selectedDate, viewMode, storageKey]);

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
    const events = await readPeriodEvents(startDate, endDate, dayView, () => request !== requestVersion.current);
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
  }, [dayView, selectedDate, viewMode]);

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
  const periodEvents = useMemo(() => dayView ? calendarDayProjects(allEvents, dateKey) : allEvents, [allEvents, dateKey, dayView]);
  const visibleEvents = useMemo(() => dayView && onlyUnassigned
    ? calendarDayProjects(periodEvents, dateKey, { onlyUnassigned: true }) : periodEvents,
  [dateKey, dayView, onlyUnassigned, periodEvents]);
  const filteredEvents = useMemo(() => filterCalendarEvents(visibleEvents, {
    projectTab, searchQuery, selectedBuilder, selectedStore, selectedStatus, onlyUnassigned, days: datesToRender,
  }), [visibleEvents, projectTab, searchQuery, selectedBuilder, selectedStore, selectedStatus, onlyUnassigned, datesToRender]);
  const dayGroups = useMemo(() => dayView ? groupCalendarDayWorks(filteredEvents) : [], [dayView, filteredEvents]);
  const dayPeople = useMemo(() => dayView && people ? calendarDayPeople(people, periodEvents) : null,
    [dayView, people, periodEvents]);
  const printPeople = useMemo(() => dayView && (summaryPreviewOpen || dayPrintMode === "combined") && people
    ? calendarDayPeople(people, filteredEvents) : null, [dayView, dayPrintMode, summaryPreviewOpen, people, filteredEvents]);

  const uniqueBuilders = useMemo(
    () => calendarFilterOptions(periodEvents, projectTab, selectedBuilder, event => event.builders?.name),
    [periodEvents, projectTab, selectedBuilder],
  );

  const uniqueStores = useMemo(
    () => calendarFilterOptions(periodEvents, projectTab, selectedStore, event => event.stores?.name),
    [periodEvents, projectTab, selectedStore],
  );

  const uniqueStatuses = useMemo(
    () => calendarFilterOptions(periodEvents, projectTab, selectedStatus, event => event.status),
    [periodEvents, projectTab, selectedStatus],
  );


  const panelDay = openAddress?.day ?? dateKey;
  const panelEvents = dayView ? filteredEvents : calendarProjectsOnDay(filteredEvents, panelDay);
  const inlineAddress = openAddress && datesToRender.includes(panelDay)
    ? allEvents.find(event => event.id === openAddress.id && (openAddress.fromAllocation || event.project_type === projectTab)) ?? openAddress.fallback
    : null;
  const activeAddressId = inlineAddress?.id;
  const inlineIndex = panelEvents.findIndex(event => event.id === activeAddressId);
  const underCard = openAddress?.mobile && inlineIndex >= 0;
  useEffect(() => { setOpenAddress(null); }, [dateKey, viewMode, projectTab]);
  useEffect(() => {
    if (activeAddressId == null || !inlinePanel.current) return;
    inlinePanel.current.focus({ preventScroll: true });
    if (openAddress.fromAllocation || underCard) inlinePanel.current.scrollIntoView({ block: "start" });
  }, [activeAddressId, openAddress, underCard]);
  const openInlineAddress = (id, trigger, workId, fromAllocation = false, day = dateKey, fallback) => {
    if (trigger && !trigger.closest("dialog")) addressTrigger.current = trigger;
    // Keep the editor mounted across rotations, even with unsaved changes.
    const mobile = window.matchMedia("(max-width: 767px)").matches;
    if (mobile) setDayJobsOpen(true);
    setOpenAddress({ id, day, workId, fromAllocation, mobile, fallback });
  };
  const closeInlineAddress = () => {
    const trigger = underCard
      ? inlinePanel.current?.previousElementSibling?.querySelector('a[aria-current="true"]') ?? addressTrigger.current
      : addressTrigger.current;
    setOpenAddress(null);
    if (underCard || trigger?.closest("#calendar-day-allocation")) {
      requestAnimationFrame(() => trigger?.focus());
    } else {
      trigger?.focus({ preventScroll: true });
    }
  };
  const previousAddress = inlineIndex > 0 ? panelEvents[inlineIndex - 1] : null;
  const nextAddress = inlineIndex >= 0 ? panelEvents[inlineIndex + 1] : null;
  const addressPanel = inlineAddress && <section ref={inlinePanel} tabIndex={-1} id="calendar-inline-address"
    className={styles.inlineAddress} aria-label="Відкрита адреса"
    onKeyDown={event => {
      if (event.key === "Escape" && !event.defaultPrevented) closeInlineAddress();
    }}>
    <nav className={styles.inlineNavigation} aria-label="Перемикання між адресами дня">
      <button type="button" disabled={!previousAddress} onClick={() => openInlineAddress(previousAddress.id, null, null, false, panelDay)}>← Попередня адреса</button>
      <button type="button" disabled={!nextAddress} onClick={() => openInlineAddress(nextAddress.id, null, null, false, panelDay)}>Наступна адреса →</button>
      <button type="button" onClick={closeInlineAddress}>Закрити</button>
    </nav>
    <Suspense fallback={<p role="status">Завантаження адреси…</p>}>
      <InlineAddressDetails key={inlineAddress.id} embeddedAddressId={inlineAddress.id}
        suggestedWorkDate={panelDay}
        focusWorkId={openAddress.workId}
        onSaved={() => refreshCurrentPeriod.current?.()} />
    </Suspense>
  </section>;
  const summary = calendarSummary(filteredEvents, datesToRender);
  const todayKey = useAlbertaDay();
  const addressCount = periodEvents.filter((event) => event.project_type === "Address").length;
  const serviceCount = periodEvents.filter((event) => event.project_type === "Service").length;
  const goToCurrentWeek = () => {
    const today = calgaryToday();
    setSelectedDate(today);
    setCalendarMonth(today);
    setViewMode("week");
  };
  const selectMobileDay = day => {
    const value = calendarDate(day);
    setSelectedDate(value);
    setCalendarMonth(value);
    setViewMode("day");
  };
  const firstDay = calendarDate(datesToRender[0]);
  const lastDay = calendarDate(datesToRender.at(-1));
  const headerText = viewMode === "day" ? format(selectedDate, "d MMMM yyyy", { locale: uk })
    : `${format(firstDay, format(firstDay, "yyyy-MM") === format(lastDay, "yyyy-MM") ? "d" : "d MMMM", { locale: uk })}–${format(lastDay, "d MMMM yyyy", { locale: uk })}`;

  const activeFilters = [selectedBuilder, selectedStore, selectedStatus].filter(value => value !== "All").length;
  const printFilters = [
    searchQuery.trim() && `Пошук «${searchQuery.trim()}»`,
    selectedBuilder !== "All" && `Забудовник — ${selectedBuilder}`,
    selectedStore !== "All" && `Магазин — ${selectedStore}`,
    selectedStatus !== "All" && `Статус — ${calendarProjectStatus(selectedStatus)}`,
    onlyUnassigned && "Лише непризначені",
  ].filter(Boolean);
  const category = projectTab === "Service" ? "Сервіси" : "Адреси";
  const summaryPrintData = { day: dateKey, projects: filteredEvents, people: printPeople, category, filters: printFilters, compact: summaryCompact };
  const printDay = mode => {
    flushSync(() => setDayPrintMode(mode));
    window.print();
  };
  return <section ref={container} className={styles.calendarContainer} aria-label="Calendar">
    <div className={styles.stickyControls}>
    <div className={styles.navbar}>
      <div className={styles.navGroup}>
        <button type="button" onClick={handlePrev} className={styles.iconBtn} aria-label={viewMode === "week" ? "Previous week" : "Previous day"}><FaChevronLeft /></button>
        <DatePicker selected={selectedDate} onChange={(date) => { if (date) { setSelectedDate(date); setCalendarMonth(date); } }}
          onMonthChange={setCalendarMonth} calendarStartDay={1}
          locale={uk}
          customInput={<button type="button" className={styles.datePickerBtn}>
            <span className={styles.fullPeriod}>{headerText}</span><FaRegCalendarAlt />
            <span className={styles.monthTitle}>{format(selectedDate, "LLLL yyyy", { locale: uk })}<FiChevronDown /></span>
          </button>}
          renderDayContents={renderDayContents} calendarClassName={styles.customCalendar} />
        <button type="button" className={styles.mobileToday} onClick={() => selectMobileDay(todayKey)}>Сьогодні</button>
        <button type="button" onClick={handleNext} className={styles.iconBtn} aria-label={viewMode === "week" ? "Next week" : "Next day"}><FaChevronRight /></button>
      </div>
      <div className={styles.mobileWeek} role="group" aria-label="Дні тижня">
        {calendarDays(dateKey).map(key => {
          const day = calendarDate(key);
          return <button type="button" key={key} onClick={() => selectMobileDay(key)}
            aria-label={format(day, "EEEE, d MMMM yyyy", { locale: uk })}
            aria-current={key === todayKey ? "date" : undefined} aria-pressed={key === dateKey}>
            <span>{format(day, "EEEEEE", { locale: uk })}</span>
            <strong>{day.getDate()}</strong>
          </button>;
        })}
      </div>
      <div className={styles.viewControls} role="group" aria-label="Період календаря">
        <button type="button" aria-pressed={viewMode === "day"} onClick={() => setViewMode("day")} className={styles.textBtn}><FaRegCalendar /> День</button>
        <button type="button" aria-pressed={viewMode === "week"} onClick={() => setViewMode("week")} className={styles.textBtn}><FaRegCalendarAlt /> Тиждень</button>
      </div>
      <div className={styles.dateExtras}>
        <button type="button" className={styles.textBtn} onClick={goToCurrentWeek}>Поточний тиждень</button>
        <button type="button" onClick={fetchEvents} disabled={loading} className={styles.iconBtn} aria-label="Refresh calendar"><FaSyncAlt className={styles.desktopRefresh} /><FiRefreshCw className={styles.mobileRefresh} /></button>
      </div>
      <div className={styles.summaryBadges} role="status" title="Кількість проєктів за поточними фільтрами">
        {loading ? "Завантаження…" : loadError ? "Календар недоступний" : <>
          <span>{summary.total} проєктів</span>
          <span className={styles.summaryUnassigned}>{summary.unassigned} непризначених</span>
        </>}
      </div>
    <div className={`${styles.filterBar} ${filtersOpen ? styles.mobileFiltersOpen : ""}`}>
      <button ref={searchToggle} type="button" className={styles.searchToggle} aria-label="Пошук" aria-expanded={searchOpen} aria-controls="calendar-search" onClick={() => { setSearchOpen(value => !value); setFiltersOpen(false); }}><FaSearch /><span>Пошук</span>{searchQuery && <span title={searchQuery} aria-label={`Пошук застосовано: ${searchQuery}`} className={styles.searchActive}>●</span>}</button>
      <label id="calendar-search" className={`${styles.searchContainer} ${searchOpen ? styles.searchOpen : ""}`}><FaSearch /><input ref={searchInput} onKeyDown={(event) => { if (event.key === "Escape") { setSearchOpen(false); searchToggle.current?.focus(); } }} aria-label="Пошук за адресою, WO, роботою або виконавцем" placeholder="Адреса, WO, робота, виконавець…" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} /></label>
      <button type="button" className={styles.expandButton} aria-pressed={onlyUnassigned} onClick={() => setOnlyUnassigned(value => !value)}>Лише непризначені</button>
      <button type="button" className={`${styles.expandButton} ${styles.filterToggle}`} aria-expanded={filtersOpen} aria-controls="calendar-filters" onClick={() => { setFiltersOpen(value => !value); setSearchOpen(false); }} aria-label={`Фільтри (${activeFilters})`}><FiSliders /><span>Фільтри ({activeFilters})</span>{activeFilters > 0 && <b>{activeFilters}</b>}</button>
      <div id="calendar-filters" className={`${styles.extraFilters} ${filtersOpen ? styles.filtersOpen : ""}`}>
      <select aria-label="Builder filter" value={selectedBuilder} onChange={(event) => setSelectedBuilder(event.target.value)}>{uniqueBuilders.map((name) => <option key={name} value={name}>{name === "All" ? "All Builders" : name}</option>)}</select>
      <select aria-label="Store filter" value={selectedStore} onChange={(event) => setSelectedStore(event.target.value)}>{uniqueStores.map((name) => <option key={name} value={name}>{name === "All" ? "All Stores" : name}</option>)}</select>
      <select aria-label="Status filter" value={selectedStatus} onChange={(event) => setSelectedStatus(event.target.value)}>{uniqueStatuses.map((name) => <option key={name} value={name}>{name === "All" ? "All Statuses" : name}</option>)}</select>
      </div>
      <div className={styles.projectTabs}>
        {!dayView && <button type="button" disabled={loading || loadError || !filteredEvents.length}
          onClick={() => window.print()}>Друк</button>}
        <button type="button" aria-pressed={projectTab === "Address"} onClick={() => setProjectTab("Address")}><FaBuilding /> Адреси ({loading ? "…" : addressCount})</button>
        <button type="button" aria-pressed={projectTab === "Service"} onClick={() => setProjectTab("Service")}><FaWrench /> Сервіси ({loading ? "…" : serviceCount})</button>
      </div>
    </div>
    </div>
    </div>
    {!loading && !loadError && (dayView
      ? dayPrintMode === "combined" && printPeople
        ? <DaySummaryPrint {...summaryPrintData} />
        : <DayDispatchPrint mode={dayPrintMode} day={dateKey} projects={filteredEvents} groups={dayGroups} category={category} filters={printFilters} />
      : <CalendarPrint events={filteredEvents} days={datesToRender} period={headerText} category={category} filters={printFilters} />)}
    {loading ? <p className={styles.loadingText}>Loading schedule...</p> : loadError ? <div role="alert" className={styles.empty}>Не вдалося завантажити календар. <button type="button" onClick={fetchEvents}>Спробувати ще раз</button></div> :
      dayView ? <section className={styles.dayJobs} aria-label="Роботи дня">
          <div className={styles.dayJobsHeader}>
            <h2><button type="button" className={`${styles.dayDisclosure} ${styles.dayJobsToggle}`}
              aria-expanded={dayJobsOpen} aria-controls="calendar-day-job-cards" onClick={() => setDayJobsOpen(value => !value)}>
              <FaRegCalendar aria-hidden="true" /> Роботи дня <FaChevronDown aria-hidden="true" />
            </button></h2>
            <div className={styles.dayJobsActions}>
              <a className={styles.dayAllocationJump} href="#calendar-day-allocation">До розподілу ↓</a>
              <button type="button" className={styles.printToggle} aria-label="Параметри друку"
                aria-expanded={printOpen} aria-controls="calendar-print-day" onClick={() => setPrintOpen(value => !value)}>
                <FiPrinter aria-hidden="true" />
              </button>
              <div id="calendar-print-day" className={styles.projectTabs} role="group" aria-label="Друк вибраного дня">
                <button type="button" disabled={!dayGroups.length} onClick={() => printDay("works")}>Друк робіт</button>
                <button type="button" disabled={!dayGroups.length} onClick={() => printDay("workers")}>Друк працівників</button>
                <button type="button" ref={summaryPreviewTrigger} className={styles.daySummaryButton} disabled={people === null}
                  onClick={() => setSummaryPreviewOpen(true)}>Роботи й працівники</button>
              </div>
            </div>
          </div>
          <div id="calendar-day-job-cards" hidden={!dayJobsOpen}>
            <CalendarDay key={dateKey} dateKey={dateKey} events={filteredEvents} today={dateKey === todayKey}
              showAll addressPanel={underCard ? addressPanel : null} openInline={openInlineAddress} activeId={activeAddressId} onQuickAssign={setQuickAssignment} onDelete={deleteCalendarAddress} deletingId={deletingId} />
          </div>
        </section> : <div className={`${styles.weekRows} ${styles.fillWeek}`}>{datesToRender.map(key => <CalendarDay key={key} dateKey={key}
        openInline={mobile ? (id, trigger, workId) => openInlineAddress(id, trigger, workId, false, key) : undefined}
        activeId={key === panelDay ? activeAddressId : undefined}
        addressPanel={key === panelDay && underCard ? addressPanel : null}
        events={calendarProjectsOnDay(filteredEvents, key)} today={key === todayKey} onQuickAssign={setQuickAssignment} onDelete={deleteCalendarAddress} deletingId={deletingId} />)}</div>}
    {dayView && !loading && !loadError && <CalendarVisitAttention key={dateKey} day={dateKey} projects={periodEvents} />}
    {dayView && !loading && !loadError && <section className={styles.dayAllocation}
      id="calendar-day-allocation" tabIndex={-1} aria-label="Розподіл робіт">
      <UnassignedDayWorks entries={dayGroups.find(group => group.id == null)?.entries ?? []} onOpen={openInlineAddress} />
      <DayPeopleOverview key={dateKey} people={dayPeople} error={peopleError}
        addressOpen={Boolean(inlineAddress)} onOpen={openInlineAddress} onRetry={() => setPeopleRetry(value => value + 1)} />
      {!underCard && addressPanel}
    </section>}
    {!dayView && !underCard && addressPanel}
    {peopleOpen && <div className={styles.mobilePeople}>
      <h2>{format(calendarDate(panelDay), "d MMMM yyyy", { locale: uk })}</h2>
      <MobileDayPeople day={panelDay} dayView={dayView} people={people} dayPeople={dayPeople}
        error={peopleError} onRetry={() => setPeopleRetry(value => value + 1)}
        onOpen={(id, trigger, workId, fromAllocation, _day, project) => {
          setPeopleOpen(false);
          openInlineAddress(id, trigger, workId, fromAllocation, panelDay, project);
        }} />
    </div>}
    <nav className={styles.mobileNav} aria-label="Розділи адміністратора">
      <button type="button" aria-pressed={!peopleOpen} onClick={() => {
        if (peopleOpen) {
          setPeopleOpen(false);
          requestAnimationFrame(() => window.scrollTo(0, calendarScroll.current));
        } else container.current?.scrollIntoView({ block: "start" });
      }}><FiCalendar />Календар</button>
      <button type="button" aria-pressed={peopleOpen} onClick={() => {
        if (!peopleOpen) calendarScroll.current = window.scrollY;
        setPeopleOpen(true);
      }}><FiUsers />Люди дня</button>
    </nav>
    {quickAssignment && <CalendarAssignmentDialog {...quickAssignment}
      onClose={() => setQuickAssignment(null)} onSaved={() => refreshCurrentPeriod.current?.()} />}
    {summaryPreviewOpen && printPeople && <DaySummaryPreview {...summaryPrintData}
      trigger={summaryPreviewTrigger} onCompactChange={setSummaryCompact}
      onClose={() => setSummaryPreviewOpen(false)} onPrint={() => printDay("combined")} />}
  </section>;
};

function MobileDayPeople({ day, dayView, people, dayPeople, error, onRetry, onOpen }) {
  const [projects, setProjects] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (dayView) return;
    let cancelled = false;
    setProjects(null);
    readPeriodEvents(day, day, true, () => cancelled)
      .then(rows => { if (!cancelled) setProjects(calendarDayProjects(rows, day)); })
      .catch(() => { if (!cancelled) setProjects(false); });
    return () => { cancelled = true; };
  }, [dayView, day, retry]);
  const rows = dayView ? dayPeople : people && projects ? calendarDayPeople(people, projects) : null;
  return <DayPeopleOverview people={rows} error={error || projects === false}
    onRetry={() => { onRetry(); setRetry(value => value + 1); }} onOpen={onOpen} />;
}

function DayPeopleOverview({ people, error, addressOpen, onOpen, onRetry }) {
  const [open, setOpen] = useState(true);
  useEffect(() => { if (addressOpen) setOpen(true); }, [addressOpen]);
  const [expandedPerson, setExpandedPerson] = useState(null);
  const groups = people && groupDayPeopleByAddress(people);

  return <aside className={styles.dayPeople} aria-label="Завантаження працівників">
    <h2>
      <button type="button" className={`${styles.dayDisclosure} ${styles.dayPeopleHeader}`}
        aria-label="Працівники дня" aria-expanded={open} aria-controls="calendar-day-people-list" onClick={() => setOpen(value => !value)}>
        <span className={styles.dayPeopleIcon}><FaUsers aria-hidden="true" /></span>
        <span>Працівники дня <span className={styles.dayPeopleScope}>Усі адреси й сервіси</span></span>
        <FaChevronDown aria-hidden="true" />
      </button>
    </h2>
    <div id="calendar-day-people-list" hidden={!open}>
      {error ? <p className={styles.dayPeopleMessage} role="alert">Не вдалося завантажити працівників. <button type="button" onClick={onRetry}>Повторити</button></p>
        : !groups ? <p className={styles.dayPeopleMessage} role="status">Завантаження…</p>
          : people.length === 0 ? <p className={styles.dayPeopleMessage}>У списку немає активних працівників.</p>
            : <div className={styles.dayPeopleList} role="region" aria-label="Працівники та кількість робіт" tabIndex={0}>
              {groups.map(group => <section className={styles.dayPeopleGroup} key={group.key}>
                <h3>{group.label} <span>{group.people.length}</span></h3>
                {group.people.length > 0 && <ul aria-label={group.label}>
                  {group.people.map(({ id, name, workCount, entries }) => {
                    const personName = name || "Ім’я недоступне";
                    const selection = JSON.stringify([group.key, id]);
                    const expanded = expandedPerson === selection;
                    const previewId = `calendar-person-works-${encodeURIComponent(selection)}`;
                    return <li className={styles.dayPeopleItem} key={id}>
                      {workCount > 0 ? <>
                        <button type="button" className={styles.dayPeopleToggle} aria-expanded={expanded}
                          aria-controls={previewId} onClick={() => setExpandedPerson(expanded ? null : selection)}>
                          <span>{personName}</span>
                          <span className={styles.dayPeopleCount}>Робіт: {workCount}</span>
                          <FaChevronDown className={styles.dayPeopleChevron} aria-hidden="true" />
                        </button>
                        <ul id={previewId} className={styles.dayPeoplePreview} hidden={!expanded} aria-label={`Роботи: ${personName}`}>
                          {expanded && entries.map(({ project, work }) => <li key={`${project.id}-${work.id}`}>
                            <Link to={`/address/${project.id}#work-date-${work.id}`}
                              onClick={click => {
                                if (click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return;
                                click.preventDefault();
                                onOpen(project.id, click.currentTarget, work.id, true, undefined, project);
                              }}>
                              <span><strong>{work.name}</strong><span>{project.address || "Адреса не вказана"}</span></span>
                              <FaChevronRight aria-hidden="true" />
                            </Link>
                          </li>)}
                        </ul>
                      </> : <div className={styles.dayPeopleRow}>
                        <span>{personName}</span>
                        <span className={styles.dayPeopleEmpty}>Немає робіт</span>
                      </div>}
                    </li>;
                  })}
                </ul>}
              </section>)}
            </div>}
    </div>
  </aside>;
}

function UnassignedDayWorks({ entries, onOpen }) {
  const [open, setOpen] = useState(true);
  const projects = new Map();
  for (const { project, work } of entries) {
    if (!projects.has(project.id)) projects.set(project.id, { project, works: [] });
    projects.get(project.id).works.push(work);
  }

  return <section aria-label="Непризначені роботи" className={styles.dayUnassigned}>
    <h2><button type="button" className={`${styles.dayDisclosure} ${styles.dayUnassignedHeader}`}
      aria-expanded={open} aria-controls="calendar-unassigned-job-list" onClick={() => setOpen(value => !value)}>
        <FaUserSlash aria-hidden="true" />
        <span>Непризначені роботи</span>
        <span className={styles.dayWorkerCount} aria-label={`Кількість робіт: ${entries.length}`}>{entries.length}</span>
        <FaChevronDown aria-hidden="true" />
    </button></h2>
    <div id="calendar-unassigned-job-list" hidden={!open}>
      {projects.size > 0 ? <div className={styles.dayUnassignedProjects}>
        {Array.from(projects.values(), ({ project, works }) => (
          <section className={styles.dayUnassignedProject} key={project.id} aria-labelledby={`calendar-unassigned-${project.id}`}>
            <div className={styles.dayUnassignedProjectHeading}>
              <h3 id={`calendar-unassigned-${project.id}`}>{project.address || "Адреса не вказана"}</h3>
              {calendarOrderNumber(project) && <span>WO {calendarOrderNumber(project)}</span>}
            </div>
            <ul>{works.map(work => <li key={work.id}>
              <button type="button" onClick={event => onOpen(project.id, event.currentTarget, work.id, true)}>
                <span>{work.name}</span><FaChevronRight aria-hidden="true" />
              </button>
            </li>)}</ul>
          </section>
        ))}
      </div> : <p>За поточними фільтрами непризначених робіт немає.</p>}
    </div>
  </section>;
}

function DaySummaryPreview({ trigger, onCompactChange, onClose, onPrint, ...summary }) {
  const dialog = useRef(null);
  const paper = useRef(null);
  const pageArea = useRef(null);
  const [overflows, setOverflows] = useState(null);
  const compact = summary.compact;

  useEffect(() => {
    const element = dialog.current;
    const opener = trigger.current;
    element.showModal();
    return () => {
      element.close();
      opener?.focus({ preventScroll: true });
    };
  }, [trigger]);
  useEffect(() => {
    const content = paper.current;
    const area = pageArea.current;
    const measure = () => setOverflows(content.getBoundingClientRect().height > area.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [compact]);

  return createPortal(<dialog ref={dialog} className={styles.summaryPreview} aria-labelledby="calendar-print-preview-title"
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className={styles.summaryPreviewControls}>
      <h2 id="calendar-print-preview-title">Попередній перегляд друку</h2>
      <div className={styles.summaryPreviewActions}>
        <label><input type="checkbox" checked={compact} onChange={event => onCompactChange(event.target.checked)} /> Компактно — 1 аркуш</label>
        <button type="button" className={styles.printPreviewButton} onClick={onPrint}>{overflows ? "Друкувати з перенесенням" : "Друкувати"}</button>
        <button type="button" className={styles.printPreviewClose} onClick={onClose} aria-label="Закрити">×</button>
      </div>
      <p role="status">{overflows === null ? "Розраховуємо розмір аркуша…" : overflows
        ? compact ? "Повний список потребує щонайменше двох аркушів. Друк продовжиться на наступному аркуші."
          : "Список не вміщується на один аркуш. Увімкніть компактний режим або друкуйте з перенесенням."
        : "Вміщується на один аркуш Letter за масштабу 100%."}</p>
    </header>
    <div className={styles.summaryPreviewScroll}>
      <div className={styles.summaryPreviewPage}>
        <div ref={pageArea} className={styles.summaryPageArea} aria-hidden="true" />
        <div ref={paper}><DaySummaryContent {...summary} /></div>
      </div>
    </div>
  </dialog>, document.body);
}

function DaySummaryPrint(summary) {
  return createPortal(<section className={`${styles.printSheet} ${styles.printDaySummary}`} aria-label="Спільний друк робіт і працівників">
    <DaySummaryContent {...summary} />
  </section>, document.body);
}

const ukrainianCount = new Intl.PluralRules("uk");
const printWorkCount = count => `${count} ${{ one: "робота", few: "роботи", many: "робіт" }[ukrainianCount.select(count)]}`;

function DaySummaryContent({ day, projects, people, category, filters, compact }) {
  const withWork = people.filter(person => person.workCount > 0);
  const withoutWork = people.filter(person => person.workCount === 0);
  const scheduled = projects.filter(project => project.dayWorks.length > 0);
  const withoutJobs = projects.filter(project => project.dayWorks.length === 0);
  return <div className={`${styles.printSummaryContent} ${compact ? styles.printSummaryCompact : ""}`}>
      <div className={styles.printSummaryColumns}>
        <section aria-label="Список робіт">
          <h2 className={styles.printSummarySectionHeading}>
            {category === "Сервіси" ? "Сервіси та роботи" : "Роботи та адреси"}
            <time className={styles.printSummaryDate} dateTime={day}>{format(calendarDate(day), "d MMMM yyyy", { locale: uk })}</time>
          </h2>
          {filters.length > 0 && <p className={styles.printFilters}>{filters.join(" · ")}</p>}
          {scheduled.length > 0 ? <ul className={styles.printProjects}>
            {scheduled.map(project => {
              const allUnassigned = project.dayWorks.every(work => !work.assignees.length);
              return <li key={project.id}>
                <div className={styles.printProjectHeading}>
                  <PrintProjectIdentity project={project} day={day} />
                  {allUnassigned && <span className={styles.printUnassignedBadge}>Без виконавця</span>}
                </div>
                <ul className={styles.printProjectWorks}>
                  {project.dayWorks.map(work => <li key={work.id}>
                    <span>{work.name}</span>
                    {!allUnassigned && <span className={styles.printWorkAssignee}>
                      {work.assignees.length ? work.assignees.map(person => calendarPrintPersonName(person.name)).join(", ") : "Без виконавця"}
                    </span>}
                  </li>)}
                </ul>
              </li>;
            })}
          </ul> : <p className={styles.printEmptyJobs}>За поточними фільтрами робіт немає.</p>}
          {withoutJobs.length > 0 && <section className={styles.printEmptyProjects}>
            <h3>{category === "Сервіси" ? "Сервіси без робіт" : "Адреси без робіт"} ({withoutJobs.length})</h3>
            <ul>{withoutJobs.map(project => <li key={project.id}><PrintProjectIdentity project={project} day={day} /></li>)}</ul>
          </section>}
        </section>
        <section aria-label="Список працівників">
          <h2 className={styles.printSummarySectionHeading}>Працівники</h2>
          <section className={`${styles.printStaffGroup} ${styles.printStaffAssignedGroup}`}>
            <h3>З роботами <span>{withWork.length}</span></h3>
            {withWork.length > 0 && <ul className={styles.printPeopleAssigned}>
              {withWork.map(person => <li key={person.id}>
                <span>{calendarPrintPersonName(person.name)}</span><span>{printWorkCount(person.workCount)}</span>
              </li>)}
            </ul>}
          </section>
          <section className={styles.printStaffGroup}>
            <h3>Без робіт <span>{withoutWork.length}</span></h3>
            {withoutWork.length > 0 && <ul className={styles.printPeopleUnassigned}>
              {withoutWork.map(person => <li key={person.id}>{calendarPrintPersonName(person.name)}</li>)}
            </ul>}
          </section>
        </section>
      </div>
    </div>;
}

function PrintProjectIdentity({ project, day }) {
  const orderDate = calendarOrderDate(project);
  return <>
    <strong>{project.address || "Адреса не вказана"}</strong>
    <div className={styles.printProjectMeta}>
      {calendarOrderNumber(project) && <span>WO {calendarOrderNumber(project)}</span>}
      {orderDate && orderDate !== day && <span>Ордер <time dateTime={orderDate}>{orderDate}</time></span>}
    </div>
  </>;
}

function DayDispatchPrint({ mode, day, projects, groups, category, filters }) {
  const byWorker = mode === "workers";
  return createPortal(<section className={styles.printSheet} aria-label="Календар для друку">
    <h1>{byWorker ? "Працівники" : "Роботи"} · {category}</h1>
    <p><time dateTime={day}>{day}</time> · Calgary</p>
    <p>{filters.length ? filters.join(" · ") : "Без додаткових фільтрів"}</p>
    {byWorker ? groups.map(({ id, name, entries }) => <section key={id ?? "unassigned"}>
      <h2>{name}</h2>
      <table>
        <thead><tr><th scope="col">Робота</th><th scope="col">Адреса</th><th scope="col">WO</th><th scope="col">Дата ордера</th></tr></thead>
        <tbody>{entries.map(({ project, work }) => <tr key={work.id}>
          <td>{work.name}</td><td>{project.address || "—"}</td><td>{calendarOrderNumber(project) || "—"}</td><td>{calendarOrderDate(project) || "—"}</td>
        </tr>)}</tbody>
      </table>
    </section>) : projects.filter(project => project.dayWorks.length).map(project => <article key={project.id}>
      <h2>{project.address || "Адреса не вказана"}</h2>
      <p>WO {calendarOrderNumber(project) || "—"} · Дата ордера <time dateTime={calendarOrderDate(project) || undefined}>{calendarOrderDate(project) || "—"}</time></p>
      <table>
        <thead><tr><th scope="col">Робота</th><th scope="col">Дата роботи</th><th scope="col">Виконавці</th></tr></thead>
        <tbody>{project.dayWorks.map(work => <tr key={work.id}>
          <td>{work.name}</td><td>{work.date}</td><td>{work.worker}</td>
        </tr>)}</tbody>
      </table>
    </article>)}
  </section>, document.body);
}

function CalendarPrint({ events, days, period, category, filters }) {
  return createPortal(
    <section className={styles.printSheet} aria-label="Календар для друку">
      <h1>Календар · {category}</h1>
      <p>{period} · Calgary</p>
      <p>{filters.length ? filters.join(" · ") : "Без додаткових фільтрів"}</p>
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
                  <p>WO {calendarOrderNumber(event) || "—"} · {calendarProjectStatus(event.status)}</p>
                  <p>Дата ордера <time dateTime={calendarOrderDate(event) || undefined}>{calendarOrderDate(event) || "—"}</time></p>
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

function CalendarAssignmentDialog({ event, anchor, workIds, onClose, onSaved }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => {
      element.close();
      if (anchor?.isConnected) anchor.focus({ preventScroll: true });
    };
  }, [anchor]);

  return createPortal(
    <dialog ref={dialog} className={styles.quickAssignmentDialog} aria-labelledby="calendar-quick-title"
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <header className={styles.quickAssignmentHeader}>
        <div><h2 id="calendar-quick-title">Призначити працівника</h2><p>{event.address}</p></div>
        <button type="button" className={styles.quickAssignmentClose} onClick={onClose} aria-label="Закрити">×</button>
      </header>
      <div className={styles.quickAssignmentBody}>
        <Suspense fallback={<p role="status">Завантаження робіт…</p>}>
          <QuickWorkEditor addressId={event.id} addressData={event} quickWorkIds={workIds} onSaved={onSaved} />
        </Suspense>
      </div>
    </dialog>, document.body,
  );
}

function CalendarDay({ dateKey, events, today, showAll, addressPanel, openInline, activeId, onQuickAssign, onDelete, deletingId }) {
  const [preview, setPreview] = useState(null);
  return (
    <CalendarDayRow dateKey={dateKey} items={events} today={today} showAll={showAll} stackOnMobile={!showAll} edgeNavigation={!showAll}
      summary={events.length + " проєктів · " + calendarSummary(events).unassigned + " непризначених"}
      renderItem={event => {
        const workers = calendarWorkers(event);
        // Only the address/project status marks the whole card complete.
        const ready = ["Ready", "Completed"].includes(event.status);
        const address = calendarAddress(event.address);
        const status = ready ? "Готово" : calendarProjectStatus(event.status);
        const unassigned = calendarUnassigned(event);
        const assignmentLabel = workers.length ? "Частково призначено" : "Непризначено";
        const workIds = unassigned ? (event.work_types ?? []).filter(work =>
          work.person_id == null && !hasCrew(work) && !["Ready", "Completed"].includes(work.status) &&
          (event.dayWorks ? event.dayWorks.some(row => row.id === work.id) : (work.date || event.date) === dateKey),
        ).map(work => work.id) : [];
        return <Fragment key={event.id}><article className={`${styles.card} ${styles.calendarProjectCard}`}
          data-assignment-status={ready ? "ready" : unassigned ? "unassigned" : "assigned"}><Link className={styles.cardLink} title={event.address}
          aria-current={event.id === activeId ? "true" : undefined}
          onClick={openInline ? (click) => {
            if (click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return;
            click.preventDefault();
            openInline(event.id, click.currentTarget);
          } : undefined} to={`/address/${event.id}`}>
          <strong className={styles.cardAddress}>{address.street}</strong>
          {event.id === activeId && <span className={styles.openAddressLabel}>Відкрито</span>}
          {address.city && <span className={styles.city}>{address.city}</span>}
          <span className={styles.cardMeta}>WO #{calendarOrderNumber(event) || "N/A"} · {event.builders?.name || "Unknown Builder"}</span>
          <span className={styles.store}>{event.stores?.name || "Unknown Store"}{event.project_type === "Service" && ` · Service${event.service_time ? ` · ${event.service_time.slice(0, 5)}` : ""}`}</span>
          {event.project_type === "Service" && event.notes && <span className={styles.notes}>{event.notes}</span>}
          {event.dayWorks ? <>
            <span className={styles.cardMeta}>Дата ордера {calendarOrderDate(event) || "—"}</span>
            {event.dayWorks.length > 0 && <span className={styles.dayCardWorks}>
              {event.dayWorks.map(work => <span key={work.id}>
                <strong>{work.name}</strong> <span>{work.worker}</span>
              </span>)}
            </span>}
          </> : calendarWorkSummary(event) && <span className={styles.workSummary}>{calendarWorkSummary(event)}</span>}
          <span className={styles.cardFooter}>
            {needsMaterialPickup(event) && <span className={`${styles.status} ${styles.pickupLabel}`}>Забрати матеріал</span>}
            {!event.dayWorks && workers.length > 0 && <span className={styles.workers}>{workers.map((name, index) =>
              <span key={index} className={styles.worker}><FaUser aria-hidden="true" /> {name}</span>)}</span>}
            <span title={event.status} className={`${styles.status} ${ready ? styles.statusReady : event.status === "Not Finished" ? styles.statusUnfinished : styles.statusProgress}`}>{ready && <FaCheck aria-hidden="true" />} {status}</span>
          </span>
        </Link>
          {event.address?.trim() && <a className={styles.mobileRoute} target="_blank" rel="noopener noreferrer"
            href={"https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(event.address.trim())}
            aria-label={"Маршрут до " + event.address}><FiNavigation aria-hidden="true" />Маршрут</a>}
          {unassigned && (workIds.length
            ? <button type="button" className={`${styles.unassignedLabel} ${styles.assignmentBadgeButton}`}
                aria-label={`${assignmentLabel} · ${event.address}. Вибрати працівника`}
                onClick={click => onQuickAssign({ event, anchor: click.currentTarget, workIds })}>{assignmentLabel}</button>
            : <span className={`${styles.unassignedLabel} ${styles.assignmentBadge}`}>{assignmentLabel}</span>)}
          <button type="button" className={styles.previewButton} aria-label={event.address ? `Швидкий перегляд: ${event.address}` : "Швидкий перегляд"} title="Швидкий перегляд"
          onClick={e => setPreview({ event, anchor: e.currentTarget })}><FaEye aria-hidden="true" /></button>
          {onDelete && <button type="button" className={styles.deleteAddressButton}
            aria-label={`Видалити адресу: ${event.address}`} title="Видалити адресу" disabled={deletingId != null}
            onClick={() => onDelete(event)}><FaTrash aria-hidden="true" /></button>}
        </article>
          {event.id === activeId && addressPanel}
        </Fragment>;
      }}
      overlay={preview && <CalendarPreview event={preview.event} anchor={preview.anchor} onClose={() => setPreview(null)}
        onOpenInline={openInline ? (workId) => {
          openInline(preview.event.id, preview.anchor, workId);
          setPreview(null);
        } : undefined} />}
    />
  );
}

export default CalendarPage;
