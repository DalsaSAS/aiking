import { describe, expect, it } from '@jest/globals';
import {
  canCreateRoute,
  canManageWallAndHolds,
  canModifyRoute,
  computeMaxUpdatedAt,
} from './permissions';

describe('cloud permissions and sync cursor helpers', () => {
  it('allows full local access when cloud is not configured', () => {
    const viewer = { role: 'viewer' as const, deviceId: 'dev-1' };
    expect(canCreateRoute(viewer, false)).toBe(true);
    expect(canModifyRoute({ ownerDeviceId: 'dev-2' }, viewer, false)).toBe(true);
    expect(canManageWallAndHolds(viewer, false)).toBe(true);
  });

  it('enforces viewer / friend / admin permissions when cloud is active', () => {
    const viewer = { role: 'viewer' as const, deviceId: 'dev-1' };
    const friend = { role: 'friend' as const, deviceId: 'dev-1' };
    const admin = { role: 'admin' as const, deviceId: 'dev-admin' };

    expect(canCreateRoute(viewer, true)).toBe(false);
    expect(canCreateRoute(friend, true)).toBe(true);
    expect(canCreateRoute(admin, true)).toBe(true);

    expect(canModifyRoute({ ownerDeviceId: 'dev-1' }, viewer, true)).toBe(false);
    expect(canModifyRoute({ ownerDeviceId: 'dev-1' }, friend, true)).toBe(true);
    expect(canModifyRoute({ ownerDeviceId: 'dev-2' }, friend, true)).toBe(false);
    expect(canModifyRoute({ ownerDeviceId: undefined }, friend, true)).toBe(true);
    expect(canModifyRoute({ ownerDeviceId: 'dev-2' }, admin, true)).toBe(true);

    expect(canManageWallAndHolds(viewer, true)).toBe(false);
    expect(canManageWallAndHolds(friend, true)).toBe(false);
    expect(canManageWallAndHolds(admin, true)).toBe(true);
  });

  it('computes the latest valid ISO timestamp cursor', () => {
    const result = computeMaxUpdatedAt(
      [
        '2026-12-10T10:00:00.000Z',
        null,
        '2026-12-17T22:15:30.000Z',
        'not-a-date',
        '2026-12-15T08:00:00.000Z',
      ],
      '2026-12-01T00:00:00.000Z'
    );
    expect(result).toBe('2026-12-17T22:15:30.000Z');
  });
});
