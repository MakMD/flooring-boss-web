import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FaCamera, FaCheckCircle } from "react-icons/fa";
import toast from "react-hot-toast";
import { supabase } from "../supabaseClient";
import WorkTimeDetails from "./WorkTimeDetails";
import { StorageImage } from "./StorageMedia";
import { readCalendarPages } from "../utils/calendarPagination";
import { formatSquareFeet, readWithCustomWorkName, workDisplayName } from "../utils/workDetails.js";
import {
  dailyReportPayload,
  workerReportBucket,
  readWorkerDailyReports,
  selectedPhotoComments,
  workerReportImageTypes,
  workerReportPhotoBytes,
  workerReportPhotoLimit,
  workerReportPhotoKind,
  workerReportPhotoPath,
  workerReportTextFields,
  workerReportPhotoCommentLimit,
} from "../utils/workerDailyReport";
import { formatWorkerDate } from "../utils/workerDate";
import styles from "./WorkerDailyReport.module.css";

const enabled = import.meta.env.VITE_ENABLE_WORKER_DAILY_REPORTS === "true";
const blank = {
  completed_sqft: "", damage: "", materials: "", work_completed: false, sqft_note: "",
  company_tools: [], materials_shortage: false, materials_shortage_note: "",
  material_photo_paths: [], photo_comments: {}, tools_returned: "", photo_paths: [], revision: 0,
};

function PendingPhoto({ file }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return url ? <img src={url} alt={file.name} /> : null;
}

function ReportPhotos({ paths, comments }) {
  return paths.length > 0 && (
    <div className={styles.photos}>
      {paths.map((path, index) => (
        <figure key={path} className={styles.photo}>
          <StorageImage bucket={workerReportBucket} src={path} alt={"Фото " + (index + 1)} />
          {comments?.[path] && <figcaption>{comments[path]}</figcaption>}
        </figure>
      ))}
    </div>
  );
}

function PhotoField({ title, paths, pending, comments, onAdd, onRemove, onComment, supportsComments }) {
  const photos = [...paths.map(path => ({ path })), ...pending];
  return (
    <section className={styles.photoField} aria-label={title}>
      <div className={styles.photoFieldHeader}>
        <div className={styles.photoFieldTitle}>
          <strong>{title}</strong>
          <span>{photos.length} фото</span>
        </div>
        <label className={styles.fileLabel}>
          <FaCamera aria-hidden="true" /><span>Додати фото</span>
          <input type="file" aria-label={"Додати фото — " + title}
            accept={Object.keys(workerReportImageTypes).join(",")} multiple onChange={onAdd} />
        </label>
      </div>
      {photos.length > 0 && <ul className={styles.photoEditor}>
        {photos.map(({ path, file }, index) => (
          <li key={path}>
            {file ? <PendingPhoto file={file} /> :
              <StorageImage bucket={workerReportBucket} src={path} alt={"Фото " + (index + 1)} />}
            {supportsComments && <label>Коментар до фото {index + 1}
              <textarea value={comments[path] ?? ""}
                onChange={event => onComment(path, event.target.value)}
                maxLength={workerReportPhotoCommentLimit} rows={2} />
            </label>}
            <button type="button" onClick={() => onRemove(path)}
              aria-label={"Прибрати фото " + (index + 1)}>×</button>
          </li>
        ))}
      </ul>}
    </section>
  );
}

