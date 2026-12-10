import { useState } from "react";
import { FaArrowRight, FaBell, FaCheck, FaCheckDouble, FaSyncAlt } from "react-icons/fa";
import { assignmentWindow } from "../utils/activeAssignments";
import { workerNotificationIsWork, workerNotificationTask } from "../utils/workerNotifications";
import { formatWorkerDate } from "../utils/workerDate";
import styles from "../Pages/WorkerPortal.module.css";

const timeLabel = new Intl.DateTimeFormat("uk-UA", { timeZone: "America/Edmonton", hour: "2-digit", minute: "2-digit" });

export default function WorkerNotifications({ notifications, tasks, unreadCount, loading, error, pending,
  onRefresh, onRead, onReadAll, onOpenWork, readOnly }) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [category, setCategory] = useState("all");
  const today = assignmentWindow().today;
  const groups = new Map();
  const ordered = [...notifications].sort((a, b) => Number(a.is_read) - Number(b.is_read));
  for (const notification of ordered) {
    if (unreadOnly && notification.is_read) continue;
    const task = workerNotificationTask(notification, tasks);
    const isWorkNotice = Boolean(task) || workerNotificationIsWork(notification);
    if (category !== "all" && (category === "work") !== isWorkNotice) continue;
    const date = new Date(notification.created_at);
    const valid = notification.created_at && !Number.isNaN(date.getTime());
    const day = valid ? assignmentWindow(date).today : "";
    const key = [notification.is_read ? "read" : "unread", day].join("/");
    if (!groups.has(key)) groups.set(key, { day, date: valid ? date : null, items: [] });
    groups.get(key).items.push({ notification, task, isWorkNotice });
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
          {!readOnly && unreadCount > 0 && <button type="button" disabled={pending} onClick={onReadAll}>
            <FaCheckDouble aria-hidden="true" /> Позначити всі прочитаними
          </button>}
          <button type="button" disabled={loading} aria-label="Оновити сповіщення" title="Оновити сповіщення" onClick={onRefresh}>
            <FaSyncAlt aria-hidden="true" />
          </button>
        </div>
      </div>
      {notifications.length > 0 && <div className={styles.notifCategory}>
        <label>Тип сповіщення
          <select value={category} onChange={event => setCategory(event.target.value)}>
            <option value="all">Усі типи</option>
            <option value="work">Мої завдання</option>
            <option value="general">Загальні</option>
          </select>
        </label>
      </div>}
      {error && <p className={styles.notifFeedback} role="alert">Не вдалося завантажити сповіщення. Спробуйте оновити.</p>}
      {loading && !notifications.length ? <p className={styles.notifFeedback} role="status">Завантаження сповіщень…</p>
        : !groups.size && !error ? <div className={styles.notifEmpty}>
          <FaBell aria-hidden="true" />
          <p>{category !== "all" ? "У цій категорії немає сповіщень." : unreadOnly ? "Немає непрочитаних сповіщень." : "Сповіщень ще немає."}</p>
        </div>
        : [...groups].map(([key, { day, date, items }]) => (
          <section className={styles.notifGroup} key={key}>
            <h2>{key.startsWith("unread/") && "Непрочитані · "}{day === today ? "Сьогодні" : date ? formatWorkerDate(date) : "Без дати"}</h2>
            <ul className={styles.notifList}>
              {items.map(({ notification, task, isWorkNotice }) => (
                  <li key={notification.id} className={styles.notifCard} data-unread={!notification.is_read}>
                    <div className={styles.notifTitleRow}>
                      <h3>{notification.title || "Сповіщення"}</h3>
                      {!notification.is_read && <span>Нове</span>}
                    </div>
                    {notification.message && <p className={styles.notifMessage}>{notification.message}</p>}
                    {task && <p className={styles.notifContext}><strong>{task.task_name}</strong> · {task.address}</p>}
                    {isWorkNotice && !task && <p className={styles.notifContext}>Завдання недоступне або його не вдалося однозначно визначити. Перевірте календар.</p>}
                    <div className={styles.notifFooter}>
                      {date && <time dateTime={notification.created_at}>{timeLabel.format(new Date(notification.created_at))}</time>}
                      <div className={styles.notifActions}>
                        {!readOnly && !notification.is_read && <button type="button" disabled={pending} onClick={() => onRead(notification)}>
                          <FaCheck aria-hidden="true" /> Позначити прочитаним
                        </button>}
                        {task && <button type="button" disabled={pending} onClick={() => onOpenWork(notification, task)}>
                          Відкрити завдання <FaArrowRight aria-hidden="true" />
                        </button>}
                      </div>
                    </div>
                  </li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}
