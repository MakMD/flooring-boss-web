import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { supabase } from "../supabaseClient";
import WorkTimeDetails from "./WorkTimeDetails";
import { StorageImage } from "./StorageMedia";
import { readCalendarPages } from "../utils/calendarPagination";
import { formatSquareFeet, readWithCustomWorkName, workDisplayName } from "../utils/workDetails.js";
import {
  dailyReportPayload,
  workerReportBucket,
  workerReportColumns,
  workerReportImageTypes,
  workerReportPhotoBytes,
  workerReportPhotoLimit,
  workerReportPhotoKind,
  workerReportPhotoPath,
  workerReportTextFields,
  workerReportToolLimit,
} from "../utils/workerDailyReport";
import styles from "./WorkerDailyReport.module.css";

const enabled = import.meta.env.VITE_ENABLE_WORKER_DAILY_REPORTS === "true";
const blank = {
  completed_sqft: "", damage: "", materials: "", work_completed: false, sqft_note: "",
  company_tools: [], materials_shortage: false, materials_shortage_note: "",
  material_photo_paths: [], tools_returned: "", photo_paths: [], revision: 0,
};

function ReportPhotos({ paths, onRemove, disabled }) {
  return paths.length > 0 && (
    <div className={styles.photos}>
      {paths.map((path, index) => (
        <div key={path} className={styles.photo}>
          <StorageImage bucket={workerReportBucket} src={path} alt={"Фото " + (index + 1)} />
          {onRemove && <button type="button" disabled={disabled} onClick={() => onRemove(path)}
            aria-label={"Прибрати фото " + (index + 1)}>×</button>}
        </div>
      ))}
    </div>
  );
}

function PhotoField({ label, paths, pending, disabled, onAdd, onRemove, onRemovePending, wide }) {
  return (
    <div className={wide ? styles.widePhotoField : styles.photoField}>
      <label className={styles.fileLabel}>{label}
        <input type="file" accept={Object.keys(workerReportImageTypes).join(",")} multiple onChange={onAdd} />
      </label>
      <ReportPhotos paths={paths} disabled={disabled} onRemove={onRemove} />
      {pending.length > 0 && <ul className={styles.files}>
        {pending.map(({ path, file }) => <li key={path}>
          <span>{file.name}</span>
          <button type="button" onClick={() => onRemovePending(path)}
            aria-label={"Прибрати " + file.name}>×</button>
        </li>)}
      </ul>}
    </div>
  );
}

function ReportDetails({ report, admin = false }) {
  const reportPhotos = report.material_photo_paths ?? [];
  const damagePhotos = reportPhotos.filter(path => workerReportPhotoKind(path) === "damage");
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
      <ReportPhotos paths={damagePhotos} />
      {materialPhotos.length > 0 && <p className={styles.photoHeading}>{admin ? "Material photos" : "Фото матеріалів"}</p>}
      <ReportPhotos paths={materialPhotos} />
      {report.photo_paths.length > 0 && <p>{admin ? "Earlier photos" : "Попередні фото"}</p>}
      <ReportPhotos paths={report.photo_paths} />
    </>
  );
}

