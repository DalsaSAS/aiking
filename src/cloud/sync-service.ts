import { WALL_LEFT_ID, WALL_SECONDARY_ID } from '@/constants';
import {
  applyCloudPullBatch,
  enqueueSyncItem,
  getCloudSetter,
  getCloudSettings,
  getRouteList,
  getRouteWithSteps,
  getSyncQueueCount,
  getWalls,
  listAllRoutesWithSteps,
  listCloudSetters,
  listHolds,
  listRouteLists,
  listSyncQueue,
  readWallPhotoForCloud,
  removeSyncQueueItem,
  saveCloudSettingsPatch,
  upsertLocalCloudMember,
  type CloudPullBatch,
} from '@/db/repository';
import type {
  CloudMember,
  CloudRole,
  CloudSetter,
  FontGrade,
  RouteList,
  RouteWithSteps,
} from '@/types/climbing';
import { isCloudConfigured } from './config';
import {
  computeMaxUpdatedAt,
  normalizeRouteListIds,
  resolveMemberDisplayName,
} from './permissions';
import {
  fetchCloudHolds,
  fetchCloudLists,
  fetchCloudMembers,
  fetchCloudRoutes,
  fetchCloudSetters,
  fetchCloudWallImage,
  fetchCloudWalls,
  pushCloudHoldsReplace,
  pushCloudListDelete,
  pushCloudListUpsert,
  pushCloudMemberRegister,
  pushCloudProjectGrade,
  pushCloudRouteDelete,
  pushCloudRouteUpsert,
  pushCloudSecondaryWallDelete,
  pushCloudSetterDelete,
  pushCloudSetterUpsert,
  pushCloudWallUpsert,
  verifyCloudPin,
  type CloudListRow,
  type CloudMemberRow,
  type CloudRouteRow,
  type CloudSetterRow,
} from './supabase-client';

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

