import { describe, expect, it } from '@jest/globals';
import {
  canCreateRoute,
  canGradeProject,
  canManageLists,
  canManageWallAndHolds,
  canModifyRoute,
  computeMaxUpdatedAt,
  normalizeRouteListIds,
  resolveMemberDisplayName,
} from './permissions';

describe('cloud permissions and sync cursor helpers', () => {
  it('allows full local access when cloud is not configured', () => {
    const viewer = { role: 'viewer' as const, deviceId: 'dev-1', userId: null };
    expect(canCreateRoute(viewer, false)).toBe(true);
    expect(
      canModifyRoute(
        { ownerDeviceId: 'dev-2', ownerUserId: 'user-2' },
        viewer,
        false
      )
    ).toBe(true);
    expect(canManageWallAndHolds(viewer, false)).toBe(true);
    expect(canManageLists(viewer, false)).toBe(true);
  });

  it('enforces viewer / friend / admin permissions when cloud is active', () => {
    const viewer = { role: 'viewer' as const, deviceId: 'dev-1', userId: null };
    const friend = {
      role: 'friend' as const,
      deviceId: 'dev-1',
      userId: 'user-1',
    };
    const admin = {
      role: 'admin' as const,
      deviceId: 'dev-admin',
      userId: 'user-admin',
    };

    expect(canCreateRoute(viewer, true)).toBe(false);
    expect(canCreateRoute(friend, true)).toBe(true);
    expect(canCreateRoute(admin, true)).toBe(true);

    expect(
      canModifyRoute(
        { ownerDeviceId: 'dev-1', ownerUserId: 'user-1' },
        viewer,
        true
      )
    ).toBe(false);
    expect(
      canModifyRoute({ ownerDeviceId: 'dev-1' }, viewer, true)
    ).toBe(false);

    expect(canManageWallAndHolds(viewer, true)).toBe(false);
    expect(canManageWallAndHolds(friend, true)).toBe(false);
    expect(canManageWallAndHolds(admin, true)).toBe(true);

    expect(canManageLists(viewer, true)).toBe(false);
    expect(canManageLists(friend, true)).toBe(false);
    expect(canManageLists(admin, true)).toBe(true);
  });

  it('supports cross-device ownerUserId ownership, legacy ownerDeviceId fallback, and admin override', () => {
    const friendOnPhone = {
      role: 'friend' as const,
      deviceId: 'dev-phone',
      userId: 'user-1',
    };
    const friendOnTablet = {
      role: 'friend' as const,
      deviceId: 'dev-tablet',
      userId: 'user-1',
    };
    const otherFriendSameDevice = {
      role: 'friend' as const,
      deviceId: 'dev-phone',
      userId: 'user-2',
    };
    const friendWithoutUserId = {
      role: 'friend' as const,
      deviceId: 'dev-phone',
      userId: null,
    };
    const admin = {
      role: 'admin' as const,
      deviceId: 'dev-admin',
      userId: 'user-admin',
    };

    // Account-owned route: same user can edit/delete across devices
    const userOwnedRoute = {
      ownerDeviceId: 'dev-phone',
      ownerUserId: 'user-1',
    };
    expect(canModifyRoute(userOwnedRoute, friendOnPhone, true)).toBe(true);
    expect(canModifyRoute(userOwnedRoute, friendOnTablet, true)).toBe(true);

    // Different user on the same physical device cannot edit another account's route
    expect(canModifyRoute(userOwnedRoute, otherFriendSameDevice, true)).toBe(
      false
    );
    expect(canModifyRoute(userOwnedRoute, friendWithoutUserId, true)).toBe(
      false
    );

    // Legacy routes without ownerUserId fall back to ownerDeviceId
    const legacyOwnDeviceRoute = {
      ownerDeviceId: 'dev-phone',
      ownerUserId: undefined,
    };
    const legacyOtherDeviceRoute = {
      ownerDeviceId: 'dev-other',
      ownerUserId: undefined,
    };
    const legacyUnownedRoute = {
      ownerDeviceId: undefined,
      ownerUserId: undefined,
    };
    expect(canModifyRoute(legacyOwnDeviceRoute, friendOnPhone, true)).toBe(
      true
    );
    expect(canModifyRoute(legacyOwnDeviceRoute, friendOnTablet, true)).toBe(
      false
    );
    expect(canModifyRoute(legacyOtherDeviceRoute, friendOnPhone, true)).toBe(
      false
    );
    expect(canModifyRoute(legacyUnownedRoute, friendOnPhone, true)).toBe(true);

    // Admin can always modify/delete any route regardless of ownerUserId or ownerDeviceId
    expect(canModifyRoute(userOwnedRoute, admin, true)).toBe(true);
    expect(canModifyRoute(legacyOwnDeviceRoute, admin, true)).toBe(true);
    expect(canModifyRoute(legacyOtherDeviceRoute, admin, true)).toBe(true);
    expect(canModifyRoute(legacyUnownedRoute, admin, true)).toBe(true);
  });

  it('controls project grading permissions for pure and partial projects', () => {
    const viewer = { role: 'viewer' as const };
    const friend = { role: 'friend' as const };
    const admin = { role: 'admin' as const };

    const pureProject = { gradeFont: '?' as const };
    const partialSecondaryProject = {
      gradeFont: '7A' as const,
      secondaryGradeFont: '?' as const,
    };
    const partialPrimaryProject = {
      gradeFont: '?' as const,
      secondaryGradeFont: '7B' as const,
    };
    const gradedBoulder = { gradeFont: '6C' as const };
    const gradedGiro = {
      gradeFont: '7A' as const,
      secondaryGradeFont: '7B' as const,
    };

    // Offline / cloud not configured
    expect(canGradeProject(pureProject, viewer, false)).toBe(true);
    expect(canGradeProject(partialSecondaryProject, viewer, false)).toBe(true);
    expect(canGradeProject(partialPrimaryProject, viewer, false)).toBe(true);
    expect(canGradeProject(gradedBoulder, admin, false)).toBe(false);
    expect(canGradeProject(gradedGiro, admin, false)).toBe(false);

    // Cloud active
    expect(canGradeProject(pureProject, viewer, true)).toBe(false);
    expect(canGradeProject(pureProject, friend, true)).toBe(true);
    expect(canGradeProject(pureProject, admin, true)).toBe(true);

    expect(canGradeProject(partialSecondaryProject, viewer, true)).toBe(false);
    expect(canGradeProject(partialSecondaryProject, friend, true)).toBe(true);
    expect(canGradeProject(partialSecondaryProject, admin, true)).toBe(true);

    expect(canGradeProject(partialPrimaryProject, viewer, true)).toBe(false);
    expect(canGradeProject(partialPrimaryProject, friend, true)).toBe(true);
    expect(canGradeProject(partialPrimaryProject, admin, true)).toBe(true);

    expect(canGradeProject(gradedBoulder, viewer, true)).toBe(false);
    expect(canGradeProject(gradedBoulder, friend, true)).toBe(false);
    expect(canGradeProject(gradedBoulder, admin, true)).toBe(false);

    expect(canGradeProject(gradedGiro, friend, true)).toBe(false);
    expect(canGradeProject(gradedGiro, admin, true)).toBe(false);
  });

  it('resolves cloud member display name with role fallbacks', () => {
    expect(resolveMemberDisplayName('  Lorenzo  ', 'admin')).toBe('Lorenzo');
    expect(resolveMemberDisplayName('Marco', 'friend')).toBe('Marco');
    expect(resolveMemberDisplayName('   ', 'admin')).toBe('Admin');
    expect(resolveMemberDisplayName('', 'friend')).toBe('Amico');
    expect(resolveMemberDisplayName(undefined, 'friend')).toBe('Amico');
    expect(resolveMemberDisplayName(null, 'admin')).toBe('Admin');
  });

  it('deduplicates and trims route list IDs while preserving order', () => {
    expect(
      normalizeRouteListIds(['r1', ' r2 ', 'r1', '', '   ', 'r3', 'r2'])
    ).toEqual(['r1', 'r2', 'r3']);
    expect(normalizeRouteListIds([])).toEqual([]);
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
