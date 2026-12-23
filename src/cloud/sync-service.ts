import { WALL_LEFT_ID, WALL_SECONDARY_ID } from '@/constants';
import {
  applyCloudPullBatch,
  clearLocalUserRouteStates,
  clearSyncQueue,
  enqueueSyncItem,
  getCloudSetter,
  getCloudSettings,
  getRouteFlags,
  getRouteList,
  getRouteWithSteps,
  getSyncQueueCount,
  getWalls,
  listAllRoutesWithSteps,
  listCloudSetters,
  listHolds,
  listLocalMarkedRouteStates,
  listRouteLists,
  listSyncQueue,
  readWallPhotoForCloud,
  removeSyncQueueItem,
  saveCloudSettingsPatch,
  type CloudPullBatch,
} from '@/db/repository';
import type {
  CloudMember,
  CloudRole,
  CloudSetter,
  FontGrade,
  RouteList,
  RouteWithSteps,
  UserRouteState,
} from '@/types/climbing';
import { isCloudConfigured } from './config';
import { computeMaxUpdatedAt, normalizeRouteListIds } from './permissions';
import {
  adminDeleteCloudUser,
  adminRenameCloudUser,
  adminResetCloudUserPassword,
  adminSetCloudUserRole,
  fetchCloudHolds,
  fetchCloudLists,
  fetchCloudRoutes,
  fetchCloudSetters,
  fetchCloudUserRouteStates,
  fetchCloudUsers,
  fetchCloudWallImage,
  fetchCloudWalls,
  loginCloudUser,
  logoutCloudUser,
  mergeCloudUserRouteStates,
  pushCloudHoldsReplace,
  pushCloudListDelete,
  pushCloudListUpsert,
  pushCloudProjectGrade,
  pushCloudRouteDelete,
  pushCloudRouteUpsert,
  pushCloudSecondaryWallDelete,
  pushCloudSetterDelete,
  pushCloudSetterUpsert,
  pushCloudUserRouteState,
  pushCloudWallUpsert,
  registerCloudUser,
  verifyCloudSession,
  type CloudListRow,
  type CloudRouteRow,
  type CloudSetterRow,
  type CloudUserInfo,
  type CloudUserRouteStateRow,
  type CloudUserRow,
} from './supabase-client';

export type { CloudUserInfo };

export interface SyncResult {
  synced: boolean;
  pushed: number;
  pulledRoutes: number;
  removedRoutes: number;
  pulledHolds: number;
  pendingCount: number;
  error?: string;
}

let activeSyncPromise: Promise<SyncResult> | null = null;
let activeSyncGen = 0;
let sessionGeneration = 0;

function mapCloudRouteRowToRouteWithSteps(row: CloudRouteRow): RouteWithSteps {
  const rawSteps = Array.isArray(row.steps_json) ? row.steps_json : [];
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    gradeFont: row.grade_font,
    ...(row.secondary_grade_font
      ? { secondaryGradeFont: row.secondary_grade_font }
      : {}),
    footRule: row.foot_rule,
    ...(row.setter_name ? { setterName: row.setter_name } : {}),
    ...(row.notes ? { notes: row.notes } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.owner_device_id ? { ownerDeviceId: row.owner_device_id } : {}),
    ...(row.owner_user_id ? { ownerUserId: row.owner_user_id } : {}),
    steps: rawSteps.map((step) => ({
      ...step,
      routeId: row.id,
    })),
  };
}

