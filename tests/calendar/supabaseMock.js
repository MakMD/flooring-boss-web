import { events, assignments } from './fixtures.mjs';
const people = [
  { id: 1, name: 'Test Installer One', status: 'active' },
  { id: 2, name: 'Test Installer Two', status: 'active' },
  { id: 3, name: 'Inactive Test Installer', status: 'inactive' },
];
let fail = false;
export function failCalendar(value) { fail = value; }
// Read-only mock adapter. No real Supabase client, auth, Storage or network.
export const supabase = {
  from(table) {
    let rows = table === 'addresses' ? [...events] : table === 'work_types' ? [...assignments] : table === 'people' ? [...people] : [];
    let selection = '';
    let one = false;
    let page = null;
    const query = {
      select(value) { selection = value; return query; },
      eq(field, value) { rows = rows.filter(row => field.split('.').reduce((item, key) => item?.[key], row) === value); return query; },
      gte(field, value) { rows = rows.filter(row => field.split('.').reduce((item, key) => item?.[key], row) >= value); return query; },
      lte(field, value) { rows = rows.filter(row => field.split('.').reduce((item, key) => item?.[key], row) <= value); return query; },
      abortSignal() { return query; },
      in(field, values) { rows = rows.filter(row => values.includes(row[field])); return query; },
      maybeSingle() { return rows.length ? query.single() : Promise.resolve({ data: null, error: null }); },
      single() { one = true; return query; },
      order() { return query; }, not() { return query; }, or() { return query; }, range(from, to) { page = [from, to + 1]; return query; },
      then(resolve, reject) {
        const failed = fail && selection.includes('work_types');
        return new Promise(done => setTimeout(() => done({ data: failed ? null : one ? rows[0] ?? null : page ? rows.slice(...page) : rows, error: failed || (one && !rows.length) ? new Error('Synthetic error') : null }), 30)).then(resolve, reject);
      },
    };
    return query;
  },
  channel() { const channel = { on: () => channel, subscribe: () => channel }; return channel; },
  removeChannel() {},
};