function ReportDetails({ report, admin = false }) {
  const reportPhotos = report.material_photo_paths ?? [];
  const damagePhotos = reportPhotos.filter(path => workerReportPhotoKind(path) === "damage");
  const toolPhotos = reportPhotos.filter(path => workerReportPhotoKind(path) === "tools");
  const materialPhotos = reportPhotos.filter(path => workerReportPhotoKind(path) === "materials");

  return (
    <>
      <dl className={styles.details}>
        {report.completed_sqft != null && <div>
          <dt>{admin ? "Completed area" : "Виконана площа"}</dt>
          <dd>{formatSquareFeet(report.completed_sqft)}</dd>
        </div>}
        {workerReportTextFields.map(({ name, worker, admin: english }) => report[name] && (
          <div key={name}><dt>{admin ? english : worker}</dt><dd>{report[name]}</dd></div>
        ))}
        {report.work_completed && <div>
          <dt className={styles.completed}>{admin ? "Worker marked their work complete" : "Працівник позначив свою роботу завершеною"}</dt>
        </div>}
        {report.materials_shortage && <div>
          <dt>{admin ? "Materials shortage" : "Нестача матеріалів"}</dt>
          <dd>{report.materials_shortage_note}</dd>
        </div>}
        {report.company_tools?.length > 0 && <div>
          <dt>{admin ? "Company tools" : "Інструменти компанії"}</dt>
          <dd><ul className={styles.reportTools}>{report.company_tools.map(({ name, returned }, index) => (
            <li key={index}>{name} · {admin ? (returned ? "Returned" : "Not returned") : (returned ? "Повернуто" : "Ще не повернуто")}</li>
          ))}</ul></dd>
        </div>}
        {report.tools_returned && <div>
          <dt>{admin ? "Earlier tool notes" : "Попередні примітки про інструменти"}</dt><dd>{report.tools_returned}</dd>
        </div>}
      </dl>
      {damagePhotos.length > 0 && <p className={styles.photoHeading}>{admin ? "Floor damage photos" : "Фото пошкоджень підлоги"}</p>}
      <ReportPhotos paths={damagePhotos} comments={report.photo_comments} />
      {toolPhotos.length > 0 && <p className={styles.photoHeading}>{admin ? "Tool photos" : "Фото інструментів"}</p>}
      <ReportPhotos paths={toolPhotos} comments={report.photo_comments} />
      {materialPhotos.length > 0 && <p className={styles.photoHeading}>{admin ? "Material photos" : "Фото матеріалів"}</p>}
      <ReportPhotos paths={materialPhotos} comments={report.photo_comments} />
      {report.photo_paths.length > 0 && <p>{admin ? "Earlier photos" : "Попередні фото"}</p>}
      <ReportPhotos paths={report.photo_paths} />
    </>
  );
}

