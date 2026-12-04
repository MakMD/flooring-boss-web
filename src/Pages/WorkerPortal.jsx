import { mergeWorkerSchedule, workerBuilderDetails, workerTaskOnDay } from "../utils/workAssignments.js";
import { calendarDays } from "../utils/calendarView.js";
import { readCalendarPages } from "../utils/calendarPagination.js";
import { fileName, isImageFile } from "../utils/filePresentation.js";
// src/Pages/WorkerPortal.jsx
import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "../supabaseClient";
import { useAuth } from "../contexts/AuthContext";
import { Navigate, useParams, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import PhotoUploader from "../components/PhotoUploader/PhotoUploader";
import WorkerDailyReport from "../components/WorkerDailyReport";
import WorkerCalendar from "../components/WorkerCalendar";
import WorkerReference, { BuilderInstructionContent } from "../components/WorkerReference";
import { StorageLink } from "../components/StorageMedia";
import { uk } from "date-fns/locale";
import { assignmentWindow } from "../utils/activeAssignments";
import {
  FaClipboardList,
  FaUser,
  FaBell,
  FaArrowLeft,
  FaCheckDouble,
  FaCopy,
  FaWrench,
  FaInfoCircle,
  FaBuilding,
  FaCalendarAlt,
  FaSave,
  FaFileAlt,
  FaFileImage,
  FaFilePdf,
  FaExternalLinkAlt,
  FaKey,
  FaToolbox,
} from "react-icons/fa";
import styles from "./WorkerPortal.module.css";
import {
  format,
  parseISO,
  differenceInHours,
} from "date-fns";

const dailyReportsEnabled = import.meta.env.VITE_ENABLE_WORKER_DAILY_REPORTS === "true";
const dailyReportPreview = import.meta.env.DEV && !dailyReportsEnabled;
const crewEnabled = import.meta.env.VITE_ENABLE_CREW_ASSIGNMENTS === "true";
const calendarTeamsEnabled = crewEnabled && import.meta.env.VITE_ENABLE_WORKER_CALENDAR_TEAMS === "true";
const builderFields = "builders(id, name, instructions, instruction_image_url)";
const emptyTeams = new Map();
const emptyProfile = { first_name: "", last_name: "", status: null, keys_notes: "", tools_notes: "" };
const workerToday = () => parseISO(assignmentWindow().today);

const WorkerPortal = () => {
  const { user, role, loading: authLoading } = useAuth();
  const { personId: adminViewPersonId } = useParams();
  const navigate = useNavigate();

  const isAdminView = role === "admin" && !!adminViewPersonId;

  const [targetPersonId, setTargetPersonId] = useState(null);
  const [targetAuthId, setTargetAuthId] = useState(null);
  const [targetName, setTargetName] = useState("");
  const [isTargetResolved, setIsTargetResolved] = useState(false);

  const [activeTab, setActiveTab] = useState("work");
  const [loading, setLoading] = useState(false);

  const [myTasks, setMyTasks] = useState([]);
  const taskRequest = useRef(0);
  const [selectedTask, setSelectedTask] = useState(null);
  const taskTrigger = useRef(null);
  const taskBackButton = useRef(null);
  const [calendarDate, setCalendarDate] = useState(workerToday);
  const [calendarView, setCalendarView] = useState("week");
  const selectedDay = format(calendarDate, "yyyy-MM-dd");
  const visibleDays = calendarDays(selectedDay, calendarView);
  const firstDay = visibleDays[0];
  const lastDay = visibleDays.at(-1);
  const [teamResult, setTeamResult] = useState(null);
  const teamKey = [user?.id, targetPersonId, firstDay, lastDay].join("/");
  const teams = teamResult?.key === teamKey ? teamResult.names : emptyTeams;

  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [formData, setFormData] = useState({
    workerStatus: "Ready",
    notes: "",
    photosBefore: [],
    photosAfter: [],
  });

  const [adminNote, setAdminNote] = useState("");

  const [profile, setProfile] = useState(emptyProfile);
  const [documents, setDocuments] = useState(null);
  const [documentsError, setDocumentsError] = useState(false);

  const accountName = [profile.first_name, profile.last_name].map(part => part?.trim()).filter(Boolean).join(" ");
  const profileName = accountName && accountName !== "Працівник" ? accountName : targetName?.trim() || "Працівник";
  const profileInitials = profileName.split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join("").toLocaleUpperCase("uk");
  const isReportApproved = selectedTask?.status === "Ready";
  const taskIsOpen = Boolean(selectedTask);
  const hasBuilderInstructions = Boolean(selectedTask?.builder_instructions?.trim() || selectedTask?.builder_instruction_image_url);
  const teamForTask = selectedTask ? teams.get(selectedDay + "/" + selectedTask.id) : null;
  const addressJobs = selectedTask?.address_id == null ? [] : myTasks.filter(task =>
    task.address_id === selectedTask.address_id && workerTaskOnDay(task, selectedDay));

  useEffect(() => {
    if (!calendarTeamsEnabled || !user?.id || !targetPersonId || activeTab !== "work") return;
    let cancelled = false;
    readCalendarPages((from, to) => supabase.rpc("get_worker_calendar_teams", {
      target_person: targetPersonId, period_start: firstDay, period_end: lastDay,
    }).order("work_day").order("work_type_id").range(from, to)).then(data => {
      if (!cancelled) setTeamResult({
        key: teamKey,
        names: new Map(data.map(row => [row.work_day + "/" + row.work_type_id, row.teammates])),
      });
    }).catch(() => {
      if (!cancelled) {
        setTeamResult(null);
        toast.error("Не вдалося завантажити колег у календарі.");
      }
    });
    return () => { cancelled = true; };
  }, [activeTab, firstDay, lastDay, targetPersonId, teamKey, user?.id]);

  const canEditReport = (reportDate) => {
    if (!reportDate) return false;
    const hoursDiff = differenceInHours(new Date(), parseISO(reportDate));
    return hoursDiff < 5;
  };

  // --- ЗБЕРЕЖЕННЯ ЧЕРНЕТОК (LOCALSTORAGE) ---
  useEffect(() => {
    if (selectedTask && !isReportApproved && targetAuthId) {
      const draftKey = `draft_${targetAuthId}_${selectedTask.id}`;
      if (formData.photosBefore.length > 0 || formData.photosAfter.length > 0) {
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            photosBefore: formData.photosBefore,
            photosAfter: formData.photosAfter,
          }),
        );
      }
    }
  }, [
    formData.photosBefore,
    formData.photosAfter,
    selectedTask,
    isReportApproved,
    targetAuthId,
  ]);

  useEffect(() => {
    let cancelled = false;
    const resolveTarget = async () => {
      if (!role) return;
      taskRequest.current += 1;
      setIsTargetResolved(false);
      setTargetPersonId(null);
      setTargetAuthId(null);
      setTargetName("");
      setSelectedTask(null);
      setMyTasks([]);
      setProfile(emptyProfile);
      setDocuments(null);
      setDocumentsError(false);

      if (isAdminView) {
        const { data, error } = await supabase
          .from("people")
          .select("id, user_id, name")
          .eq("id", adminViewPersonId)
          .single();

        if (cancelled) return;
        if (!error && data) {
          setTargetPersonId(data.id);
          setTargetAuthId(data.user_id);
          setTargetName(data.name);
        } else {
          toast.error("Працівника не знайдено в базі");
        }
      } else if (role === "worker") {
        if (!user?.id) return;
        const { data, error } = await supabase
          .from("people")
          .select("id, name, user_id")
          .eq("user_id", user.id);

        if (cancelled) return;
        if (!error && data && data.length > 0) {
          const validPerson =
            data.find((p) => p.name && !p.name.includes("Працівник")) ||
            data[0];
          setTargetPersonId(validPerson.id);
          setTargetAuthId(user.id);
          setTargetName(validPerson.name);
        } else {
          setTargetAuthId(user.id);
        }
      }
      setIsTargetResolved(true);
    };

    resolveTarget();
    return () => { cancelled = true; };
  }, [role, isAdminView, adminViewPersonId, user?.id]);

  const fetchProfileAndTools = useCallback(async () => {
    if (!targetAuthId) return;

    let { data: profileData } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", targetAuthId)
      .maybeSingle();

    if (!profileData && role === "worker") {
      const newProfile = {
        id: targetAuthId,
        first_name: "Працівник",
        last_name: "",
        role: "worker",
      };
      await supabase.from("profiles").insert([newProfile]);
      profileData = newProfile;
    }

    if (targetPersonId) {
      const { data: peopleData } = await supabase
        .from("people")
        .select("keys_notes, tools_notes")
        .eq("id", targetPersonId)
        .single();

      if (peopleData) {
        profileData = {
          ...profileData,
          keys_notes: peopleData.keys_notes,
          tools_notes: peopleData.tools_notes,
        };
      }
    }

    if (profileData) setProfile(profileData);
  }, [targetAuthId, targetPersonId, role]);

  const fetchMyTasks = useCallback(async () => {
    const request = ++taskRequest.current;
    if (!targetPersonId) {
      setMyTasks([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const taskFields = "id, person_id, notes, admin_note, date, status, work_type_templates(name), " +
        `addresses!inner(id, address, date, is_deleted, ${builderFields})`;
      const reportFields = ", daily_reports(id, report_date, notes, photos_before, photos_after)";
      const tasks = await readCalendarPages((from, to) => {
        const query = supabase.from("work_types")
          .select(targetAuthId ? taskFields + reportFields : taskFields)
          .eq("person_id", targetPersonId).eq("addresses.is_deleted", false)
          .order("id").range(from, to);
        return targetAuthId ? query.eq("daily_reports.worker_id", targetAuthId) : query;
      });
      let assignments = [];
      if (crewEnabled) {
        try {
          assignments = await readCalendarPages((from, to) => supabase.from("work_assignments")
            .select(`id, start_date, end_date, work_types!inner(id, status, notes, admin_note, work_type_templates(name), addresses!inner(id, address, is_deleted, status, ${builderFields}))`)
            .eq("person_id", targetPersonId).eq("status", "active")
            .eq("work_types.addresses.is_deleted", false).order("id").range(from, to));
        } catch {
          if (request === taskRequest.current) toast.error("Додаткові періоди роботи недоступні.");
        }
      }

      const formattedTasks = (tasks ?? [])
        .map((task) => {
          const taskDate = task.date || task.addresses?.date;

          const latestReport =
            task.daily_reports && task.daily_reports.length > 0
              ? task.daily_reports.sort(
                  (a, b) => new Date(b.report_date) - new Date(a.report_date),
                )[0]
              : null;

          return {
            id: task.id,
            address_id: task.addresses?.id,
            address: task.addresses?.address,
            date: taskDate,
            task_name: task.work_type_templates?.name || "Невідома робота",
            notes: task.notes,
            admin_note: task.admin_note,
            ...workerBuilderDetails(task.addresses),
            status: task.status || "Assigned",
            latestReport: latestReport,
          };
        })
        .sort((a, b) => {
          if (!a.date) return 1;
          if (!b.date) return -1;
          return new Date(a.date) - new Date(b.date);
        });

      if (request === taskRequest.current) setMyTasks(mergeWorkerSchedule(formattedTasks, assignments));
    } catch (error) {
      if (request === taskRequest.current) {
        console.error("Помилка завантаження завдань:", error.message);
        toast.error("Помилка завантаження робіт.");
      }
    } finally {
      if (request === taskRequest.current) setLoading(false);
    }
  }, [targetPersonId, targetAuthId]);

  const fetchNotifications = useCallback(async () => {
    if (!targetAuthId) return;

    const { data, error } = await supabase
      .from("notifications")
      .select("*")
      .eq("user_id", targetAuthId)
      .eq("is_read", false)
      .order("created_at", { ascending: false });

    if (!error && data) {
      const activeAddresses = myTasks.map(t => t.address?.toLowerCase().trim()).filter(Boolean);

      const validNotifications = data.filter((n) => {
        const cleanMsg = (n.message || "").toLowerCase().trim();
        const cleanTitle = (n.title || "").toLowerCase().trim();

        if (!cleanMsg.includes("адресі") && !cleanTitle.includes("адресі"))
          return true;

        return activeAddresses.some(
          (addr) => cleanMsg.includes(addr) || cleanTitle.includes(addr),
        );
      });

      setNotifications(validNotifications);
      setUnreadCount(validNotifications.length);
    }
  }, [targetAuthId, myTasks]);

  useEffect(() => {
    if (isTargetResolved) {
      fetchProfileAndTools();
      fetchMyTasks();
    }
  }, [isTargetResolved, fetchProfileAndTools, fetchMyTasks]);

  const fetchWorkerDocuments = useCallback(async (signal) => {
    if (!targetAuthId) return;
    setDocumentsError(false);
    const query = supabase.from("worker_documents").select("*").eq("worker_id", targetAuthId);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (signal?.aborted) return;
    setDocumentsError(Boolean(error));
    if (!error) setDocuments(data ?? []);
  }, [targetAuthId]);

  useEffect(() => {
    if (!isTargetResolved || !targetAuthId || activeTab !== "profile") return;
    const controller = new AbortController();
    fetchWorkerDocuments(controller.signal);
    return () => controller.abort();
  }, [activeTab, fetchWorkerDocuments, isTargetResolved, targetAuthId]);

  useEffect(() => {
    if (isTargetResolved && !loading) {
      fetchNotifications();
    }
  }, [isTargetResolved, loading, fetchNotifications]);

  const markTaskNotificationsAsRead = async (task) => {
    if (!task || notifications.length === 0) return;

    const cleanAddr = (task.address || "").toLowerCase().trim();

    const unreadIds = notifications
      .filter((n) => {
        const cleanMsg = (n.message || "").toLowerCase().trim();
        const cleanTitle = (n.title || "").toLowerCase().trim();
        return cleanMsg.includes(cleanAddr) || cleanTitle.includes(cleanAddr);
      })
      .map((n) => n.id);

    if (unreadIds.length > 0) {
      setNotifications((prev) => prev.filter((n) => !unreadIds.includes(n.id)));
      setUnreadCount((prev) => prev - unreadIds.length);

      await supabase
        .from("notifications")
        .update({ is_read: true })
        .in("id", unreadIds);
    }
  };

  const markAllAsRead = async () => {
    if (!targetAuthId) return;
    await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("user_id", targetAuthId);
    setNotifications([]);
    setUnreadCount(0);
    toast.success("Всі сповіщення прочитані");
  };

  const handleNotificationClick = async (notification) => {
    setNotifications((prev) => prev.filter((n) => n.id !== notification.id));
    setUnreadCount((prev) => prev - 1);
    await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("id", notification.id);

    const cleanMsg = (notification.message || "").toLowerCase().trim();
    const cleanTitle = (notification.title || "").toLowerCase().trim();

    const matchedTask = myTasks.find((task) => {
      if (!task.address) return false;
      const cleanAddr = task.address.toLowerCase().trim();
      return cleanMsg.includes(cleanAddr) || cleanTitle.includes(cleanAddr);
    });

    setActiveTab("work");

    if (matchedTask) {
      const assignedDay = matchedTask.schedulePeriods?.[0]?.start ?? matchedTask.date;
      if (assignedDay) setCalendarDate(parseISO(assignedDay));
      loadTaskData(matchedTask);
    } else {
      setSelectedTask(null);
      toast.error("Завдання не знайдено (можливо, воно видалене)");
    }
  };

  const loadTaskData = (task) => {
    setSelectedTask(task);
    setAdminNote(task.admin_note || "");
    markTaskNotificationsAsRead(task);

    const draftKey = `draft_${targetAuthId}_${task.id}`;
    const draft = localStorage.getItem(draftKey);

    let photosB = task.latestReport?.photos_before || [];
    let photosA = task.latestReport?.photos_after || [];

    if (draft && task.status !== "Ready") {
      try {
        const parsed = JSON.parse(draft);
        photosB = [...new Set([...photosB, ...(parsed.photosBefore || [])])];
        photosA = [...new Set([...photosA, ...(parsed.photosAfter || [])])];
      } catch (e) {
        console.error("Draft parse error", e);
      }
    }

    setFormData({
      workerStatus: task.status || "In Process",
      notes:
        task.latestReport?.notes
          .replace(/\[Завдання: .*?\]\n?/, "")
          .replace(/\[Статус від працівника: .*?\]\n?/, "") || "",
      photosBefore: photosB,
      photosAfter: photosA,
    });
  };

  const handleDocumentUploadComplete = async (urls) => {
    if (!urls || urls.length === 0 || !targetAuthId) return;
    try {
      const newDocs = urls.map((url) => ({
        worker_id: targetAuthId,
        file_url: url,
      }));
      const { error } = await supabase.from("worker_documents").insert(newDocs);
      if (error) throw error;
      toast.success("Документи успішно завантажено!");

      await fetchWorkerDocuments();
    } catch (error) {
      toast.error("Помилка збереження: " + error.message);
    }
  };

  const handleCopyAddress = (address) => {
    if (!address) return;
    navigator.clipboard
      .writeText(address)
      .then(() => toast.success("Адресу скопійовано!"))
      .catch(() => toast.error("Помилка копіювання адреси"));
  };

  const handleWorkSubmit = async (e) => {
    e.preventDefault();
    if (!selectedTask || isReportApproved || selectedTask.scheduleOnly) return;
    if (!targetAuthId) {
      toast.error("Помилка: не знайдено ID працівника.");
      return;
    }

    setLoading(true);
    try {
      const { error: updateWorkTypeError } = await supabase
        .from("work_types")
        .update({
          status: formData.workerStatus,
        })
        .eq("id", selectedTask.id)
        .eq("person_id", targetPersonId)
        .select("id").single();

      if (updateWorkTypeError) throw updateWorkTypeError;

      if (
        formData.notes ||
        formData.photosBefore.length > 0 ||
        formData.photosAfter.length > 0
      ) {
        let reportNotes = formData.notes;
        if (!reportNotes.includes("[Завдання:")) {
          reportNotes = `[Завдання: ${selectedTask.task_name}]\n[Статус від працівника: ${formData.workerStatus}]\n${formData.notes || "Оновлено статус."}`;
        } else {
          reportNotes = reportNotes.replace(
            /\[Статус від працівника: .*?\]/,
            `[Статус від працівника: ${formData.workerStatus}]`,
          );
        }

        if (
          selectedTask.latestReport &&
          canEditReport(selectedTask.latestReport.report_date)
        ) {
          const { error: reportError } = await supabase
            .from("daily_reports")
            .update({
              notes: reportNotes,
              photos_before: formData.photosBefore,
              photos_after: formData.photosAfter,
              report_date: new Date().toISOString(),
            })
            .eq("id", selectedTask.latestReport.id)
            .eq("worker_id", targetAuthId)
            .select("id").single();
          if (reportError) throw reportError;
        } else {
          const { error: reportError } = await supabase
            .from("daily_reports")
            .insert([
              {
                worker_id: targetAuthId,
                address_id: selectedTask.address_id,
                work_type_id: selectedTask.id,
                notes: reportNotes,
                photos_before: formData.photosBefore,
                photos_after: formData.photosAfter,
                report_date: new Date().toISOString(),
              },
            ]);
          if (reportError) throw reportError;
        }
      }

      // Видаляємо чернетку після успішного збереження
      localStorage.removeItem(`draft_${targetAuthId}_${selectedTask.id}`);

      toast.success("Збережено!");
      setSelectedTask(null);
      setFormData({
        workerStatus: "Ready",
        notes: "",
        photosBefore: [],
        photosAfter: [],
      });
      await fetchMyTasks();
    } catch (error) {
      toast.error("Помилка: " + error.message);
    } finally {
      setLoading(false);
    }
  };

  const saveAdminNote = async () => {
    if (!selectedTask || !isAdminView) return;
    try {
      const { error } = await supabase
        .from("work_types")
        .update({ admin_note: adminNote })
        .eq("id", selectedTask.id);

      if (error) throw error;
      toast.success("Нотатку збережено");
      fetchMyTasks();
    } catch (error) {
      toast.error("Помилка збереження: " + error.message);
    }
  };

  const getPageTitle = () => {
    switch (activeTab) {
      case "work":
        return selectedTask ? "Деталі завдання" : "Мої завдання";
      case "profile":
        return "Мій профіль";
      case "notifications":
        return "Сповіщення";
      default:
        return "Flooring Boss";
    }
  };

  const localToday = assignmentWindow().today;

  const openCalendarTask = (task, day, trigger) => {
    taskTrigger.current = trigger;
    setCalendarDate(parseISO(day));
    loadTaskData(task);
  };

  useEffect(() => {
    if (taskIsOpen) {
      const back = taskBackButton.current;
      back?.focus({ preventScroll: true });
      back?.scrollIntoView({ block: "start", inline: "nearest" });
    } else {
      taskTrigger.current?.focus();
      taskTrigger.current = null;
    }
  }, [taskIsOpen]);

  if (authLoading || !role)
    return (
      <div className={styles.loadingScreen}>Отримання прав доступу...</div>
    );
  if (role === "admin" && !isAdminView)
    return <Navigate to="/addresses" replace />;
  if (!isTargetResolved)
    return (
      <div className={styles.loadingScreen}>Завантаження даних кабінету...</div>
    );

  return (
    <div className={styles.portalWrapper}>
      <div className={`${styles.portalContainer} ${activeTab === "work" ? styles.calendarPortal : ""} ${activeTab === "profile" ? styles.profilePortal : ""}`}>
        {isAdminView && (
          <div className={styles.adminBanner}>
            <span>👀 Режим імітації: {targetName}</span>
            <button
              onClick={() => navigate(-1)}
              className={styles.adminBannerBtn}
            >
              Вийти
            </button>
          </div>
        )}

        <div className={styles.topHeader}>
          <h1 className={styles.pageTitle}>{getPageTitle()}</h1>
        </div>

        <div className={styles.contentArea}>
          {activeTab === "work" && (
            <div className={styles.workTab}>
              <div hidden={Boolean(selectedTask)}>
                <WorkerCalendar date={calendarDate} today={localToday} tasks={myTasks} loading={loading}
                  viewMode={calendarView} onViewModeChange={setCalendarView} teams={teams}
                  onDateChange={setCalendarDate} onOpenTask={openCalendarTask} />
              </div>
              {selectedTask && (
                <div className={styles.projectDetail}>
                  <button
                    ref={taskBackButton}
                    onClick={() => setSelectedTask(null)}
                    className={styles.backButton}
                  >
                    <FaArrowLeft /> Назад до календаря
                  </button>

                  <div className={styles.detailHeader}>
                    <div className={styles.titleRow}>
                      <h2 className={styles.detailTitle}>
                        {selectedTask.address}
                      </h2>
                      <button
                        type="button"
                        className={styles.copyButton}
                        onClick={() => handleCopyAddress(selectedTask.address)}
                        title="Скопіювати адресу"
                      >
                        <FaCopy />
                      </button>
                    </div>
                    <div className={styles.detailMeta}>
                      <span>
                        <FaCalendarAlt aria-hidden="true" />
                        <time dateTime={selectedDay}>{format(calendarDate, "d MMMM yyyy", { locale: uk })}</time>
                      </span>
                      {selectedTask.builder_name && <span>
                        <FaBuilding aria-hidden="true" />
                        {selectedTask.builder_name}
                      </span>}
                    </div>
                  </div>

                  {teamForTask?.length > 0 && (
                    <p className={styles.detailTeam}><strong>Колеги в цей день</strong> {teamForTask.join(", ")}</p>
                  )}
                  {addressJobs.length > 1 && (
                    <nav className={styles.addressJobs} aria-label="Мої роботи за цією адресою">
                      <strong>Мої роботи на цей день</strong>
                      {addressJobs.map(task => (
                        <button type="button" key={task.id} aria-pressed={task.id === selectedTask.id}
                          onClick={() => loadTaskData(task)}>{task.task_name}</button>
                      ))}
                    </nav>
                  )}

                  <div className={`${styles.instructionBlock} ${styles.workInstruction}`}>
                    <div className={styles.instructionHeader}>
                      <FaWrench className={styles.instructionIcon} />
                      <h3>Робота та інструкції</h3>
                    </div>
                    <div>
                      <div className={styles.taskName}>{selectedTask.task_name}</div>

                      {/* ОПИС ЗАВДАННЯ ВІД ШІ АБО ЗАГАЛЬНИЙ */}
                      {selectedTask.notes?.trim() ? (
                          <div className={styles.workNotes}>
                            {selectedTask.notes}
                          </div>
                        ) : !selectedTask.admin_note?.trim() && (
                          <p className={styles.instructionsEmpty}>Окремих інструкцій до цієї роботи ще немає.</p>
                        )}

                      {/* НОТАТКА ДЛЯ ПРАЦІВНИКА (РЕДАГУВАННЯ ТА ПЕРЕГЛЯД) */}
                      {isAdminView ? (
                        <div
                          style={{
                            marginTop: "16px",
                            borderTop: "1px solid #eee",
                            paddingTop: "16px",
                          }}
                        >
                          <label
                            className={styles.sectionLabel}
                            style={{ color: "#b02a48" }}
                          >
                            <FaInfoCircle /> Написати нотатку працівнику:
                          </label>
                          <textarea
                            className={styles.textarea}
                            value={adminNote}
                            onChange={(e) => setAdminNote(e.target.value)}
                            placeholder="Нотатка буде видима працівнику (видаліть весь текст, щоб сховати)..."
                            style={{
                              borderColor: "#b02a48",
                              minHeight: "60px",
                            }}
                          />
                          <button
                            onClick={saveAdminNote}
                            className={styles.submitReportBtn}
                            style={{ marginTop: "8px", padding: "8px" }}
                          >
                            <FaSave /> Зберегти нотатку
                          </button>
                        </div>
                      ) : selectedTask.admin_note &&
                        selectedTask.admin_note.trim() !== "" ? (
                        <div
                          className={styles.managerNoteBox}
                          style={{ marginTop: "16px" }}
                        >
                          <div className={styles.managerNoteHeader}>
                            <FaInfoCircle /> Нотатка від менеджера:
                          </div>
                          <div
                            style={{
                              whiteSpace: "pre-wrap",
                              lineHeight: "1.5",
                            }}
                          >
                            {selectedTask.admin_note}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {hasBuilderInstructions ? (
                    <details key={selectedTask.id} className={`${styles.instructionBlock} ${styles.builderBlock} ${styles.builderDisclosure}`}>
                      <summary className={styles.builderSummary}>
                        <h3>
                          <FaBuilding className={styles.instructionIcon} aria-hidden="true" />
                          Інструкції білдера
                        </h3>
                        <span className={styles.builderToggle} aria-hidden="true">
                          <span>Показати</span>
                          <span>Згорнути</span>
                        </span>
                      </summary>
                      <BuilderInstructionContent task={selectedTask} />
                    </details>
                  ) : (
                    <section className={`${styles.instructionBlock} ${styles.builderBlock}`}>
                      <div className={styles.instructionHeader}>
                        <FaBuilding className={styles.instructionIcon} aria-hidden="true" />
                        <h3>Інструкції білдера</h3>
                      </div>
                      <p className={styles.instructionsEmpty}>
                        {selectedTask.builder_name
                          ? "Для цього білдера ще немає доступних інструкцій."
                          : "Для цієї адреси білдера не вказано."}
                      </p>
                    </section>
                  )}

                  {(dailyReportsEnabled || dailyReportPreview) && targetAuthId && workerTaskOnDay(selectedTask, selectedDay) && (
                    <WorkerDailyReport
                      key={[targetAuthId, selectedTask.id, selectedDay].join("/")}
                      workId={selectedTask.id}
                      day={selectedDay}
                      workerId={targetAuthId}
                      issuedTools={profile.tools_notes}
                      preview={dailyReportPreview}
                      editable={!isAdminView && selectedDay <= localToday}
                    />
                  )}
                  {!selectedTask.scheduleOnly && (isReportApproved ? (
                    <div
                      className={styles.instructionBlock}
                      style={{
                        backgroundColor: "#f0fdf4",
                        borderColor: "#4ade80",
                      }}
                    >
                      <div
                        className={styles.instructionHeader}
                        style={{ color: "#166534" }}
                      >
                        <FaCheckDouble className={styles.instructionIcon} />
                        <h3>Завдання підтверджено та закрито</h3>
                      </div>
                      <p style={{ fontSize: "0.9rem", color: "#166534" }}>
                        Менеджер ухвалив цю роботу. Редагування заблоковано.
                      </p>
                      <div
                        style={{
                          padding: "10px",
                          backgroundColor: "#fff",
                          borderRadius: "8px",
                          border: "1px solid #4ade80",
                          whiteSpace: "pre-wrap",
                          marginTop: "10px",
                          fontSize: "0.95rem",
                        }}
                      >
                        {selectedTask.latestReport?.notes}
                      </div>
                    </div>
                  ) : (
                    <details className={styles.legacyReport} open={!dailyReportsEnabled && !dailyReportPreview}>
                      <summary>Статус роботи й фото до та після</summary>
                    <form
                      onSubmit={handleWorkSubmit}
                      className={styles.reportForm}
                    >
                      <div className={styles.formGroup}>
                        <label className={styles.sectionLabel}>
                          Статус цього завдання
                        </label>
                        <select
                          className={styles.statusSelect}
                          value={formData.workerStatus}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              workerStatus: e.target.value,
                            })
                          }
                        >
                          <option value="Ready">Ready (Готово повністю)</option>
                          <option value="In Process">
                            In Process (В процесі виконання)
                          </option>
                          <option value="Not Finished">
                            Not Finished (Не завершено)
                          </option>
                        </select>
                      </div>

                      <div className={styles.formGroup}>
                        <label className={styles.sectionLabel}>
                          Нотатки до звіту (опціонально)
                        </label>
                        <textarea
                          value={formData.notes}
                          onChange={(e) =>
                            setFormData({ ...formData, notes: e.target.value })
                          }
                          placeholder="Опишіть виконану роботу або проблеми..."
                          className={styles.textarea}
                        />
                      </div>

                      <div className={styles.photoUploaders}>
                        <PhotoUploader
                          label="Фото ДО (опціонально)"
                          bucketName="worker-photos"
                          onUploadComplete={(urls) =>
                            setFormData({ ...formData, photosBefore: urls })
                          }
                        />
                        <PhotoUploader
                          label="Фото ПІСЛЯ (рекомендується)"
                          bucketName="worker-photos"
                          onUploadComplete={(urls) =>
                            setFormData({ ...formData, photosAfter: urls })
                          }
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className={styles.submitReportBtn}
                      >
                        {selectedTask.latestReport
                          ? "Оновити звіт"
                          : "Відправити звіт"}
                      </button>
                    </form>
                    </details>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === "profile" && (
            <div className={styles.profileTab}>
              <section className={styles.profileHero} aria-label="Обліковий запис">
                <div className={styles.profileAvatar} aria-hidden="true">{profileInitials}</div>
                <div className={styles.profileIdentity}>
                  <h2>{profileName}</h2>
                  <p>Працівник</p>
                </div>
                {profile.status && <span className={styles.profileStatus} data-approved={profile.status === "approved"}>
                  {profile.status === "approved" ? "Активний" : "На перевірці"}
                </span>}
              </section>

              <div className={styles.profileGrid}>
                <section className={styles.profileSection} aria-labelledby="worker-inventory-heading">
                  <h3 id="worker-inventory-heading">Видано компанією</h3>
                  <dl className={styles.inventoryList}>
                    {[
                      { heading: "Ключі та доступи", icon: FaKey, note: profile.keys_notes, empty: "Немає записів про видані ключі." },
                      { heading: "Інструменти", icon: FaToolbox, note: profile.tools_notes, empty: "Немає записів про видані інструменти." },
                    ].map(({ heading, icon: Icon, note, empty }) => (
                      <div key={heading} className={styles.inventoryItem}>
                        <dt><Icon aria-hidden="true" />{heading}</dt>
                        <dd className={note?.trim() ? styles.inventoryNote : styles.profileMuted}>{note?.trim() || empty}</dd>
                      </div>
                    ))}
                  </dl>
                </section>

                <section className={styles.profileSection} aria-labelledby="worker-documents-heading">
                  <div className={styles.profileSectionHeader}>
                    <h3 id="worker-documents-heading">Мої документи</h3>
                    {documents?.length > 0 && <span className={styles.documentCount} aria-label={"Документів " + documents.length}>
                      {documents.length}
                    </span>}
                  </div>
                  {documentsError ? (
                    <p className={styles.profileMuted} role="alert">
                      Не вдалося завантажити список документів.{" "}
                      <button className={styles.profileRetry} type="button" onClick={() => fetchWorkerDocuments()}>Повторити</button>
                    </p>
                  ) : documents === null && targetAuthId ? (
                    <p className={styles.profileMuted} role="status">Завантаження документів…</p>
                  ) : documents?.length ? (
                    <ul className={styles.documentList}>
                      {documents.map((doc) => {
                        const name = fileName(doc.file_url ?? "");
                        const pdf = /\.pdf$/i.test(name);
                        const image = isImageFile(name);
                        const Icon = pdf ? FaFilePdf : image ? FaFileImage : FaFileAlt;
                        const type = pdf ? "PDF" : image ? "Зображення" : "Файл";
                        const generatedName = /^[a-z0-9]+_\d{13}\.[a-z0-9]+$/i.test(name);
                        const title = generatedName ? (pdf ? "PDF-документ" : image ? "Фото документа" : "Документ") : name;
                        const addedDate = doc.created_at && new Date(doc.created_at);
                        const addedLabel = addedDate && !Number.isNaN(addedDate.getTime())
                          ? format(addedDate, "d MMM yyyy", { locale: uk }) : "";
                        return (
                          <li key={doc.id ?? doc.file_url}>
                            <StorageLink bucket="worker-documents" href={doc.file_url}
                              target="_blank" rel="noopener noreferrer" className={styles.docCard}>
                              <span className={styles.docIcon}><Icon aria-hidden="true" /></span>
                              <span className={styles.docText}>
                                <strong>{title}</strong>
                                <span>{type}{addedLabel && " · " + addedLabel}</span>
                              </span>
                              <FaExternalLinkAlt className={styles.docArrow} aria-hidden="true" />
                            </StorageLink>
                          </li>
                        );
                      })}
                    </ul>
                  ) : <p className={styles.profileMuted}>Документів ще немає.</p>}
                  {targetAuthId && <div className={styles.profileUpload}>
                    <PhotoUploader label="Додати документ" bucketName="worker-documents"
                      showPreviews={false} onUploadComplete={handleDocumentUploadComplete} />
                    <p className={styles.profileMuted}>PDF або зображення</p>
                  </div>}
                </section>
              </div>
              <WorkerReference tasks={myTasks} loading={loading} />
            </div>
          )}

          {activeTab === "notifications" && (
            <div className={styles.notificationsTab}>
              <div className={styles.notifHeaderWrapper}>
                <h2 style={{ margin: 0 }}>Останні сповіщення</h2>
                {notifications.length > 0 && (
                  <button onClick={markAllAsRead} className={styles.markAllBtn}>
                    <FaCheckDouble /> Прочитати все
                  </button>
                )}
              </div>

              {notifications.length === 0 ? (
                <div className={styles.placeholderTab}>
                  <FaBell size={40} className={styles.placeholderIcon} />
                  <p>Немає нових сповіщень.</p>
                </div>
              ) : (
                <div className={styles.notifList}>
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={styles.notifCard}
                      onClick={() => handleNotificationClick(n)}
                    >
                      <div className={styles.notifTitleRow}>
                        <span className={styles.notifTitle}>{n.title}</span>
                        <span className={styles.unreadDot}></span>
                      </div>
                      <p className={styles.notifMessage}>{n.message}</p>
                      <span className={styles.notifDate}>
                        {new Date(n.created_at).toLocaleString("uk-UA", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className={styles.bottomNav}>
          <button
            className={`${styles.navItem} ${
              activeTab === "work" ? styles.activeNav : ""
            }`}
            onClick={() => {
              setActiveTab("work");
              setSelectedTask(null);
            }}
          >
            <FaClipboardList size={20} />
            <span>Робота</span>
          </button>
          <button
            className={`${styles.navItem} ${
              activeTab === "profile" ? styles.activeNav : ""
            }`}
            onClick={() => setActiveTab("profile")}
          >
            <FaUser size={20} />
            <span>Профіль</span>
          </button>
          <button
            className={`${styles.navItem} ${
              activeTab === "notifications" ? styles.activeNav : ""
            }`}
            onClick={() => setActiveTab("notifications")}
            style={{ position: "relative" }}
          >
            <FaBell size={20} />
            <span>Сповіщення</span>
            {unreadCount > 0 && (
              <span className={styles.badge}>{unreadCount}</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default WorkerPortal;
