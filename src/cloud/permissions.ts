import type { CloudRole, CloudSettings, Route } from '@/types/climbing';

export const CLOUD_ROLE_LABELS: Record<CloudRole, string> = {
  viewer: 'Sola lettura',
  friend: 'Amico (Gruppo)',
  admin: 'Admin',
};

export function canCreateRoute(
  settings: Pick<CloudSettings, 'role'>,
  cloudEnabled: boolean
): boolean {
  if (!cloudEnabled) {
    return true;
  }
  return settings.role === 'friend' || settings.role === 'admin';
}

export function canModifyRoute(
  route: Pick<Route, 'ownerDeviceId'>,
  settings: Pick<CloudSettings, 'role' | 'deviceId'>,
  cloudEnabled: boolean
): boolean {
  if (!cloudEnabled) {
    return true;
  }
  if (settings.role === 'admin') {
    return true;
  }
  if (settings.role !== 'friend') {
    return false;
  }
  if (!route.ownerDeviceId) {
    return true;
  }
  return route.ownerDeviceId === settings.deviceId;
}

export function canManageWallAndHolds(
  settings: Pick<CloudSettings, 'role'>,
  cloudEnabled: boolean
): boolean {
  if (!cloudEnabled) {
    return true;
  }
  return settings.role === 'admin';
}

export function computeMaxUpdatedAt(
  timestamps: ReadonlyArray<string | null | undefined>,
  fallback: string | null
): string | null {
  let best = fallback;
  let bestMs = fallback ? Date.parse(fallback) : Number.NEGATIVE_INFINITY;
  if (Number.isNaN(bestMs)) {
    bestMs = Number.NEGATIVE_INFINITY;
  }

  for (const ts of timestamps) {
    if (!ts) continue;
    const ms = Date.parse(ts);
    if (!Number.isNaN(ms) && ms > bestMs) {
      bestMs = ms;
      best = ts;
    }
  }
  return best;
}
