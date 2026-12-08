import { formatWorkerDate } from "../utils/workerDate";
import styles from "./WorkerDailyReport.module.css";

const albertaTime = { timeZone: "America/Edmonton" };
const timeFormat = new Intl.DateTimeFormat("uk-UA", { ...albertaTime, timeStyle: "short" });

function RecordedTime({ value, day }) {
  const date = new Date(value);
  const dateLabel = formatWorkerDate(date);
  const showDate = !day || dateLabel !== formatWorkerDate(day);
  return <time dateTime={value}>
    <strong>{timeFormat.format(date)}</strong>
    {showDate && <span>{dateLabel}</span>}
  </time>;
}

export default function WorkTimeDetails({ entry, day, admin = false }) {
  if (!entry?.started_at) return null;

  const { started_at: start, finished_at: finish } = entry;
  const mins = finish && Math.floor((new Date(finish) - new Date(start)) / 60_000);
  const duration = mins < 1 ? (admin ? "< 1 min" : "Менше хвилини") :
    admin ? Math.floor(mins / 60) + " h " + mins % 60 + " min" :
      Math.floor(mins / 60) + " год " + mins % 60 + " хв";

  return (
    <dl className={styles.workTimes} aria-label={admin ? "Recorded work time (Alberta)" : "Зафіксований час роботи (Альберта)"}>
      <div>
        <dt>{admin ? "Started" : "Початок"}</dt>
        <dd><RecordedTime value={start} day={day} /></dd>
      </div>
      {(finish || admin) && <div>
        <dt>{admin ? "Finished" : "Завершення"}</dt>
        <dd>{finish ? <RecordedTime value={finish} day={day} /> :
          <span className={styles.runningTime}>In progress</span>}</dd>
      </div>}
      {finish && <div><dt>{admin ? "Duration" : "Тривалість"}</dt><dd>{duration}</dd></div>}
    </dl>
  );
}
