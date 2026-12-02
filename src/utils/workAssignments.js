export const hasCrew = work => (work.work_assignments ?? []).some(row => row.status === "active");
export const dayInPeriod = (day, start, end) => Boolean(start && end && day && start <= day && day <= end);

const completed = status => /^(ready|completed)$/i.test(String(status ?? "").trim());

export function workSchedule(work, { legacyOrderDate } = {}) {
  const assignments = (work.work_assignments ?? []).filter(row => row.status === "active");
  const date = work.date || legacyOrderDate;
  if (work.person_id == null || assignments.some(row => String(row.person_id) === String(work.person_id))) {
    return assignments;
  }
  return [...assignments, {
    work_type_id: work.id,
    person_id: work.person_id,
    start_date: date,
    end_date: date,
    status: "active",
    people: work.people,
  }];
}

export function activeWorkAssignmentsOnDay(work, day, options) {
  if (completed(work.status)) return [];
  return workSchedule(work, options).filter(row => dayInPeriod(day, row.start_date, row.end_date));
}

export function assignmentPanelRows(legacy, periods, start, end, allowOrderFallback) {
  const jobs = new Map(legacy.map(work => [String(work.id), work]));
  for (const { work_types: work } of periods) {
    if (work && !jobs.has(String(work.id))) jobs.set(String(work.id), work);
  }

  const rows = [];
  const emitted = new Set();
  for (const work of jobs.values()) {
    for (const day = new Date(start + "T12:00:00Z"); day.toISOString().slice(0, 10) <= end; day.setUTCDate(day.getUTCDate() + 1)) {
      const date = day.toISOString().slice(0, 10);
      const options = { legacyOrderDate: allowOrderFallback ? work.addresses?.date : undefined };
      for (const assignment of activeWorkAssignmentsOnDay(work, date, options)) {
        const id = JSON.stringify([work.id, assignment.person_id, date]);
        if (emitted.has(id)) continue;
        emitted.add(id);
        rows.push({ ...work, id, date, person_id: assignment.person_id, people: assignment.people });
      }
    }
  }
  return rows;
}


// Legacy workers keep their report and status workflow. Extra workers get a schedule card.
export function mergeWorkerSchedule(tasks, assignments) {
  const byWork = new Map(tasks.map(task => [String(task.id), task]));
  for (const assignment of assignments) {
    const work = assignment.work_types;
    if (!work) continue;
    const key = String(work.id);
    const dates = { scheduleStart: assignment.start_date, scheduleEnd: assignment.end_date };
    const legacy = byWork.get(key);
    byWork.set(key, legacy ? { ...legacy, ...dates } : {
      ...dates,
      id: work.id,
      date: assignment.start_date,
      address: work.addresses?.address,
      task_name: work.work_type_templates?.name || "Невідома робота",
      status: completed(work.status) || completed(work.addresses?.status) ? "Ready" : work.status || "Assigned",
      scheduleOnly: true,
    });
  }
  return [...byWork.values()];
}

export function workerTaskOnDay(task, day) {
  return dayInPeriod(day, task.scheduleStart ?? task.date, task.scheduleEnd ?? task.date);
}