export default function WorkerDailyReport({ workId, day, workerId, editable, actionsTarget, preview = false }) {
  const formId = useId();
  const [form, setForm] = useState(blank);
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(!preview);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [reload, setReload] = useState(0);
  const savePending = useRef(false);
  const uploaded = useRef(new Set());
  const [supportsComments, setSupportsComments] = useState(true);

  useEffect(() => {
    if (preview) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    readWorkerDailyReports(columns => supabase.from("worker_daily_updates").select(columns)
      .eq("work_type_id", workId).eq("worker_id", workerId).eq("report_day", day)
      .maybeSingle()).then(({ data, error: loadError, supportsComments }) => {
        if (cancelled) return;
        setError(loadError);
        if (!loadError) {
          setSupportsComments(supportsComments);
          setForm(data ? { ...blank, ...data } : blank);
          setConflict(false);
        }
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [workId, day, workerId, reload, preview]);

  const change = (name, value) => setForm(previous => ({ ...previous, [name]: value }));
  const addFiles = (event, kind) => {
    const selected = Array.from(event.target.files || []);
    event.target.value = "";
    const available = workerReportPhotoLimit - files.length - form.material_photo_paths.length;
    if (selected.length > available || selected.some(file =>
      !Object.hasOwn(workerReportImageTypes, file.type) || !file.size || file.size > workerReportPhotoBytes,
    )) {
      toast.error("До 8 фото у форматі JPG, PNG, WebP або AVIF, до 8 МБ кожне.");
      return;
    }
    setFiles(previous => [...previous, ...selected.map(file => ({
      file,
      path: workerReportPhotoPath(workerId, workId, day, workerReportImageTypes[file.type], kind),
    }))]);
  };

  const photoFieldProps = kind => ({
    paths: form.material_photo_paths.filter(path => workerReportPhotoKind(path) === kind),
    pending: files.filter(({ path }) => workerReportPhotoKind(path) === kind),
    comments: form.photo_comments,
    supportsComments,
    onAdd: event => addFiles(event, kind),
    onComment: (path, comment) => setForm(previous => ({
      ...previous, photo_comments: { ...previous.photo_comments, [path]: comment },
    })),
    onRemove: path => {
      setSaved(false);
      setFiles(previous => previous.filter(item => item.path !== path));
      setForm(previous => {
        const comments = { ...previous.photo_comments };
        delete comments[path];
        return { ...previous, photo_comments: comments,
          material_photo_paths: previous.material_photo_paths.filter(item => item !== path) };
      });
    },
  });

  const save = async (event) => {
    event.preventDefault();
    if (preview || !editable || savePending.current || loading || error || conflict) return;
    savePending.current = true;
    setSaving(true);
    setSaved(false);
    try {
      const payload = dailyReportPayload(form, [...form.material_photo_paths, ...files.map(({ path }) => path)]);
      if (supportsComments) {
        payload.photo_comments = selectedPhotoComments(payload.material_photo_paths, form.photo_comments);
      }
      const bucket = supabase.storage.from(workerReportBucket);
      for (const { path, file } of files) {
        if (uploaded.current.has(path)) continue;
        const { error: uploadError } = await bucket.upload(path, file);
        if (uploadError) {
          const { data } = await bucket.createSignedUrl(path, 60);
          if (!data?.signedUrl) throw new Error("Не вдалося завантажити фото. Спробуйте ще раз.");
        }
        uploaded.current.add(path);
      }
      const { data, error: saveError } = await supabase.rpc(supportsComments ? "save_worker_daily_update_v3" : "save_worker_daily_update_v2", {
        target_work: workId,
        target_day: day,
        expected_revision: form.revision,
        report_data: payload,
      });
      if (saveError?.code === "PT409" || saveError?.code === "40001") {
        setConflict(true);
        throw new Error("Звіт уже змінився. Скопіюйте свої правки й оновіть звіт.");
      }
      if (saveError || !data) {
        throw new Error("Не вдалося зберегти звіт. Перевірте призначення або спробуйте ще раз.");
      }
      setForm({ ...blank, ...data });
      setFiles([]);
      uploaded.current.clear();
      setSaved(true);
    } catch (saveError) {
      toast.error(saveError.message);
    } finally {
      savePending.current = false;
      setSaving(false);
    }
  };

  const saveControls = (
    <div className={styles.saveControls}>
      <div role="status" className={styles.saveConfirmation}>
        {saved && <span><FaCheckCircle aria-hidden="true" /> Щоденний звіт збережено.</span>}
      </div>
      <button type="submit" form={formId} className={styles.save} disabled={saving || conflict || preview}
        aria-busy={saving}>
        <FaCheckCircle aria-hidden="true" />{saving ? "Збереження…" : "Зберегти звіт"}
      </button>
    </div>
  );

  return (
    <section className={styles.editorPanel}>
      <header className={styles.header}>
        <div><h3>Щоденний звіт</h3><time dateTime={day}>{formatWorkerDate(day)}</time></div>
      {conflict && <button type="button" onClick={() => {
          setFiles([]);
          setReload(value => value + 1);
        }}>
          Завантажити збережений звіт
        </button>}
      </header>
      {preview && <p className={styles.availability}>
        Перегляд форми. Збереження щоденних звітів у цьому середовищі ще не ввімкнено.
      </p>}
      {loading ? <p role="status">Завантаження звіту…</p> : error ? (
        <p role="alert">
          {["PGRST205", "42P01", "42703"].includes(error.code)
            ? "Щоденні звіти ще недоступні в підключеній базі."
            : "Не вдалося відкрити звіт."}{" "}
          <button type="button" onClick={() => setReload(value => value + 1)}>Повторити</button>
        </p>
      ) : editable || preview ? (
        <form id={formId} className={styles.form} onSubmit={save}>
          <fieldset disabled={saving || preview} className={styles.fields} onChange={() => setSaved(false)}>
            <label>
              Виконана площа за день (ft²)
              <input inputMode="decimal" value={form.completed_sqft ?? ""}
                onChange={event => change("completed_sqft", event.target.value)} placeholder="0" maxLength={12} />
            </label>
            <label className={styles.check}>
              <input type="checkbox" checked={form.materials_shortage}
                onChange={event => change("materials_shortage", event.target.checked)} />
              Нестача матеріалів
            </label>
            {(form.materials_shortage || preview) && <label>Примітка про нестачу матеріалів
              <textarea value={form.materials_shortage_note}
                onChange={event => change("materials_shortage_note", event.target.value)}
                placeholder="Яких матеріалів бракує і скільки" required maxLength={2000} rows={2} />
            </label>}
            <div className={styles.photoGroup} role="group" aria-label="Фотозвіт">
              <h4>Фотозвіт</h4>
              <PhotoField title="Пошкодження підлоги" {...photoFieldProps("damage")} />
              <PhotoField title="Інструменти" {...photoFieldProps("tools")} />
              <PhotoField title="Матеріали" {...photoFieldProps("materials")} />
            </div>
            {form.photo_paths.length > 0 && <div className={styles.toolSection}>
              <strong>Попередні фото</strong>
              <ReportPhotos paths={form.photo_paths} />
            </div>}
          </fieldset>
          {conflict && <p role="alert">Звіт змінили в іншій сесії. Збережіть свої правки перед оновленням.</p>}
          {editable && !preview && actionsTarget ? createPortal(saveControls, actionsTarget) : saveControls}
        </form>
      ) : form.revision > 0 ? <ReportDetails report={form} /> : <p>Звіту за цей день ще немає.</p>}
    </section>
  );
}

function AddressReportCard({ report, workTime }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <details className={styles.panel} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>
        <span className={styles.reportIdentity}>
          <strong>{report.worker_name}</strong>
          <span>{workDisplayName(report.work_types, report.task_name)}</span>
        </span>
        <time dateTime={report.report_day}>{formatWorkerDate(report.report_day)}</time>
      </summary>
      {expanded && <>
        <WorkTimeDetails entry={workTime} admin />
        <ReportDetails report={report} admin />
      </>}
    </details>
  );
}

export function AddressWorkerDailyReports({ addressId }) {
  const [reports, setReports] = useState(null);
  const [times, setTimes] = useState(null);
  const [timeError, setTimeError] = useState(false);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!enabled || !addressId) return;
    let cancelled = false;
    setReports(null);
    setTimes(null);
    setError(false);
    setTimeError(false);
    readCalendarPages((from, to) => readWithCustomWorkName(supabase, custom => readWorkerDailyReports(columns => supabase.from("worker_daily_updates")
      .select(custom ? columns + ", work_types(custom_name)" : columns).eq("address_id", addressId)
      .order("report_day", { ascending: false }).order("id").range(from, to))))
      .then(data => { if (!cancelled) setReports(data); })
      .catch(() => { if (!cancelled) setError(true); });
    readCalendarPages((from, to) => supabase.from("worker_work_time")
      .select("id, work_type_id, worker_id, worker_name, task_name, work_day, started_at, finished_at")
      .eq("address_id", addressId).order("work_day", { ascending: false }).order("id").range(from, to))
      .then(data => { if (!cancelled) setTimes(data); })
      .catch(loadError => {
        if (cancelled) return;
        setTimes([]);
        setTimeError(!["PGRST205", "42P01"].includes(loadError?.code));
      });
    return () => { cancelled = true; };
  }, [addressId, reload]);

  if (!enabled) return null;

  const timeByReport = new Map();
  for (const time of times ?? []) {
    if (time.work_type_id == null) continue;
    timeByReport.set([time.work_type_id, time.worker_id, time.work_day].join("/"), time);
  }

  const matchingTime = new Set();
  const cards = (reports ?? []).map(report => {
    const time = timeByReport.get([report.work_type_id, report.worker_id, report.report_day].join("/"));
    if (time) matchingTime.add(time.id);
    return <AddressReportCard key={report.id} report={report} workTime={time} />;
  });
  const standaloneTimes = (times ?? []).filter(time => !matchingTime.has(time.id));

  return (
    <div className={styles.adminList}>
      <h4>Daily Progress Reports</h4>
      {error ? <p role="alert">Could not load reports. <button type="button"
        onClick={() => setReload(value => value + 1)}>Retry</button></p> :
        reports === null ? <p role="status">Loading reports…</p> :
          cards.length === 0 && standaloneTimes.length === 0 ? <p>No daily progress reports yet.</p> : cards}
      {timeError && <p role="alert">Could not load recorded work time. <button type="button"
        onClick={() => setReload(value => value + 1)}>Retry</button></p>}
      {(reports !== null || error) && standaloneTimes.length > 0 && <>
        <h4>{error ? "Recorded work time" : "Recorded time awaiting a daily report"}</h4>
        {standaloneTimes.map(time => (
          <section key={time.id} className={styles.panel}>
            <header className={styles.timeCardHeader}>
              <span className={styles.reportIdentity}><strong>{time.worker_name}</strong><span>{time.task_name}</span></span>
              <time dateTime={time.work_day}>{formatWorkerDate(time.work_day)}</time>
            </header>
            <WorkTimeDetails entry={time} admin />
          </section>
        ))}
      </>}
    </div>
  );
}
