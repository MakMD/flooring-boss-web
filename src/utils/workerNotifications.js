import { workerTaskOnDay } from "./workAssignments.js";

const normalize = value => String(value ?? "").trim().toLocaleLowerCase("uk");

function notificationLink(notification) {
  if (!/^\/address(?:es)?\/\d+(?:[?#].*)?$/.test(notification.link ?? "")) return null;
  return new URL(notification.link, "https://calendar.invalid");
}

export function notificationAddressId(notification) {
  return notificationLink(notification)?.pathname.split("/").at(-1);
}

export function workerNotificationIsWork(notification) {
  return Boolean(notificationAddressId(notification) ||
    [notification.title, notification.message].some(value => normalize(value).includes("адресі")));
}

export function notificationMentionsAddress(notification, address) {
  const normalized = normalize(address);
  if (!normalized) return false;
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "u");
  return [notification.title, notification.message].some(value => match.test(normalize(value)));
}

function notificationCandidates(notification, tasks) {
  const id = notificationAddressId(notification);
  return id ? tasks.filter(task => String(task.address_id) === id)
    : tasks.filter(task => notificationMentionsAddress(notification, task.address));
}

export function workerNotificationTask(notification, tasks) {
  const candidates = notificationCandidates(notification, tasks);
  const link = notificationLink(notification);
  const workId = link?.searchParams.get("work") || /^#work-date-(\d+)$/.exec(link?.hash ?? "")?.[1];
  if (workId) return candidates.find(task => String(task.id) === workId);

  const text = normalize(notification.title) + "\n" + normalize(notification.message);
  const named = candidates.filter(task => normalize(task.task_name) && text.includes(normalize(task.task_name)))
    .sort((a, b) => normalize(b.task_name).length - normalize(a.task_name).length);
  if (named.length && normalize(named[0].task_name).length > normalize(named[1]?.task_name).length) return named[0];
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function visibleWorkerNotifications(notifications, tasks, workerId) {
  return notifications.filter(notification => !workerNotificationIsWork(notification) ||
    notificationCandidates(notification, tasks).length > 0 ||
    Boolean(workerId && notification.user_id === workerId && notificationAddressId(notification)));
}


// Prefer today's assignment, then the next scheduled day, then the latest past day.
export function workerNotificationDay(task, today, notification) {
  const requestedDay = notification && notificationLink(notification)?.searchParams.get("day");
  if (/^\d{4}-\d{2}-\d{2}$/.test(requestedDay ?? "") && workerTaskOnDay(task, requestedDay)) return requestedDay;
  const periods = task.schedulePeriods?.length ? task.schedulePeriods :
    (task.date ? [{ start: task.date, end: task.date }] : []);
  const days = periods.map(({ start, end }) => today < start ? start : today > end ? end : today).sort();
  return days.find(day => day >= today) ?? days.at(-1);
}
