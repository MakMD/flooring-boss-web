import assert from "node:assert/strict";
import test from "node:test";
import { notificationMentionsAddress, visibleWorkerNotifications, workerNotificationDay, workerNotificationTask } from "../src/utils/workerNotifications.js";

const tasks = [
  { id: 1, address_id: 4, address: "100 QA Drive (Unit 2)", task_name: "Install" },
  { id: 2, address_id: 4, address: "100 QA Drive (Unit 2)", task_name: "Repair" },
];

test("explicit links resolve only assigned addresses and prefer the named job", () => {
  assert.equal(workerNotificationTask({ link: "/address/4", message: "Repair scheduled" }, tasks)?.id, 2);
  assert.equal(workerNotificationTask({ link: "/address/9", message: tasks[0].address }, tasks), undefined);
  assert.equal(workerNotificationTask({ link: "/address/4", message: "Schedule changed" }, tasks), undefined);
  assert.equal(workerNotificationTask({ link: "/address/4?work=2", message: "Install changed" }, tasks)?.id, 2);
  assert.equal(workerNotificationTask({ link: "/address/4#work-date-1", message: "Repair changed" }, tasks)?.id, 1);
  assert.equal(workerNotificationTask({ link: "/address/4?work=9", message: "Repair changed" }, tasks), undefined);
  assert.equal(workerNotificationTask({ message: "На адресі 100 QA Drive (Unit 2): Repair." }, tasks)?.id, 2);
});

test("general notices and address notices for the worker are kept without partial matches", () => {
  const general = { id: 1, title: "Оновлення правил" };
  const own = { id: 2, message: "Зміна на адресі 100 QA Drive (Unit 2)." };
  const unrelated = { id: 3, message: "Зміна на адресі 1100 QA Drive (Unit 2)." };
  assert.equal(notificationMentionsAddress(unrelated, tasks[0].address), false);
  assert.equal(notificationMentionsAddress(general, " "), false);
  assert.deepEqual(visibleWorkerNotifications([general, own, unrelated], tasks), [general, own]);
  const old = { user_id: "worker-1", link: "/address/9" };
  const someoneElse = { ...old, user_id: "worker-2" };
  assert.deepEqual(visibleWorkerNotifications([old, someoneElse], tasks, "worker-1"), [old]);
});

test("a notification opens the relevant assignment day, even when periods arrive out of order", () => {
  const task = { date: "2026-12-02", schedulePeriods: [
    { start: "2026-12-15", end: "2026-12-16" },
    { start: "2026-12-01", end: "2026-12-04" },
    { start: "2026-12-10", end: "2026-12-11" },
  ] };
  assert.equal(workerNotificationDay(task, "2026-12-03"), "2026-12-03");
  assert.equal(workerNotificationDay(task, "2026-12-08"), "2026-12-10");
  assert.equal(workerNotificationDay(task, "2026-12-20"), "2026-12-16");
  assert.equal(workerNotificationDay({ date: task.date }, "2026-12-08"), task.date);
  assert.equal(workerNotificationDay(task, "2026-12-03", { link: "/address/5?day=2026-12-16" }), "2026-12-16");
  assert.equal(workerNotificationDay(task, "2026-12-03", { link: "/address/5?day=2026-12-13" }), "2026-12-03");
});
