import assert from "node:assert/strict";
import test from "node:test";
import { notificationMentionsAddress, visibleWorkerNotifications, workerNotificationTask } from "../src/utils/workerNotifications.js";

const tasks = [
  { id: 1, address_id: 4, address: "100 QA Drive (Unit 2)", task_name: "Install" },
  { id: 2, address_id: 4, address: "100 QA Drive (Unit 2)", task_name: "Repair" },
];

test("explicit links resolve only assigned addresses and prefer the named job", () => {
  assert.equal(workerNotificationTask({ link: "/address/4", message: "Repair scheduled" }, tasks)?.id, 2);
  assert.equal(workerNotificationTask({ link: "/address/9", message: tasks[0].address }, tasks), undefined);
  assert.equal(workerNotificationTask({ message: "На адресі 100 QA Drive (Unit 2): Repair." }, tasks)?.id, 2);
});

test("general notices and address notices for the worker are kept without partial matches", () => {
  const general = { id: 1, title: "Оновлення правил" };
  const own = { id: 2, message: "Зміна на адресі 100 QA Drive (Unit 2)." };
  const unrelated = { id: 3, message: "Зміна на адресі 1100 QA Drive (Unit 2)." };
  assert.equal(notificationMentionsAddress(unrelated, tasks[0].address), false);
  assert.equal(notificationMentionsAddress(general, " "), false);
  assert.deepEqual(visibleWorkerNotifications([general, own, unrelated], tasks), [general, own]);
});
