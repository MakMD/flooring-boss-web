export async function readCalendarPages(queryForRange, size = 250) {
  const result = [];
  for (let offset = 0; ; ) {
    const { data, error } = await queryForRange(offset, offset + size - 1);
    if (error) throw error;
    if (!data?.length) return result;
    result.push(...data);
    offset += data.length;
  }
}

export async function mergeCalendarProjects(primary, ids, fetchBatch) {
  const projects = new Map(primary.map(project => [String(project.id), project]));
  const missing = [...new Set(ids.map(String))].filter(id => !projects.has(id));
  for (let offset = 0; offset < missing.length; offset += 50) {
    for (const project of await fetchBatch(missing.slice(offset, offset + 50))) {
      projects.set(String(project.id), project);
    }
  }
  return [...projects.values()];
}