function mapCloudListRowToRouteList(row: CloudListRow): RouteList {
  const rawRouteIds = Array.isArray(row.route_ids_json)
    ? row.route_ids_json.filter((id): id is string => typeof id === 'string')
    : [];
  return {
    id: row.id,
    name: row.name,
    routeIds: normalizeRouteListIds(rawRouteIds),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCloudUserRowToCloudMember(row: CloudUserRow): CloudMember {
  return {
    deviceId: row.id,
    userId: row.id,
    displayName: row.username,
    role: row.role === 'admin' ? 'admin' : 'friend',
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
  };
}

function mapCloudUserRouteStateRowToUserRouteState(
  row: CloudUserRouteStateRow
): UserRouteState {
  return {
    routeId: row.route_id,
    isCompleted: Boolean(row.is_completed),
    isFavorite: Boolean(row.is_favorite),
    updatedAt: row.updated_at,
  };
}

function mapCloudSetterRowToCloudSetter(row: CloudSetterRow): CloudSetter {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function isAuthorizationError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  if (code === '42501') {
    return true;
  }
  const msg = error.message.toLowerCase();
  return (
    msg.includes('sessione non valida') ||
    msg.includes('nome utente o password') ||
    msg.includes('pin non valido') ||
    msg.includes("solo l'admin") ||
    msg.includes('puoi modificare solo') ||
    msg.includes('puoi eliminare solo') ||
    msg.includes('già stato gradato') ||
    msg.includes('solo il grado mancante') ||
    msg.includes('tracciato non trovato') ||
    msg.includes('seleziona un grado valido') ||
    msg.includes('42501')
  );
}

export async function registerCloudAccount(
  username: string,
  password: string
): Promise<CloudUserInfo> {
  if (!isCloudConfigured()) {
    throw new Error(
      'Configura prima SUPABASE_URL e SUPABASE_ANON_KEY in src/cloud/config.ts.'
    );
  }

  const trimmedUsername = username.trim();
  const settings = await getCloudSettings();
  const res = await registerCloudUser(
    trimmedUsername,
    password,
    settings.deviceId
  );

  const marked = await listLocalMarkedRouteStates();

  sessionGeneration += 1;
  await saveCloudSettingsPatch({
    sessionToken: res.token,
    userId: res.user.id,
    username: res.user.username,
    defaultSetterName: res.user.username,
    role: res.user.role,
    lastSyncedAt: null,
  });

  if (marked.length > 0) {
    try {
      await mergeCloudUserRouteStates(res.token, marked);
    } catch {
      for (const item of marked) {
        await enqueueSyncItem({
          entityType: 'route_state',
          entityId: item.routeId,
          action: 'upsert',
        });
      }
    }
  }

  await syncWithCloud(true);
  return res.user;
}

export async function loginCloudAccount(
  username: string,
  password: string
): Promise<CloudUserInfo> {
  if (!isCloudConfigured()) {
    throw new Error(
      'Configura prima SUPABASE_URL e SUPABASE_ANON_KEY in src/cloud/config.ts.'
    );
  }

  const trimmedUsername = username.trim();
  const settings = await getCloudSettings();
  const wasViewer = settings.role === 'viewer';

  const res = await loginCloudUser(
    trimmedUsername,
    password,
    settings.deviceId
  );

  const marked = wasViewer ? await listLocalMarkedRouteStates() : [];

  sessionGeneration += 1;
  if (!wasViewer && settings.userId !== res.user.id) {
    await clearSyncQueue();
    await clearLocalUserRouteStates();
  }

  await saveCloudSettingsPatch({
    sessionToken: res.token,
    userId: res.user.id,
    username: res.user.username,
    defaultSetterName: res.user.username,
    role: res.user.role,
    lastSyncedAt: null,
  });

  if (wasViewer && marked.length > 0) {
    try {
      await mergeCloudUserRouteStates(res.token, marked);
    } catch {
      for (const item of marked) {
        await enqueueSyncItem({
          entityType: 'route_state',
          entityId: item.routeId,
          action: 'upsert',
        });
      }
    }
  }

  await syncWithCloud(true);
  return res.user;
}

export async function logoutCloudAccount(): Promise<void> {
  const settings = await getCloudSettings();
  const token = settings.sessionToken.trim();
  sessionGeneration += 1;

  if (token && isCloudConfigured()) {
    await logoutCloudUser(token).catch(() => {});
  }

  await saveCloudSettingsPatch({
    sessionToken: '',
    userId: null,
    username: '',
    defaultSetterName: '',
    role: 'viewer',
  });
  await clearSyncQueue();
  await clearLocalUserRouteStates();
}

async function requireAdminSessionToken(): Promise<string> {
  if (!isCloudConfigured()) {
    throw new Error('Cloud Supabase non configurato.');
  }
  const settings = await getCloudSettings();
  const token = settings.sessionToken.trim();
  if (settings.role !== 'admin' || !token) {
    throw new Error('Solo gli Admin possono gestire gli utenti.');
  }
  return token;
}

export async function resetCloudUserPassword(
  targetUserId: string,
  newPassword: string
): Promise<void> {
  const token = await requireAdminSessionToken();
  await adminResetCloudUserPassword(token, targetUserId, newPassword);
}

export async function setCloudUserRole(
  targetUserId: string,
  role: Exclude<CloudRole, 'viewer'>
): Promise<void> {
  const token = await requireAdminSessionToken();
  await adminSetCloudUserRole(token, targetUserId, role);
  await syncWithCloud(false);
}

export async function deleteCloudUser(targetUserId: string): Promise<void> {
  const token = await requireAdminSessionToken();
  await adminDeleteCloudUser(token, targetUserId);
  await syncWithCloud(false);
}

export async function renameCloudUser(
  targetUserId: string,
  newUsername: string
): Promise<{ id: string; username: string; updatedRoutes: number }> {
  if (!isCloudConfigured()) {
    throw new Error('Cloud Supabase non configurato.');
  }
  const settings = await getCloudSettings();
  const token = settings.sessionToken.trim();
  if (settings.role !== 'admin' || !token) {
    throw new Error('Solo gli Admin possono gestire gli utenti.');
  }
  const trimmedName = newUsername.trim();
  if (!trimmedName) {
    throw new Error('Il nome utente non può essere vuoto.');
  }

  const res = await adminRenameCloudUser(token, targetUserId, trimmedName);

  if (targetUserId === settings.userId) {
    await saveCloudSettingsPatch({
      username: res.username,
      defaultSetterName: res.username,
    });
  }

  await syncWithCloud(true);

  return {
    id: res.id,
    username: res.username,
    updatedRoutes: res.updatedRoutes,
  };
}

async function flushPendingSyncQueue(): Promise<{
  pushed: number;
  firstError?: string;
}> {
  const settings = await getCloudSettings();
  const token = settings.sessionToken.trim();
  const queue = await listSyncQueue();
  if (queue.length === 0 || !token) {
    return { pushed: 0 };
  }

  let pushed = 0;
  let firstError: string | undefined;

  for (const item of queue) {
    try {
      if (item.entityType === 'route') {
        if (item.action === 'delete') {
          await pushCloudRouteDelete(token, settings.deviceId, item.entityId);
          await removeSyncQueueItem(item.id);
          pushed += 1;
        } else if (item.action === 'upsert') {
          const fresh = await getRouteWithSteps(item.entityId);
          if (!fresh) {
            await removeSyncQueueItem(item.id);
            continue;
          }
          await pushCloudRouteUpsert(token, settings.deviceId, fresh);
          await removeSyncQueueItem(item.id);
          pushed += 1;
        } else if (item.action === 'grade') {
          let payload: {
            gradeFont: FontGrade;
            secondaryGradeFont?: FontGrade;
          } | null = null;
          if (item.payloadJson) {
            try {
              const parsed = JSON.parse(item.payloadJson) as {
                gradeFont?: FontGrade;
                secondaryGradeFont?: FontGrade;
              };
              if (parsed && typeof parsed.gradeFont === 'string') {
                payload = {
                  gradeFont: parsed.gradeFont,
                  ...(parsed.secondaryGradeFont
                    ? { secondaryGradeFont: parsed.secondaryGradeFont }
                    : {}),
                };
              }
            } catch {
              payload = null;
            }
          }
          if (!payload) {
            const fresh = await getRouteWithSteps(item.entityId);
            if (!fresh) {
              await removeSyncQueueItem(item.id);
              continue;
            }
            payload = {
              gradeFont: fresh.gradeFont,
              ...(fresh.secondaryGradeFont
                ? { secondaryGradeFont: fresh.secondaryGradeFont }
                : {}),
            };
          }
          await pushCloudProjectGrade(
            token,
            item.entityId,
            payload.gradeFont,
            payload.secondaryGradeFont
          );
          await removeSyncQueueItem(item.id);
          pushed += 1;
        }
      } else if (item.entityType === 'route_state') {
        const flags = await getRouteFlags(item.entityId);
        if (!flags) {
          await removeSyncQueueItem(item.id);
          continue;
        }
        await pushCloudUserRouteState(
          token,
          item.entityId,
          flags.isCompleted,
          flags.isFavorite
        );
        await removeSyncQueueItem(item.id);
        pushed += 1;
      } else if (item.entityType === 'wall') {
        if (
          item.action === 'delete' &&
          Number(item.entityId) === WALL_SECONDARY_ID
        ) {
          await pushCloudSecondaryWallDelete(token);
          await removeSyncQueueItem(item.id);
          pushed += 1;
        } else if (item.action === 'upsert') {
          const wallId = Number(item.entityId);
          const { primary, secondary, left } = await getWalls();
          const targetWall =
            wallId === WALL_SECONDARY_ID
              ? secondary
              : wallId === WALL_LEFT_ID
                ? left
                : primary;
          if (!targetWall) {
            await removeSyncQueueItem(item.id);
            continue;
          }
          const img = await readWallPhotoForCloud(targetWall.imageUri);
          await pushCloudWallUpsert(token, {
            id: targetWall.id,
            name: targetWall.name,
            imageWidth: targetWall.imageWidth,
            imageHeight: targetWall.imageHeight,
            imageBase64: img.imageBase64,
            imageExtension: img.imageExtension,
          });
          await removeSyncQueueItem(item.id);
          pushed += 1;
        }
      } else if (item.entityType === 'holds' && item.action === 'replace') {
        const holds = await listHolds();
        await pushCloudHoldsReplace(token, holds);
        await removeSyncQueueItem(item.id);
        pushed += 1;
      } else if (item.entityType === 'list') {
        if (item.action === 'delete') {
          await pushCloudListDelete(token, item.entityId);
          await removeSyncQueueItem(item.id);
          pushed += 1;
        } else if (item.action === 'upsert') {
          const fresh = await getRouteList(item.entityId);
          if (!fresh) {
            await removeSyncQueueItem(item.id);
            continue;
          }
          await pushCloudListUpsert(token, fresh);
          await removeSyncQueueItem(item.id);
          pushed += 1;
        }
      } else if (item.entityType === 'setter') {
        if (item.action === 'delete') {
          await pushCloudSetterDelete(token, item.entityId);
          await removeSyncQueueItem(item.id);
          pushed += 1;
        } else if (item.action === 'upsert') {
          const fresh = await getCloudSetter(item.entityId);
          if (!fresh) {
            await removeSyncQueueItem(item.id);
            continue;
          }
          await pushCloudSetterUpsert(token, fresh);
          await removeSyncQueueItem(item.id);
          pushed += 1;
        }
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Errore invio cloud.';
      if (!firstError) {
        firstError = message;
      }
      if (isAuthorizationError(error)) {
        // Drop unauthorized item so queue does not loop forever
        await removeSyncQueueItem(item.id);
      } else {
        // Network/transient failure: keep remaining items in queue for next sync
        break;
      }
    }
  }

  return { pushed, firstError };
}

async function performSync(forceFullPull = false): Promise<SyncResult> {
  if (!isCloudConfigured()) {
    return {
      synced: false,
      pushed: 0,
      pulledRoutes: 0,
      removedRoutes: 0,
      pulledHolds: 0,
      pendingCount: await getSyncQueueCount(),
    };
  }

  const syncGen = sessionGeneration;

  try {
    let settings = await getCloudSettings();
    let activeToken = settings.sessionToken.trim();

    if (activeToken) {
      try {
        const verification = await verifyCloudSession(activeToken);
        if (syncGen !== sessionGeneration) {
          return {
            synced: false,
            pushed: 0,
            pulledRoutes: 0,
            removedRoutes: 0,
            pulledHolds: 0,
            pendingCount: await getSyncQueueCount(),
          };
        }

        if (!verification.valid || !verification.user) {
          await saveCloudSettingsPatch({
            sessionToken: '',
            userId: null,
            username: '',
            defaultSetterName: '',
            role: 'viewer',
          });
          await clearSyncQueue();
          await clearLocalUserRouteStates();
          activeToken = '';
          settings = await getCloudSettings();
        } else {
          const user = verification.user;
          if (
            user.role !== settings.role ||
            user.username !== settings.username ||
            user.id !== settings.userId ||
            settings.defaultSetterName !== user.username
          ) {
            await saveCloudSettingsPatch({
              userId: user.id,
              username: user.username,
              defaultSetterName: user.username,
              role: user.role,
            });
            settings = await getCloudSettings();
          }
        }
      } catch {
        // Network/transient error: keep local session intact so offline fails cleanly.
      }
    }

    const pushOutcome = activeToken
      ? await flushPendingSyncQueue()
      : { pushed: 0 };

    if (syncGen !== sessionGeneration) {
      return {
        synced: false,
        pushed: pushOutcome.pushed,
        pulledRoutes: 0,
        removedRoutes: 0,
        pulledHolds: 0,
        pendingCount: await getSyncQueueCount(),
      };
    }

    const since = forceFullPull ? null : settings.lastSyncedAt;

    const [
      cloudWalls,
      cloudHolds,
      cloudRoutes,
      cloudLists,
      cloudUsers,
      cloudSetters,
      cloudUserRouteStates,
    ] = await Promise.all([
      fetchCloudWalls(since),
      fetchCloudHolds(since),
      fetchCloudRoutes(since),
      fetchCloudLists(since).catch(() => null),
      fetchCloudUsers().catch(() => null),
      fetchCloudSetters(since).catch(() => null),
      activeToken
        ? fetchCloudUserRouteStates(activeToken, since).catch(() => null)
        : Promise.resolve(null),
    ]);

    const {
      primary: localPrimary,
      secondary: localSecondary,
      left: localLeft,
    } = await getWalls();
    const localWallById = new Map<number, string>();
    if (localPrimary) localWallById.set(localPrimary.id, localPrimary.updatedAt);
    if (localSecondary) {
      localWallById.set(localSecondary.id, localSecondary.updatedAt);
    }
    if (localLeft) {
      localWallById.set(localLeft.id, localLeft.updatedAt);
    }

    const wallsWithImages: CloudPullBatch['walls'] = [];
    for (const cw of cloudWalls) {
      let imageBase64: string | undefined;
      let imageExtension: string | undefined = cw.image_extension;

      const localUpdated = localWallById.get(cw.id);
      const needsImageDownload =
        !cw.deleted_at &&
        (!localUpdated ||
          Date.parse(cw.updated_at) > Date.parse(localUpdated));

      if (needsImageDownload) {
        const imgRow = await fetchCloudWallImage(cw.id);
        if (imgRow?.image_base64) {
          imageBase64 = imgRow.image_base64;
          imageExtension = imgRow.image_extension;
        }
      }

      wallsWithImages.push({
        id: cw.id,
        name: cw.name,
        imageWidth: cw.image_width,
        imageHeight: cw.image_height,
        updatedAt: cw.updated_at,
        deletedAt: cw.deleted_at,
        ...(imageBase64 ? { imageBase64 } : {}),
        ...(imageExtension ? { imageExtension } : {}),
      });
    }

    if (syncGen !== sessionGeneration) {
      return {
        synced: false,
        pushed: pushOutcome.pushed,
        pulledRoutes: 0,
        removedRoutes: 0,
        pulledHolds: 0,
        pendingCount: await getSyncQueueCount(),
      };
    }

    const batch: CloudPullBatch = {
      walls: wallsWithImages,
      holds: cloudHolds.map((h) => ({
        id: h.id,
        wallId: h.wall_id,
        shapeType: h.shape_type,
        geometry: h.geometry_json,
        ...(h.label ? { label: h.label } : {}),
        deletedAt: h.deleted_at,
      })),
      routes: cloudRoutes.map((r) => ({
        route: mapCloudRouteRowToRouteWithSteps(r),
        deletedAt: r.deleted_at,
      })),
      ...(cloudLists !== null
        ? {
            lists: cloudLists.map((l) => ({
              list: mapCloudListRowToRouteList(l),
              deletedAt: l.deleted_at,
            })),
          }
        : {}),
      ...(cloudUsers !== null
        ? {
            members: cloudUsers.map(mapCloudUserRowToCloudMember),
          }
        : {}),
      ...(cloudSetters !== null
        ? {
            setters: cloudSetters.map((s) => ({
              setter: mapCloudSetterRowToCloudSetter(s),
              deletedAt: s.deleted_at,
            })),
          }
        : {}),
      ...(cloudUserRouteStates !== null
        ? {
            userRouteStates: cloudUserRouteStates.map(
              mapCloudUserRouteStateRowToUserRouteState
            ),
            userRouteStatesFullSnapshot: since === null,
          }
        : {}),
    };

    const applied = await applyCloudPullBatch(batch);

    const nextCursor = computeMaxUpdatedAt(
      [
        ...cloudWalls.map((w) => w.updated_at),
        ...cloudHolds.map((h) => h.updated_at),
        ...cloudRoutes.map((r) => r.updated_at),
        ...(cloudLists ? cloudLists.map((l) => l.updated_at) : []),
        ...(cloudSetters ? cloudSetters.map((s) => s.updated_at) : []),
        ...(cloudUserRouteStates
          ? cloudUserRouteStates.map((st) => st.updated_at)
          : []),
      ],
      settings.lastSyncedAt ?? new Date().toISOString()
    );

    if (nextCursor && syncGen === sessionGeneration) {
      await saveCloudSettingsPatch({ lastSyncedAt: nextCursor });
    }

    return {
      synced: true,
      pushed: pushOutcome.pushed,
      pulledRoutes: applied.appliedRoutes,
      removedRoutes: applied.removedRoutes,
      pulledHolds: applied.appliedHolds,
      pendingCount: await getSyncQueueCount(),
      ...(pushOutcome.firstError ? { error: pushOutcome.firstError } : {}),
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Errore sincronizzazione cloud.';
    return {
      synced: false,
      pushed: 0,
      pulledRoutes: 0,
      removedRoutes: 0,
      pulledHolds: 0,
      pendingCount: await getSyncQueueCount(),
      error: message,
    };
  }
}

export function syncWithCloud(forceFullPull = false): Promise<SyncResult> {
  if (
    activeSyncPromise &&
    activeSyncGen === sessionGeneration &&
    !forceFullPull
  ) {
    return activeSyncPromise;
  }

  const gen = sessionGeneration;
  const promise = performSync(forceFullPull).finally(() => {
    if (activeSyncPromise === promise) {
      activeSyncPromise = null;
    }
  });
  activeSyncPromise = promise;
  activeSyncGen = gen;
  return promise;
}

export async function queueAndPushRouteUpsert(
  routeId: string
): Promise<SyncResult> {
  if (!isCloudConfigured()) {
    return {
      synced: false,
      pushed: 0,
      pulledRoutes: 0,
      removedRoutes: 0,
      pulledHolds: 0,
      pendingCount: 0,
    };
  }
  await enqueueSyncItem({
    entityType: 'route',
    entityId: routeId,
    action: 'upsert',
  });
  return syncWithCloud(false);
}

export async function queueAndPushRouteDelete(
  routeId: string
): Promise<SyncResult> {
  if (!isCloudConfigured()) {
    return {
      synced: false,
      pushed: 0,
      pulledRoutes: 0,
      removedRoutes: 0,
      pulledHolds: 0,
      pendingCount: 0,
    };
  }
  await enqueueSyncItem({
    entityType: 'route',
    entityId: routeId,
    action: 'delete',
  });
  return syncWithCloud(false);
}

export async function queueAndPushRouteProjectGrade(
  routeId: string,
  gradeFont: FontGrade,
  secondaryGradeFont?: FontGrade
): Promise<SyncResult> {
  if (!isCloudConfigured()) {
    return {
      synced: false,
      pushed: 0,
      pulledRoutes: 0,
      removedRoutes: 0,
      pulledHolds: 0,
      pendingCount: 0,
    };
  }
  const queue = await listSyncQueue();
  const hasPendingUpsert = queue.some(
    (item) =>
      item.entityType === 'route' &&
      item.entityId === routeId &&
      item.action === 'upsert'
  );
  if (!hasPendingUpsert) {
    await enqueueSyncItem({
      entityType: 'route',
      entityId: routeId,
      action: 'grade',
      payloadJson: JSON.stringify({
        gradeFont,
        ...(secondaryGradeFont ? { secondaryGradeFont } : {}),
      }),
    });
  }
  return syncWithCloud(false);
}

export async function queueAndPushRouteState(
  routeId: string
): Promise<SyncResult> {
  if (!isCloudConfigured()) {
    return {
      synced: false,
      pushed: 0,
      pulledRoutes: 0,
      removedRoutes: 0,
      pulledHolds: 0,
      pendingCount: 0,
    };
  }
  const settings = await getCloudSettings();
  if (!settings.sessionToken.trim()) {
    return {
      synced: false,
      pushed: 0,
      pulledRoutes: 0,
      removedRoutes: 0,
      pulledHolds: 0,
      pendingCount: await getSyncQueueCount(),
    };
  }
  await enqueueSyncItem({
    entityType: 'route_state',
    entityId: routeId,
    action: 'upsert',
  });
  return syncWithCloud(false);
}

export async function queueAndPushWallUpsert(
  wallId: number
): Promise<SyncResult> {
  if (!isCloudConfigured()) {
    return {
      synced: false,
      pushed: 0,
      pulledRoutes: 0,
      removedRoutes: 0,
      pulledHolds: 0,
      pendingCount: 0,
    };
  }
  await enqueueSyncItem({
    entityType: 'wall',
    entityId: String(wallId),
    action: 'upsert',
  });
  return syncWithCloud(false);
}

export async function queueAndPushSecondaryWallDelete(): Promise<SyncResult> {
  if (!isCloudConfigured()) {
    return {
      synced: false,
      pushed: 0,
      pulledRoutes: 0,
      removedRoutes: 0,
      pulledHolds: 0,
      pendingCount: 0,
    };
  }
  await enqueueSyncItem({
    entityType: 'wall',
    entityId: String(WALL_SECONDARY_ID),
    action: 'delete',
  });
  return syncWithCloud(false);
}

export async function queueAndPushHoldsReplace(): Promise<SyncResult> {
  if (!isCloudConfigured()) {
    return {
      synced: false,
      pushed: 0,
      pulledRoutes: 0,
      removedRoutes: 0,
      pulledHolds: 0,
      pendingCount: 0,
    };
  }
  await enqueueSyncItem({
    entityType: 'holds',
    entityId: 'all',
    action: 'replace',
  });
  return syncWithCloud(false);
}

export async function queueAndPushListUpsert(listId: string): Promise<void> {
  if (!isCloudConfigured()) {
    return;
  }
  await enqueueSyncItem({
    entityType: 'list',
    entityId: listId,
    action: 'upsert',
  });
  await syncWithCloud(false);
}

export async function queueAndPushListDelete(listId: string): Promise<void> {
  if (!isCloudConfigured()) {
    return;
  }
  await enqueueSyncItem({
    entityType: 'list',
    entityId: listId,
    action: 'delete',
  });
  await syncWithCloud(false);
}

export async function queueAndPushSetterUpsert(
  setterId: string
): Promise<void> {
  if (!isCloudConfigured()) {
    return;
  }
  await enqueueSyncItem({
    entityType: 'setter',
    entityId: setterId,
    action: 'upsert',
  });
  await syncWithCloud(false);
}

export async function queueAndPushSetterDelete(
  setterId: string
): Promise<void> {
  if (!isCloudConfigured()) {
    return;
  }
  await enqueueSyncItem({
    entityType: 'setter',
    entityId: setterId,
    action: 'delete',
  });
  await syncWithCloud(false);
}

export async function publishAllLocalDataToCloud(): Promise<{
  wallsPublished: number;
  holdsPublished: number;
  routesPublished: number;
  listsPublished: number;
}> {
  if (!isCloudConfigured()) {
    throw new Error(
      'Cloud Supabase non configurato. Inserisci URL e Anon Key in src/cloud/config.ts.'
    );
  }

  const settings = await getCloudSettings();
  const token = settings.sessionToken.trim();
  if (settings.role !== 'admin' || !token) {
    throw new Error(
      'Serve un account Admin per pubblicare muro, prese e giri locali.'
    );
  }

  const [{ primary, secondary, left }, holds, routes, lists, setters] =
    await Promise.all([
      getWalls(),
      listHolds(),
      listAllRoutesWithSteps(),
      listRouteLists(),
      listCloudSetters(),
    ]);

  let wallsPublished = 0;
  for (const w of [primary, secondary, left]) {
    if (!w) continue;
    const img = await readWallPhotoForCloud(w.imageUri);
    await pushCloudWallUpsert(token, {
      id: w.id,
      name: w.name,
      imageWidth: w.imageWidth,
      imageHeight: w.imageHeight,
      imageBase64: img.imageBase64,
      imageExtension: img.imageExtension,
    });
    wallsPublished += 1;
  }

  if (holds.length > 0) {
    await pushCloudHoldsReplace(token, holds);
  }

  let routesPublished = 0;
  for (const r of routes) {
    await pushCloudRouteUpsert(token, settings.deviceId, r);
    routesPublished += 1;
  }

  let listsPublished = 0;
  for (const l of lists) {
    try {
      await pushCloudListUpsert(token, l);
      listsPublished += 1;
    } catch {
      // Graceful fallback if cloud_lists SQL migration is not applied yet
      break;
    }
  }

  for (const s of setters) {
    try {
      await pushCloudSetterUpsert(token, s);
    } catch {
      // Graceful fallback if cloud_setters SQL migration is not applied yet
      break;
    }
  }

  await saveCloudSettingsPatch({ lastSyncedAt: new Date().toISOString() });

  return {
    wallsPublished,
    holdsPublished: holds.length,
    routesPublished,
    listsPublished,
  };
}
