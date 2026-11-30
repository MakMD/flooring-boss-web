const unsupportedClients = new WeakSet();

export async function withWorkTypeArchive(client, query) {
  if (!unsupportedClients.has(client)) {
    const result = await query(true);
    const { error } = result;
    const missingColumn = ["42703", "PGRST204"].includes(error?.code) &&
      /is_archived/i.test(error.message || "");
    if (!missingColumn) return { ...result, archiveSupported: true };
    unsupportedClients.add(client);
  }
  return { ...await query(false), archiveSupported: false };
}
