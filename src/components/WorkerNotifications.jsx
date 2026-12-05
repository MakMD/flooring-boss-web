import { useState } from "react";
import { FaArrowRight, FaBell, FaCheck, FaCheckDouble, FaSyncAlt } from "react-icons/fa";
import { assignmentWindow } from "../utils/activeAssignments";
import { workerNotificationTask } from "../utils/workerNotifications";
import styles from "../Pages/WorkerPortal.module.css";

const dateLabel = new Intl.DateTimeFormat("uk-UA", { timeZone: "America/Edmonton", day: "numeric", month: "long", year: "numeric" });
const timeLabel = new Intl.DateTimeFormat("uk-UA", { timeZone: "America/Edmonton", hour: "2-digit", minute: "2-digit" });

export default function WorkerNotifications({ notifications, tasks, unreadCount, loading, error, pending,
  onRefresh, onRead, onReadAll, onOpenWork }) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const today = assignmentWindow().today;
  const groups = new Map();
  for (const notification of notifications) {
    if (unreadOnly && notification.is_read) continue;
    const date = new Date(notification.created_at);
    const valid = notification.created_at && !Number.isNaN(date.getTime());
    const day = valid ? assignmentWindow(date).today : "";
    if (!groups.has(day)) groups.set(day, { date: valid ? date : null, items: [] });
    groups.get(day).items.push(notification);
  }

  return (
    <div className={styles.notificationsTab}>
      <div className={styles.notifToolbar}>
        <div className={styles.notifFilters} role="group" aria-label="Фільтр сповіщень">
          <button type="button" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>Усі</button>
          <button type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>
            Непрочитані <span>{unreadCount}</span>
          </button>
        </div>
        <div className={styles.notifControls}>
          {unreadCount > 0 && <button type="button" disabled={pending} onClick={onReadAll}>
            <FaCheckDouble aria-hidden="true" /> Прочитати всі
          </button>}
          <button type="button" disabled={loading} aria-label="Оновити сповіщення" title="Оновити сповіщення" onClick={onRefresh}>
            <FaSyncAlt aria-hidden="true" />
          </button>
        </div>
      </div>
      {error && <p className={styles.notifFeedback} role="alert">Не вдалося завантажити сповіщення. Спробуйте оновити.</p>}
      {loading && !notifications.length ? <p className={styles.notifFeedback} role="status">Завантаження сповіщень…</p>
        : !groups.size && !error ? <div className={styles.notifEmpty}>
          <FaBell aria-hidden="true" />
          <p>{unreadOnly ? "Немає непрочитаних сповіщень." : "Сповіщень ще немає."}</p>
        </div>
        : [...groups].map(([day, { date, items }]) => (
          <section className={styles.notifGroup} key={day}>
            <h2>{day === today ? "Сьогодні" : date ? dateLabel.format(date) : "Без дати"}</h2>
            <ul className={styles.notifList}>
              {items.map(notification => {
                const task = workerNotificationTask(notification, tasks);
                return (
                  <li key={notification.id} className={styles.notifCard} data-unread={!notification.is_read}>
                    <div className={styles.notifTitleRow}>
                      <h3>{notification.title || "Сповіщення"}</h3>
                      {!notification.is_read && <span>Нове</span>}
                    </div>
                    {notification.message && <p className={styles.notifMessage}>{notification.message}</p>}
                    <div className={styles.notifFooter}>
                      {date && <time dateTime={notification.created_at}>{timeLabel.format(new Date(notification.created_at))}</time>}
                      <div className={styles.notifActions}>
                        {!notification.is_read && <button type="button" disabled={pending} onClick={() => onRead(notification)}>
                          <FaCheck aria-hidden="true" /> Позначити прочитаним
                        </button>}
                        {task && <button type="button" disabled={pending} onClick={() => onOpenWork(notification, task)}>
                          До роботи <FaArrowRight aria-hidden="true" />
                        </button>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
    </div>
  );
}
