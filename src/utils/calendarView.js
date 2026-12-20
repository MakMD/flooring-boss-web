import { hasCrew } from "./workAssignments.js";
import { activeWorkAssignmentsOnDay } from "./workAssignments.js";
import { calendarWorkRows } from "./calendarWork.js";
import { assignmentWindow } from "./activeAssignments.js";

// DatePicker uses a local Date as a calendar-date carrier, not an instant.
export function calendarDate(key) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

export function calgaryToday(now = new Date()) {
  return calendarDate(assignmentWindow(now).today);
}

export function calendarDays(key, mode = "week") {
  if (mode === "day") return [key];
  const date = new Date(`${key}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(date);
    day.setUTCDate(date.getUTCDate() + index);
    return day.toISOString().slice(0, 10);
  });
}

export function calendarWorkers(event) {
  const names = new Map();
  if (event.dayWorks) {
    for (const work of event.dayWorks) {
      for (const person of work.assignees) names.set(person.id, person.name);
    }
    return [...names.values()];
  }
  for (const work of event.work_types || []) {
    const assignments = hasCrew(work)
      ? activeWorkAssignmentsOnDay(work, event.calendarDay || event.date)
      : work.person_id == null ? [] : [work];
    for (const assignment of assignments) {
      const person = Array.isArray(assignment.people) ? assignment.people[0] : assignment.people;
      const key = String(assignment.person_id);
      const name = person?.name?.trim();
      if (name || !names.has(key)) names.set(key, name || "Призначено — ім’я недоступне");
    }
  }
  return [...names.values()];
}

export function calendarSummary(events, days) {
  return {
    total: events.length,
    // Retain the existing Ready exclusion from the assignment badge.
    unassigned: events.filter(event => calendarUnassigned(event, days)).length,
  };
}

export function calendarUnassigned(event, days) {
  if (["Ready", "Completed"].includes(event.status)) return false;
  const jobs = event.work_types ?? [];
  const pending = jobs.filter(work => !["Ready", "Completed"].includes(work.status));
  if (jobs.length && !pending.length) return false;
  if (event.dayWorks) {
    return !event.dayWorks.length || event.dayWorks.some(row =>
      !row.assignees.length && (!jobs.length || pending.some(work => work.id === row.id)));
  }
  // A worker on one job must not hide a different job that still needs a person.
  const scope = days?.length ? days : [event.calendarDay || event.date];
  if (pending.some(work => work.person_id == null && !hasCrew(work) &&
      scope.includes(work.date || event.date))) return true;
  return !scope.some(calendarDay => calendarWorkers({ ...event, calendarDay, work_types: pending }).length > 0);
}

// Split only an explicit trailing city; never discard unit or street text.
export function calendarAddress(address) {
  const full = String(address || "Unknown address").trim();
  const match = full.match(/^(.*),\s*((?:Edmonton|Calgary|Spruce Grove|St\.? Albert|Leduc|Beaumont|Stony Plain|Sherwood Park)(?:,?\s+AB)?(?:\s+[A-Z]\d[A-Z]\s?\d[A-Z]\d)?)$/i);
  return match ? { street: match[1], city: match[2] } : { street: full, city: "" };
}

export function calendarFilterOptions(events, projectTab, selected, getValue) {
  // Keep a selected option visible even when the new period has no match.
  const values = new Set(["All", selected]);
  for (const event of events) {
    if (event.project_type !== projectTab) continue;
    const value = getValue(event);
    if (value) values.add(value);
  }
  return [...values].sort();
}

export function calendarOrderNumber(project) {
  return project.source_work_order_number || project.work_order_number;
}

export function calendarOrderDate(project) {
  return project.source_address_id != null ? project.source_order_date : project.date;
}

export function filterCalendarEvents(events, { projectTab, searchQuery, selectedBuilder, selectedStore, selectedStatus, onlyUnassigned = false, days }) {
  const query = searchQuery.toLowerCase().trim();
  return events.filter((event) => event.project_type === projectTab &&
    (!query || [event.address, event.builders?.name, event.stores?.name, event.work_order_number, event.source_work_order_number,
      ...calendarWorkRows(event).flatMap(work => [work.name, work.worker])]
      .some((value) => String(value ?? "").toLowerCase().includes(query))) &&
    (selectedBuilder === "All" || event.builders?.name === selectedBuilder) &&
    (selectedStore === "All" || event.stores?.name === selectedStore) &&
    (selectedStatus === "All" || event.status === selectedStatus) &&
    (!onlyUnassigned || calendarUnassigned(event, days)));
}


export function calendarProjectsOnDay(events, date) {
  return events.filter(event => event.date === date || (event.work_types ?? []).some(work =>
    hasCrew(work) && activeWorkAssignmentsOnDay(work, date).length > 0,
  )).map(event => ({ ...event, calendarDay: date }));
}
