import styles from "./WorkerDailyReport.module.css";

const timeFormat = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "America/Edmonton", dateStyle: "short", timeStyle: "short",
});

export default function WorkTimeDetails({ entry, admin = false }) {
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
        <dd><time dateTime={start}>{timeFormat.format(new Date(start))}</time></dd>
      </div>
      <div>
        <dt>{admin ? "Finished" : "Завершення"}</dt>
        <dd>{finish ? <time dateTime={finish}>{timeFormat.format(new Date(finish))}</time> :
          (admin ? "In progress" : "Триває")}</dd>
      </div>
      {finish && <div><dt>{admin ? "Duration" : "Тривалість"}</dt><dd>{duration}</dd></div>}
    </dl>
  );
}
