import { activeWorkAssignmentsOnDay, dayInPeriod, hasCrew, workSchedule } from "./workAssignments.js";
import { workDisplayName } from "./workDetails.js";
const workerName = assignment => {
  const person = Array.isArray(assignment.people) ? assignment.people[0] : assignment.people;
  return person?.name?.trim() || "Призначено — ім’я недоступне";
};
const workName = work => workDisplayName(work, "Назва роботи недоступна");

export function calendarDayProjects(events, day, { onlyUnassigned = false } = {}) {
  return events.flatMap(event => {
    const works = event.work_types ?? [];
    const dayWorks = works.flatMap(work => {
      const assignments = workSchedule(work, { legacyOrderDate: event.date });
      const assignees = [...new Map(assignments
        .filter(row => dayInPeriod(day, row.start_date, row.end_date))
        .map(row => [String(row.person_id), { id: String(row.person_id), name: workerName(row) }])).values()];
      const scheduled = assignments.length ? assignees.length > 0 : (work.date || event.date) === day;
      if (!scheduled || (onlyUnassigned && assignees.length)) return [];
      return [{
        id: work.id, name: workName(work), date: day, assignees,
        worker: assignees.map(person => person.name).join(", ") || "Непризначено",
      }];
    });
    if (!dayWorks.length && (works.length || event.date !== day)) return [];
    return [{ ...event, calendarDay: day, dayWorks }];
  });
}

export function groupCalendarDayWorks(projects) {
  const groups = new Map();
  const unassigned = [];
  for (const project of projects) {
    for (const work of project.dayWorks) {
      const entry = { project, work };
      if (!work.assignees.length) unassigned.push(entry);
      for (const person of work.assignees) {
        if (!groups.has(person.id)) groups.set(person.id, { ...person, entries: [] });
        groups.get(person.id).entries.push(entry);
      }
    }
  }
  const sorted = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, "uk"));
  if (unassigned.length) sorted.push({ id: null, name: "Непризначені роботи", entries: unassigned });
  return sorted;
}

export function calendarDayPeople(people, projects) {
  const assignments = new Map(groupCalendarDayWorks(projects)
    .filter(group => group.id != null)
    .map(group => [String(group.id), group.entries]));

  return people.map(person => {
    const entries = assignments.get(String(person.id)) ?? [];
    return { ...person, entries, workCount: entries.length };
  })
    .sort((a, b) => b.workCount - a.workCount ||
      (a.name || "").localeCompare(b.name || "", "uk"));
}

export function groupDayPeopleByAddress(people) {
  const groups = new Map();
  const available = [];
  for (const person of people) {
    if (!person.entries.length) {
      available.push(person);
      continue;
    }
    for (const entry of person.entries) {
      const address = entry.project.address?.trim();
      const key = address ? "address:" + address.toLocaleLowerCase("uk").replace(/\s+/g, " ") : "project:" + entry.project.id;
      if (!groups.has(key)) groups.set(key, { key, label: address || "Адреса не вказана", people: new Map() });
      const group = groups.get(key);
      if (!group.people.has(person.id)) group.people.set(person.id, { ...person, entries: [], workCount: 0 });
      const member = group.people.get(person.id);
      member.entries.push(entry);
      member.workCount++;
    }
  }
  const byAddress = [...groups.values()].map(group => ({ ...group, people: [...group.people.values()] }));
  byAddress.sort((a, b) => a.label.localeCompare(b.label, "uk", { numeric: true }));
  return [...byAddress, { key: "available", label: "Без робіт", people: available }];
}

export function calendarPrintPersonName(name) {
  if (!name) return "Ім’я недоступне";
  if (name !== name.toLocaleUpperCase("uk")) return name;
  return name.toLocaleLowerCase("uk").replace(/(^|[\s’'-])(\p{L})/gu,
    (_, separator, initial) => separator + initial.toLocaleUpperCase("uk"));
}

export function calendarWorkRows(event, day) {
  if (event.dayWorks) return event.dayWorks;
  return (event.work_types || []).map(work => {
    const assignments = hasCrew(work) ? (day ? activeWorkAssignmentsOnDay(work, day) : workSchedule(work))
      : work.person_id == null ? [] : [work];
    return { id: work.id, name: workName(work),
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