export default function WorkerDailyReport({ workId, day, workerId, editable, issuedTools, workTime, preview = false }) {
  const [form, setForm] = useState(blank);
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(!preview);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [reload, setReload] = useState(0);
  const savePending = useRef(false);
  const uploaded = useRef(new Set());
  const tools = preview ? [{ name: "", returned: false }] : form.company_tools;

  useEffect(() => {
    if (preview) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    supabase.from("worker_daily_updates").select(workerReportColumns)
      .eq("work_type_id", workId).eq("worker_id", workerId).eq("report_day", day)
      .maybeSingle().then(({ data, error: loadError }) => {
        if (cancelled) return;
        setError(loadError);
        if (!loadError) {
          setForm(data ? { ...blank, ...data } : blank);
          setConflict(false);
        }
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [workId, day, workerId, reload, preview]);

  const change = (name, value) => setForm(previous => ({ ...previous, [name]: value }));
  const changeTool = (index, value) => setForm(previous => ({
    ...previous,
    company_tools: previous.company_tools.map((tool, position) => position === index ? { ...tool, ...value } : tool),
  }));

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
    disabled: saving,
    onAdd: event => addFiles(event, kind),
    onRemove: path => setForm(previous => ({
      ...previous,
      material_photo_paths: previous.material_photo_paths.filter(item => item !== path),
    })),
    onRemovePending: path => setFiles(previous => previous.filter(item => item.path !== path)),
  });

  const save = async (event) => {
    event.preventDefault();
    if (preview || !editable || savePending.current || loading || error || conflict) return;
    savePending.current = true;
    setSaving(true);
    try {
      const payload = dailyReportPayload(form, [...form.material_photo_paths, ...files.map(({ path }) => path)]);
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
      const { data, error: saveError } = await supabase.rpc("save_worker_daily_update_v2", {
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
      toast.success("Щоденний звіт збережено.");
    } catch (saveError) {
      toast.error(saveError.message);
    } finally {
      savePending.current = false;
      setSaving(false);
    }
  };

  return (
    <section className={styles.panel}>
      <header className={styles.header}>
        <div><h3>Щоденний звіт</h3><time dateTime={day}>{day}</time></div>
      {conflict && <button type="button" onClick={() => {
          setFiles([]);
          setReload(value => value + 1);
        }}>
          Завантажити збережений звіт
        </button>}
      </header>
      <WorkTimeDetails entry={workTime} />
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
        <form className={styles.form} onSubmit={save}>
          <fieldset disabled={saving || preview} className={styles.fields}>
            <label className={styles.check}>
              <input type="checkbox" checked={form.work_completed}
                onChange={event => change("work_completed", event.target.checked)} />
              Свою роботу завершено
            </label>
            <label>
              Виконана площа за день (ft²)
              <input inputMode="decimal" value={form.completed_sqft ?? ""}
                onChange={event => change("completed_sqft", event.target.value)} placeholder="0" maxLength={12} />
            </label>
            <label>Пошкодження підлоги
              <textarea value={form.damage} onChange={event => change("damage", event.target.value)}
                placeholder="Що пошкоджено і де" maxLength={2000} rows={2} />
            </label>
            <PhotoField label="Фото пошкоджень підлоги" {...photoFieldProps("damage")} />
            <label>Примітка до виконаної площі
              <textarea value={form.sqft_note} onChange={event => change("sqft_note", event.target.value)}
                placeholder="Де або що виконано" maxLength={2000} rows={2} />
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
            <div className={styles.toolSection} role="group" aria-label="Інструменти компанії">
              <strong>Інструменти компанії</strong>
              {issuedTools && <p className={styles.issuedTools}>Видані за профілем: {issuedTools}</p>}
              {tools.map(({ name, returned }, index) => <div key={index} className={styles.toolRow}>
                <label>Виданий інструмент
                  <input value={name} maxLength={120} onChange={event => changeTool(index, { name: event.target.value })} />
                </label>
                <label className={styles.check}>
                  <input type="checkbox" checked={returned} onChange={event => changeTool(index, { returned: event.target.checked })} />
                  Повернуто
                </label>
                <button type="button" aria-label={"Прибрати інструмент " + (index + 1)}
                  onClick={() => change("company_tools", form.company_tools.filter((_, position) => position !== index))}>×</button>
              </div>)}
              <button type="button" disabled={form.company_tools.length >= workerReportToolLimit}
                onClick={() => change("company_tools", [...form.company_tools, { name: "", returned: false }])}>
                Додати інструмент
              </button>
              {form.tools_returned && <p className={styles.issuedTools}>Попередня примітка: {form.tools_returned}</p>}
            </div>
            <PhotoField label="Фото матеріалів" wide {...photoFieldProps("materials")} />
            {form.photo_paths.length > 0 && <div className={styles.toolSection}>
              <strong>Попередні фото</strong>
              <ReportPhotos paths={form.photo_paths} />
            </div>}
          </fieldset>
          {conflict && <p role="alert">Звіт змінили в іншій сесії. Збережіть свої правки перед оновленням.</p>}
          <button type="submit" className={styles.save} disabled={saving || conflict || preview}>
            {saving ? "Збереження…" : "Зберегти звіт"}
          </button>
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
        <time dateTime={report.report_day}>{report.report_day}</time>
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
    readCalendarPages((from, to) => readWithCustomWorkName(supabase, custom => supabase.from("worker_daily_updates")
      .select(custom ? workerReportColumns + ", work_types(custom_name)" : workerReportColumns).eq("address_id", addressId)
      .order("report_day", { ascending: false }).order("id").range(from, to)))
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
              <time dateTime={time.work_day}>{time.work_day}</time>
            </header>
            <WorkTimeDetails entry={time} admin />
          </section>
        ))}
      </>}
    </div>
  );
}
