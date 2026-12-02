import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarAssignments, assignmentOverview } from '../src/utils/activeAssignments.js';

const task = (id, date, extra = {}) => ({ id, date, person_id: 1, status: 'In Process',
  addresses: {id: 1, date: '2000-01-01', status: 'In Process', is_deleted: false}, ...extra });
test('Calendar uses work dates inclusively without order-date fallback', () => {
  const rows = [task(1,'2026-11-16'),task(2,'2026-11-22'),task(3,'2026-11-23'),task(4,null),task(5,'2026-11-15')];
  assert.deepEqual(calendarAssignments(rows,'2026-11-16','2026-11-22').map(t=>t.id),[1,2]);
  assert.deepEqual(calendarAssignments(rows,'2026-11-22','2026-11-22').map(t=>t.id),[2]);
  assert.deepEqual(calendarAssignments(rows,'2026-12-01','2026-12-01'),[]);
  assert.equal(calendarAssignments([task(7,'2026-11-16',{date:null})],'2026-11-16','2026-11-16').length,0);
});
test('Completed by worker or admin, deleted, unassigned and completed projects are excluded', () => {
  const rows = [task(1,'2026-11-16'),task(2,'2026-11-16',{status:'Ready'}),task(3,'2026-11-16',{status:'Completed'}),
    task(4,'2026-11-16',{person_id:null}),task(5,'2026-11-16',{addresses:{date:'2026-11-16',is_deleted:true}}),
    task(6,'2026-11-16',{addresses:{date:'2026-11-16',is_deleted:false,status:'Ready'}})];
  assert.deepEqual(calendarAssignments(rows,'2026-11-16','2026-11-22').map(t=>t.id),[1]);
});


test('overview counts unique active work rows across days and excludes completed projects outside calendar', () => {
  const day = '2026-11-16';
  const active = task(1, day);
  const fallback = task(2, null, { addresses: { ...active.addresses, date: '2026-11-17' } });
  const closed = task(3, day, { addresses: { ...active.addresses, status: 'Completed' } });
  const rows = [active, active, fallback, closed, task(4, day, { status: 'Completed' })];
  const today = new Date('2026-11-16T19:00:00Z');
  const result = assignmentOverview(rows, { now: today });
  assert.equal(result.count, 2);
  assert.deepEqual(result.groups.map(group => [group.date, group.tasks.map(item => item.id)]),
    [[day, [1]], ['2026-11-17', [2]]]);
  assert.equal(assignmentOverview(rows, { start: day, end: day }).count, 1);
});
