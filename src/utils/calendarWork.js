import { activeWorkAssignmentsOnDay, hasCrew, workSchedule } from "./workAssignments.js";
const workerName = assignment => {
  const person = Array.isArray(assignment.people) ? assignment.people[0] : assignment.people;
  return person?.name?.trim() || "Призначено — ім’я недоступне";
};

export function calendarWorkRows(event, day) {
  return (event.work_types || []).map(work => {
    const template = Array.isArray(work.work_type_templates) ? work.work_type_templates[0] : work.work_type_templates;
    const assignments = hasCrew(work) ? (day ? activeWorkAssignmentsOnDay(work, day) : workSchedule(work))
      : work.person_id == null ? [] : [work];
    return { id: work.id, name: template?.name?.trim() || "Назва роботи недоступна",
      date: hasCrew(work) ? day && assignments.length ? day : null : work.date || null,
      worker: [...new Map(assignments.map(row => [String(row.person_id), workerName(row)])).values()].join(", ") || "Непризначено" };
  });
}
export function calendarWorkSummary(event) {
  const names = [...new Set(calendarWorkRows(event).map(work => work.name))];
  return names.slice(0, 2).join(" · ") + (names.length > 2 ? ` · ще ${names.length - 2}` : "");
}
export function calendarProjectStatus(status) {
  return ["Ready", "Completed"].includes(status) ? "Завершено" : status === "In Process" ? "В процесі" : status === "Not Finished" ? "Не завершено" : status || "Статус не вказано";
}
