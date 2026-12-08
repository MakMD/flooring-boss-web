const normalize = value => String(value ?? "").trim().toLocaleLowerCase("uk");

export function notificationAddressId(notification) {
  return /^\/address(?:es)?\/(\d+)(?:[?#].*)?$/.exec(notification.link ?? "")?.[1];
}

export function notificationMentionsAddress(notification, address) {
  const normalized = normalize(address);
  if (!normalized) return false;
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "u");
  return [notification.title, notification.message].some(value => match.test(normalize(value)));
}

export function workerNotificationTask(notification, tasks) {
  const id = notificationAddressId(notification);
  const candidates = id
    ? tasks.filter(task => String(task.address_id) === id)
    : tasks.filter(task => notificationMentionsAddress(notification, task.address));
  const text = normalize(notification.title) + "\n" + normalize(notification.message);
  return candidates.find(task => normalize(task.task_name) && text.includes(normalize(task.task_name)))
    ?? candidates[0];
}

export function visibleWorkerNotifications(notifications, tasks) {
  return notifications.filter(notification => {
    const mentionsAddress = notificationAddressId(notification) ||
      [notification.title, notification.message].some(value => normalize(value).includes("адресі"));
    return !mentionsAddress || Boolean(workerNotificationTask(notification, tasks));
  });
}


// Prefer today's assignment, then the next scheduled day, then the latest past day.
export function workerNotificationDay(task, today) {
  const periods = task.schedulePeriods?.length ? task.schedulePeriods :
    (task.date ? [{ start: task.date, end: task.date }] : []);
  const days = periods.map(({ start, end }) => today < start ? start : today > end ? end : today).sort();
  return days.find(day => day >= today) ?? days.at(-1);
}
