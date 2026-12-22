import { readCalendarPages } from "./calendarPagination.js";

export async function privateSchedule(client, personId, withAssignments) {
  const rows = await readCalendarPages((from, to) =>
    client.rpc("worker_schedule_private", { target_person: personId })
      .order("job_id").range(from, to)
  );
  const tasks = [];
  const assignments = [];
  for (const { task, periods } of rows) {
    if (task.primary) tasks.push(task);
    if (withAssignments) {
      for (const period of periods) assignments.push({ ...period, work_types: task });
    }
  }
  return { tasks, assignments };
}
