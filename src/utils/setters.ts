/**
 * Pure helpers for parsing, formatting, deduplicating, and matching multiple setters
 * stored in a route's `setterName` string (comma-separated, e.g. "Lorenzo, Marco").
 */

export function normalizeSetterKey(name: string): string {
  return name.trim().toLowerCase();
}

export function parseSetterNames(raw?: string | null): string[] {
  if (!raw || typeof raw !== 'string') {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function formatSetterNames(names: readonly string[]): string {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of names) {
    for (const part of parseSetterNames(raw)) {
      const key = part.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      clean.push(part);
    }
  }
  return clean.join(', ');
}

export function mergeUniqueSetterNames(
  ...groups: ReadonlyArray<readonly (string | null | undefined)[]>
): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const group of groups) {
    for (const item of group) {
      for (const parsed of parseSetterNames(item)) {
        const key = parsed.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(parsed);
      }
    }
  }
  return merged;
}

export function routeHasSetter(
  routeSetterName?: string | null,
  targetSetter?: string | null
): boolean {
  const normalizedTarget = targetSetter?.trim().toLowerCase() ?? '';
  if (!normalizedTarget) {
    return false;
  }
  return parseSetterNames(routeSetterName).some(
    (name) => name.toLowerCase() === normalizedTarget
  );
}

export function routeMatchesAnySetter(
  routeSetterName: string | null | undefined,
  normalizedTargets: ReadonlySet<string>
): boolean {
  if (normalizedTargets.size === 0) {
    return true;
  }
  return parseSetterNames(routeSetterName).some((name) =>
    normalizedTargets.has(name.toLowerCase())
  );
}
