export type ReadEnvironment = (name: string) => string | undefined;

export function namedApiKey(
  serializedKeys: string | undefined,
  name: string,
): string | undefined {
  if (!serializedKeys) return undefined;

  try {
    const keys: unknown = JSON.parse(serializedKeys);
    if (!keys || typeof keys !== "object" || !Object.hasOwn(keys, name)) {
      return undefined;
    }
    const key = (keys as Record<string, unknown>)[name];
    return typeof key === "string" ? key.trim() || undefined : undefined;
  } catch {
    return undefined;
  }
}

export function publicApiKey(env: ReadEnvironment): string | undefined {
  return env("SUPABASE_PUBLISHABLE_KEY")?.trim() ||
    namedApiKey(env("SUPABASE_PUBLISHABLE_KEYS"), "default") ||
    env("SUPABASE_ANON_KEY")?.trim();
}