function mapCloudMemberRowToCloudMember(row: CloudMemberRow): CloudMember {
  return {
    deviceId: row.device_id,
    displayName: row.display_name,
    role: row.role === 'admin' ? 'admin' : 'friend',
    lastSeenAt: row.last_seen_at,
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

export async function registerCurrentMemberInCloud(): Promise<void> {
  const settings = await getCloudSettings();
  if (
    (settings.role !== 'friend' && settings.role !== 'admin') ||
    !settings.pin.trim()
  ) {
    return;
  }

  const displayName = resolveMemberDisplayName(
    settings.defaultSetterName,
    settings.role
  );
  const nowIso = new Date().toISOString();

  await upsertLocalCloudMember({
    deviceId: settings.deviceId,
    displayName,
    role: settings.role,
    lastSeenAt: nowIso,
  });

  if (!isCloudConfigured()) {
    return;
  }

  try {
    const remote = await pushCloudMemberRegister(
      settings.pin,
      settings.deviceId,
      displayName
    );
    await upsertLocalCloudMember({
      deviceId: remote.deviceId || settings.deviceId,
      displayName: remote.displayName || displayName,
      role: remote.role === 'admin' ? 'admin' : 'friend',
      lastSeenAt: remote.lastSeenAt || nowIso,
    });
  } catch {
    // Silently ignore if offline or SQL migration not yet run
  }
}

function isAuthorizationError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const msg = error.message.toLowerCase();
  return (
    msg.includes('pin non valido') ||
    msg.includes('solo l\'admin') ||
    msg.includes('solo i tracciati creati da questo dispositivo') ||
    msg.includes('già stato gradato') ||
    msg.includes('solo il grado mancante') ||
    msg.includes('tracciato non trovato') ||
    msg.includes('seleziona un grado valido') ||
    msg.includes('42501')
  );
}

export async function authenticateCloudPin(
  pin: string
): Promise<{ role: CloudRole; valid: boolean }> {
  const trimmed = pin.trim();
  if (!trimmed) {
    await saveCloudSettingsPatch({ pin: '', role: 'viewer' });
    return { role: 'viewer', valid: true };
  }

  if (!isCloudConfigured()) {
    throw new Error(
      'Configura prima SUPABASE_URL e SUPABASE_ANON_KEY in src/cloud/config.ts.'
    );
  }

  const verified = await verifyCloudPin(trimmed);
  if (verified === 'invalid') {
    return { role: 'viewer', valid: false };
  }

  await saveCloudSettingsPatch({ pin: trimmed, role: verified });
  return { role: verified, valid: true };
}

async function flushPendingSyncQueue(): Promise<{
  pushed: number;
  firstError?: string;
}> {
  const settings = await getCloudSettings();
  const queue = await listSyncQueue();
  if (queue.length === 0 || !settings.pin) {
    return { pushed: 0 };
  }

  let pushed = 0;
  let firstError: string | undefined;

  for (const item of queue) {
    try {
      if (item.entityType === 'route') {
        if (item.action === 'delete') {
          await pushCloudRouteDelete(
            settings.pin,
            settings.deviceId,
            item.entityId
          );
          await removeSyncQueueItem(item.id);
          pushed += 1;
        } else if (item.action === 'upsert') {
          const fresh = await getRouteWithSteps(item.entityId);
          if (!fresh) {
            await removeSyncQueueItem(item.id);
            continue;
          }
          await pushCloudRouteUpsert(settings.pin, settings.deviceId, fresh);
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
            settings.pin,
            item.entityId,
            payload.gradeFont,
            payload.secondaryGradeFont
          );
          await removeSyncQueueItem(item.id);
          pushed += 1;
        }
      } else if (item.entityType === 'wall') {
        if (item.action === 'delete' && Number(item.entityId) === WALL_SECONDARY_ID) {
          await pushCloudSecondaryWallDelete(settings.pin);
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
          await pushCloudWallUpsert(settings.pin, {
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
        await pushCloudHoldsReplace(settings.pin, holds);
        await removeSyncQueueItem(item.id);
        pushed += 1;
      } else if (item.entityType === 'list') {
        if (item.action === 'delete') {
          await pushCloudListDelete(settings.pin, item.entityId);
          await removeSyncQueueItem(item.id);
          pushed += 1;
        } else if (item.action === 'upsert') {
          const fresh = await getRouteList(item.entityId);
          if (!fresh) {
            await removeSyncQueueItem(item.id);
            continue;
          }
          await pushCloudListUpsert(settings.pin, fresh);
          await removeSyncQueueItem(item.id);
          pushed += 1;
        }
      } else if (item.entityType === 'setter') {
        if (item.action === 'delete') {
          await pushCloudSetterDelete(settings.pin, item.entityId);
          await removeSyncQueueItem(item.id);
          pushed += 1;
        } else if (item.action === 'upsert') {
          const fresh = await getCloudSetter(item.entityId);
          if (!fresh) {
            await removeSyncQueueItem(item.id);
            continue;
          }
          await pushCloudSetterUpsert(settings.pin, fresh);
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

  try {
    const pushOutcome = await flushPendingSyncQueue();
    const settings = await getCloudSettings();
    const since = forceFullPull ? null : settings.lastSyncedAt;

    if (
      (settings.role === 'friend' || settings.role === 'admin') &&
      settings.pin.trim()
    ) {
      await registerCurrentMemberInCloud();
    }

    const [
      cloudWalls,
      cloudHolds,
      cloudRoutes,
      cloudLists,
      cloudMembers,
      cloudSetters,
    ] = await Promise.all([
      fetchCloudWalls(since),
      fetchCloudHolds(since),
      fetchCloudRoutes(since),
      fetchCloudLists(since).catch(() => null),
      fetchCloudMembers().catch(() => null),
      fetchCloudSetters(since).catch(() => null),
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
      ...(cloudMembers !== null
        ? {
            members: cloudMembers.map(mapCloudMemberRowToCloudMember),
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
    };

    const applied = await applyCloudPullBatch(batch);

    const nextCursor = computeMaxUpdatedAt(
      [
        ...cloudWalls.map((w) => w.updated_at),
        ...cloudHolds.map((h) => h.updated_at),
        ...cloudRoutes.map((r) => r.updated_at),
        ...(cloudLists ? cloudLists.map((l) => l.updated_at) : []),
        ...(cloudSetters ? cloudSetters.map((s) => s.updated_at) : []),
      ],
      settings.lastSyncedAt ?? new Date().toISOString()
    );

    if (nextCursor) {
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
  if (activeSyncPromise) {
    return activeSyncPromise;
  }
  activeSyncPromise = performSync(forceFullPull).finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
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
  if (settings.role !== 'admin' || !settings.pin) {
    throw new Error('Serve il PIN Admin per pubblicare muro, prese e giri locali.');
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
    await pushCloudWallUpsert(settings.pin, {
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
    await pushCloudHoldsReplace(settings.pin, holds);
  }

  let routesPublished = 0;
  for (const r of routes) {
    await pushCloudRouteUpsert(settings.pin, settings.deviceId, r);
    routesPublished += 1;
  }

  let listsPublished = 0;
  for (const l of lists) {
    try {
      await pushCloudListUpsert(settings.pin, l);
      listsPublished += 1;
    } catch {
      // Graceful fallback if cloud_lists SQL migration is not applied yet
      break;
    }
  }

  for (const s of setters) {
    try {
      await pushCloudSetterUpsert(settings.pin, s);
    } catch {
      // Graceful fallback if cloud_setters SQL migration is not applied yet
      break;
    }
  }

  await registerCurrentMemberInCloud();
  await saveCloudSettingsPatch({ lastSyncedAt: new Date().toISOString() });

  return {
    wallsPublished,
    holdsPublished: holds.length,
    routesPublished,
    listsPublished,
  };
}
