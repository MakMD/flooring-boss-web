const completed = status => ["Ready", "Completed", "completed"].includes(status);

// Calendar keys are Calgary civil dates (YYYY-MM-DD).
// Legacy date fallback is optional because existing screens differ.
export function activeWorkAssignmentsOnDay(work, day, { legacyOrderDate } = {}) {
  if (completed(work.status)) return [];
  if (work.assignment_mode === "crew") {
    return (work.work_assignments ?? []).filter(assignment =>
      assignment.status === "active" &&
      assignment.start_date <= day && day <= assignment.end_date,
    );
  }

  const date = work.date || legacyOrderDate;
  if (work.person_id == null || !date || date !== day) return [];
  return [{
    work_type_id: work.id,
    person_id: work.person_id,
    start_date: date,
    end_date: date,
    status: "active",
  }];
}
