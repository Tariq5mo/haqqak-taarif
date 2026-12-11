function normalizeValueForCanonicalJson(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeValueForCanonicalJson(item));
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      const prop = obj[key];
      if (prop !== undefined) {
        sorted[key] = normalizeValueForCanonicalJson(prop);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Produces deterministic JSON with recursively sorted object keys
 * so JavaScript serialization matches PostgreSQL JSONB round-tripping.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalizeValueForCanonicalJson(value));
}
