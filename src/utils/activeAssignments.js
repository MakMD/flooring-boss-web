export const ASSIGNMENT_TIME_ZONE = "America/Edmonton";

const calendarDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: ASSIGNMENT_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function assignmentWindow(now = new Date()) {
  const parts = Object.fromEntries(
    calendarDate.formatToParts(now).map(({ type, value }) => [type, value]),
  );

  const today = `${parts.year}-${parts.month}-${parts.day}`;

  // Наступна календарна дата без помилок переходу літнього/зимового часу.
  const next = new Date(`${today}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);

  return {
    today,
    tomorrow: next.toISOString().slice(0, 10),
  };
}

const isCompleted = status => /^(ready|completed)$/i.test(String(status ?? "").trim());

const taskIsActive = task => task.person_id != null &&
  task.addresses?.is_deleted === false &&
  !isCompleted(task.status) &&
  !isCompleted(task.addresses.status);

export function activeAssignments(rows, now = new Date()) {
  const { today, tomorrow } = assignmentWindow(now);

  return rows
    .filter((task) => {
      const project = task.addresses;
      const date = task.date || project?.date;

      return (
        taskIsActive(task) &&
        (date === today || date === tomorrow)
      );
    })
    .sort(
      (a, b) =>
        (a.date || a.addresses.date).localeCompare(
          b.date || b.addresses.date,
        ) ||
        (a.people?.name || "").localeCompare(b.people?.name || "") ||
        String(a.id).localeCompare(String(b.id)),
    );
}

// Calendar dates are YYYY-MM-DD in Calgary, not UTC instants.
// The calendar drawer follows the work date only; undated work is excluded.
export function calendarAssignments(rows, start, end) {
  return rows.filter(task => taskIsActive(task) &&
    task.date && task.date >= start && task.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date) ||
      (a.people?.name || "").localeCompare(b.people?.name || "") ||
      String(a.id).localeCompare(String(b.id)));
}


export function assignmentOverview(rows, { start, end, now = new Date() } = {}) {
  const unique = [...new Map(rows.map(task => [task.id, task])).values()];
  const tasks = start && end ? calendarAssignments(unique, start, end) : activeAssignments(unique, now);
  const byDate = new Map();
  for (const task of tasks) {
    const date = task.date || task.addresses.date;
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(task);
  }
  return { count: tasks.length, groups: [...byDate].map(([date, tasks]) => ({ date, tasks })) };
}
