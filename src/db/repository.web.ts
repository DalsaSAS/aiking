import {
  DEFAULT_LEFT_WALL_NAME,
  DEFAULT_SECONDARY_WALL_NAME,
  DEFAULT_WALL_NAME,
  WALL_LEFT_ID,
  WALL_PRIMARY_ID,
  WALL_SECONDARY_ID,
} from '@/constants';
import { normalizeRouteListIds } from '@/cloud/permissions';
import type {
  CloudMember,
  CloudRole,
  CloudSetter,
  CloudSettings,
  FontGrade,
  Hold,
  HoldGeometry,
  Route,
  RouteList,
  RouteStep,
  RouteType,
  RouteWithSteps,
  SyncActionType,
  SyncEntityType,
  SyncQueueItem,
  UserRouteState,
  Wall,
  WallBackupPayload,
} from '@/types/climbing';
import {
  parseSingleRoute,
  parseWallBackup,
  serializeSingleRoute,
  serializeWallBackup,
} from '@/utils/backup';
import { filterRoutesByGradeAndQuery } from '@/utils/font-grades';
import {
  DEFAULT_INTERVAL_TIMER_CONFIG,
  clampTimerConfig,
  type IntervalTimerConfig,
} from '@/utils/interval-timer';
import { parseSetterNames } from '@/utils/setters';
import {
  base64ToDataUri,
  getWebState,
  persistWebState,
} from './database.web';

function createId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) {
    return randomUuid;
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function parseDataUri(uri?: string): {
  imageBase64?: string;
  imageExtension?: string;
} {
  if (!uri) return {};
  const match = uri.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) return {};
  const mimeSub = match[1].toLowerCase();
  const ext =
    mimeSub === 'png' ? '.png' : mimeSub === 'webp' ? '.webp' : '.jpg';
  return { imageBase64: match[2], imageExtension: ext };
}

async function resolveUriToDataUri(uri: string): Promise<string> {
  if (!uri || uri.startsWith('data:')) {
    return uri;
  }
  try {
    const res = await fetch(uri);
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result ?? uri));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return uri;
  }
}

export interface RouteStepIndex {
  stepCounts: Record<string, number>;
  routeHoldIds: Record<string, string[]>;
}

export interface CloudPullBatch {
  walls: Array<{
    id: number;
    name: string;
    imageWidth: number;
    imageHeight: number;
    updatedAt: string;
    deletedAt: string | null;
    imageBase64?: string;
    imageExtension?: string;
  }>;
  holds: Array<{
    id: string;
    wallId: number;
    shapeType: 'circle' | 'polygon';
    geometry: HoldGeometry;
    label?: string;
    deletedAt: string | null;
  }>;
  routes: Array<{
    route: RouteWithSteps;
    deletedAt: string | null;
  }>;
  lists?: Array<{
    list: RouteList;
    deletedAt: string | null;
  }>;
  members?: CloudMember[];
  setters?: Array<{
    setter: CloudSetter;
    deletedAt: string | null;
  }>;
  userRouteStates?: UserRouteState[];
  userRouteStatesFullSnapshot?: boolean;
}

export async function getWall(): Promise<Wall | null> {
  const state = await getWebState();
  return (
    state.walls.find((w) => w.id === WALL_PRIMARY_ID) ?? state.walls[0] ?? null
  );
}

export async function getWalls(): Promise<{
  primary: Wall | null;
  secondary: Wall | null;
  left: Wall | null;
}> {
  const state = await getWebState();
  const primary =
    state.walls.find((w) => w.id === WALL_PRIMARY_ID) ?? state.walls[0] ?? null;
  const secondary =
    state.walls.find((w) => w.id === WALL_SECONDARY_ID) ?? null;
  const left = state.walls.find((w) => w.id === WALL_LEFT_ID) ?? null;
  return { primary, secondary, left };
}

export async function saveWallPhoto(
  sourceUri: string,
  width: number,
  height: number,
  name?: string,
  wallId: number = WALL_PRIMARY_ID
): Promise<Wall> {
  const state = await getWebState();
  const dataUri = await resolveUriToDataUri(sourceUri);
  const now = new Date().toISOString();
  const existing = state.walls.find((w) => w.id === wallId);
  const defaultName =
    wallId === WALL_SECONDARY_ID
      ? DEFAULT_SECONDARY_WALL_NAME
      : wallId === WALL_LEFT_ID
        ? DEFAULT_LEFT_WALL_NAME
        : DEFAULT_WALL_NAME;
  const saved: Wall = {
    id: wallId,
    name: name?.trim() ? name.trim() : existing?.name ?? defaultName,
    imageUri: dataUri,
    imageWidth: width,
    imageHeight: height,
    updatedAt: now,
  };

  const nextWalls = existing
    ? state.walls.map((w) => (w.id === wallId ? saved : w))
    : [...state.walls, saved];
  await persistWebState({ ...state, walls: nextWalls });
  return saved;
}

export async function deleteSideWall(wallId: number): Promise<void> {
  if (wallId === WALL_PRIMARY_ID) {
    return;
  }
  const state = await getWebState();
  const nextWalls = state.walls.filter((w) => w.id !== wallId);
  const nextHolds = state.holds.filter((h) => h.wallId !== wallId);
  const nextRoutes = state.routes.map((r) => ({
    ...r,
    steps: r.steps.filter((s) => (s.wallId ?? WALL_PRIMARY_ID) !== wallId),
  }));
  await persistWebState({
    ...state,
    walls: nextWalls,
    holds: nextHolds,
    routes: nextRoutes,
  });
}

export async function deleteSecondaryWall(): Promise<void> {
  return deleteSideWall(WALL_SECONDARY_ID);
}

export async function deleteLeftWall(): Promise<void> {
  return deleteSideWall(WALL_LEFT_ID);
}

export async function listHolds(wallId?: number): Promise<Hold[]> {
  const state = await getWebState();
  if (wallId === undefined) {
    return [...state.holds];
  }
  return state.holds.filter((h) => h.wallId === wallId);
}

export async function saveHold(
  hold: Omit<Hold, 'id'> & { id?: string }
): Promise<Hold> {
  const state = await getWebState();
  const created: Hold = {
    id: hold.id ?? createId(),
    wallId: hold.wallId,
    shapeType: hold.shapeType,
    geometry: hold.geometry,
    ...(hold.label !== undefined ? { label: hold.label } : {}),
  };
  await persistWebState({ ...state, holds: [...state.holds, created] });
  return created;
}

export async function updateHold(hold: Hold): Promise<Hold> {
  const state = await getWebState();
  const exists = state.holds.some((h) => h.id === hold.id);
  if (!exists) {
    throw new Error(`Presa non trovata: ${hold.id}`);
  }
  const nextHolds = state.holds.map((h) => (h.id === hold.id ? hold : h));
  await persistWebState({ ...state, holds: nextHolds });
  return hold;
}

export async function deleteHold(id: string): Promise<void> {
  const state = await getWebState();
  const nextHolds = state.holds.filter((h) => h.id !== id);
  const nextRoutes = state.routes.map((r) => ({
    ...r,
    steps: r.steps.map((s) => (s.holdId === id ? { ...s, holdId: null } : s)),
  }));
  await persistWebState({ ...state, holds: nextHolds, routes: nextRoutes });
}

export async function listSetters(type?: RouteType): Promise<string[]> {
  const state = await getWebState();
  const seen = new Map<string, string>();
  for (const r of state.routes) {
    if (type && r.type !== type) continue;
    for (const name of parseSetterNames(r.setterName)) {
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, name);
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) =>
    a.toLowerCase().localeCompare(b.toLowerCase())
  );
}

export async function listRoutes(
  type?: RouteType,
  gradeFilter?: FontGrade | null,
  searchQuery?: string,
  setterFilter?: string | null
): Promise<Route[]> {
  const state = await getWebState();
  const base = state.routes
    .filter((r) => (!type ? true : r.type === type))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(({ steps: _steps, ...route }) => route);
  return filterRoutesByGradeAndQuery(base, gradeFilter, searchQuery, setterFilter);
}

export async function listAllRoutes(): Promise<Route[]> {
  return listRoutes();
}

export async function listRouteLists(): Promise<RouteList[]> {
  const state = await getWebState();
  return [...state.routeLists].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
}

export async function getRouteList(id: string): Promise<RouteList | null> {
  const state = await getWebState();
  return state.routeLists.find((l) => l.id === id) ?? null;
}

export async function saveRouteList(input: {
  id?: string;
  name: string;
  routeIds: string[];
  createdAt?: string;
}): Promise<RouteList> {
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new Error('Il nome della lista non può essere vuoto.');
  }
  const state = await getWebState();
  const listId = input.id?.trim() || createId();
  const nowIso = new Date().toISOString();
  const existing = state.routeLists.find((l) => l.id === listId);

  const saved: RouteList = {
    id: listId,
    name: trimmedName,
    routeIds: normalizeRouteListIds(input.routeIds),
    createdAt: input.createdAt ?? existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  const nextLists = existing
    ? state.routeLists.map((l) => (l.id === listId ? saved : l))
    : [saved, ...state.routeLists];
  await persistWebState({ ...state, routeLists: nextLists });
  return saved;
}

export async function deleteRouteList(id: string): Promise<void> {
  const state = await getWebState();
  const nextLists = state.routeLists.filter((l) => l.id !== id);
  await persistWebState({ ...state, routeLists: nextLists });
}

export async function listCloudMembers(): Promise<CloudMember[]> {
  const state = await getWebState();
  return [...state.cloudMembers]
    .map((m) => ({
      ...m,
      userId: m.userId ?? m.deviceId,
    }))
    .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
}

export async function upsertLocalCloudMember(
  member: CloudMember
): Promise<void> {
  const deviceId = (member.userId ?? member.deviceId).trim();
  if (!deviceId) {
    return;
  }
  const state = await getWebState();
  const normalized: CloudMember = {
    deviceId,
    userId: member.userId?.trim() || deviceId,
    displayName:
      member.displayName.trim() || (member.role === 'admin' ? 'Admin' : 'Amico'),
    role: member.role,
    ...(member.createdAt !== undefined ? { createdAt: member.createdAt } : {}),
    lastSeenAt: member.lastSeenAt,
  };
  const exists = state.cloudMembers.some((m) => m.deviceId === deviceId);
  const nextMembers = exists
    ? state.cloudMembers.map((m) => (m.deviceId === deviceId ? normalized : m))
    : [normalized, ...state.cloudMembers];
  await persistWebState({ ...state, cloudMembers: nextMembers });
}

export async function listCloudSetters(): Promise<CloudSetter[]> {
  const state = await getWebState();
  return [...state.cloudSetters].sort((a, b) =>
    a.name.toLowerCase().localeCompare(b.name.toLowerCase())
  );
}

export async function getCloudSetter(id: string): Promise<CloudSetter | null> {
  const state = await getWebState();
  return state.cloudSetters.find((s) => s.id === id) ?? null;
}

export async function saveCloudSetter(input: {
  id?: string;
  name: string;
  createdAt?: string;
}): Promise<CloudSetter> {
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new Error('Il nome del tracciatore non può essere vuoto.');
  }
  if (trimmedName.includes(',')) {
    throw new Error('Il nome del tracciatore non può contenere virgole.');
  }

  const state = await getWebState();
  const nowIso = new Date().toISOString();
  const lower = trimmedName.toLowerCase();
  const existingByName = state.cloudSetters.find(
    (s) => s.name.trim().toLowerCase() === lower
  );

  if (existingByName && (!input.id || existingByName.id === input.id.trim())) {
    const updated: CloudSetter = {
      ...existingByName,
      name: trimmedName,
      updatedAt: nowIso,
    };
    const nextSetters = state.cloudSetters.map((s) =>
      s.id === existingByName.id ? updated : s
    );
    await persistWebState({ ...state, cloudSetters: nextSetters });
    return updated;
  }

  const setterId = input.id?.trim() || createId();
  const existing = state.cloudSetters.find((s) => s.id === setterId);
  const saved: CloudSetter = {
    id: setterId,
    name: trimmedName,
    createdAt: input.createdAt ?? existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  const nextSetters = existing
    ? state.cloudSetters.map((s) => (s.id === setterId ? saved : s))
    : [...state.cloudSetters, saved];
  await persistWebState({ ...state, cloudSetters: nextSetters });
  return saved;
}

export async function deleteCloudSetter(id: string): Promise<void> {
  const state = await getWebState();
  const nextSetters = state.cloudSetters.filter((s) => s.id !== id);
  await persistWebState({ ...state, cloudSetters: nextSetters });
}

export async function getRouteWithSteps(
  id: string
): Promise<RouteWithSteps | null> {
  const state = await getWebState();
  return state.routes.find((r) => r.id === id) ?? null;
}

export async function saveRouteWithSteps(
  route: Omit<Route, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
  steps: Array<Omit<RouteStep, 'id' | 'routeId'> & { id?: string }>
): Promise<RouteWithSteps> {
  const state = await getWebState();
  const routeId = route.id ?? createId();
  const nowIso = new Date().toISOString();
  const existing = state.routes.find((r) => r.id === routeId);
  const trimmedSetter = route.setterName?.trim();

  const resolvedSteps: RouteStep[] = [...steps]
    .sort((a, b) => a.stepOrder - b.stepOrder)
    .map((step) => ({
      id: step.id ?? createId(),
      routeId,
      wallId: step.wallId ?? WALL_PRIMARY_ID,
      stepOrder: step.stepOrder,
      holdId: step.holdId,
      freehandPath: step.freehandPath,
      role: step.role,
      ...(step.topGrade !== undefined ? { topGrade: step.topGrade } : {}),
      limb: step.limb,
      matchRule: step.matchRule,
      ...(step.note !== undefined ? { note: step.note } : {}),
    }));

  const saved: RouteWithSteps = {
    id: routeId,
    type: route.type,
    name: route.name,
    gradeFont: route.gradeFont,
    ...(route.secondaryGradeFont !== undefined
      ? { secondaryGradeFont: route.secondaryGradeFont }
      : {}),
    footRule: route.footRule,
    ...(trimmedSetter && trimmedSetter.length > 0
      ? { setterName: trimmedSetter }
      : {}),
    ...(route.notes !== undefined ? { notes: route.notes } : {}),
    createdAt: route.createdAt ?? existing?.createdAt ?? nowIso,
    updatedAt: route.updatedAt ?? nowIso,
    ...(existing?.ownerDeviceId ?? route.ownerDeviceId
      ? { ownerDeviceId: existing?.ownerDeviceId ?? route.ownerDeviceId }
      : {}),
    ...(existing?.ownerUserId ?? route.ownerUserId
      ? { ownerUserId: existing?.ownerUserId ?? route.ownerUserId }
      : {}),
    isCompleted:
      route.isCompleted !== undefined
        ? route.isCompleted
        : Boolean(existing?.isCompleted),
    isFavorite:
      route.isFavorite !== undefined
        ? route.isFavorite
        : Boolean(existing?.isFavorite),
    steps: resolvedSteps,
  };

  const nextRoutes = existing
    ? state.routes.map((r) => (r.id === routeId ? saved : r))
    : [saved, ...state.routes];
  await persistWebState({ ...state, routes: nextRoutes });
  return saved;
}

export async function updateRouteProjectGrade(
  id: string,
  gradeFont: FontGrade,
  secondaryGradeFont?: FontGrade
): Promise<RouteWithSteps> {
  const state = await getWebState();
  const existing = state.routes.find((r) => r.id === id);
  if (!existing) {
    throw new Error('Tracciato non trovato');
  }

  const resolvedSecondary =
    existing.type === 'giro' &&
    secondaryGradeFont &&
    secondaryGradeFont !== gradeFont
      ? secondaryGradeFont
      : undefined;
  const nowIso = new Date().toISOString();

  const { secondaryGradeFont: _prevSecondary, ...rest } = existing;
  const updated: RouteWithSteps = {
    ...rest,
    gradeFont,
    ...(resolvedSecondary !== undefined
      ? { secondaryGradeFont: resolvedSecondary }
      : {}),
    updatedAt: nowIso,
  };

  const nextRoutes = state.routes.map((r) => (r.id === id ? updated : r));
  await persistWebState({ ...state, routes: nextRoutes });
  return updated;
}

export async function toggleRouteCompleted(id: string): Promise<boolean> {
  const state = await getWebState();
  const target = state.routes.find((r) => r.id === id);
  if (!target) {
    throw new Error(`Tracciato non trovato: ${id}`);
  }
  const nextVal = !target.isCompleted;
  const nextRoutes = state.routes.map((r) =>
    r.id === id ? { ...r, isCompleted: nextVal } : r
  );
  await persistWebState({ ...state, routes: nextRoutes });
  return nextVal;
}

export async function toggleRouteFavorite(id: string): Promise<boolean> {
  const state = await getWebState();
  const target = state.routes.find((r) => r.id === id);
  if (!target) {
    throw new Error(`Tracciato non trovato: ${id}`);
  }
  const nextVal = !target.isFavorite;
  const nextRoutes = state.routes.map((r) =>
    r.id === id ? { ...r, isFavorite: nextVal } : r
  );
  await persistWebState({ ...state, routes: nextRoutes });
  return nextVal;
}

export async function getRouteFlags(
  id: string
): Promise<{ isCompleted: boolean; isFavorite: boolean } | null> {
  const state = await getWebState();
  const route = state.routes.find((r) => r.id === id);
  if (!route) {
    return null;
  }
  return {
    isCompleted: Boolean(route.isCompleted),
    isFavorite: Boolean(route.isFavorite),
  };
}

export async function listLocalMarkedRouteStates(): Promise<
  Array<{ routeId: string; isCompleted: boolean; isFavorite: boolean }>
> {
  const state = await getWebState();
  return state.routes
    .filter((r) => Boolean(r.isCompleted) || Boolean(r.isFavorite))
    .map((r) => ({
      routeId: r.id,
      isCompleted: Boolean(r.isCompleted),
      isFavorite: Boolean(r.isFavorite),
    }));
}

export async function clearLocalUserRouteStates(): Promise<void> {
  const state = await getWebState();
  const nextRoutes = state.routes.map((r) => ({
    ...r,
    isCompleted: false,
    isFavorite: false,
  }));
  await persistWebState({ ...state, routes: nextRoutes });
}

export async function deleteRoute(id: string): Promise<void> {
  const state = await getWebState();
  const nextRoutes = state.routes.filter((r) => r.id !== id);
  await persistWebState({ ...state, routes: nextRoutes });
}

export async function exportFullBackupJson(): Promise<string> {
  const state = await getWebState();
  const { primary: wall, secondary: secondaryWall, left: leftWall } = await getWalls();
  const primaryImg = parseDataUri(wall?.imageUri);
  const secondaryImg = parseDataUri(secondaryWall?.imageUri);
  const leftImg = parseDataUri(leftWall?.imageUri);

  const payload: WallBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    wall: wall
      ? {
          id: wall.id,
          name: wall.name,
          imageWidth: wall.imageWidth,
          imageHeight: wall.imageHeight,
          updatedAt: wall.updatedAt,
          ...primaryImg,
        }
      : null,
    ...(secondaryWall
      ? {
          secondaryWall: {
            id: secondaryWall.id,
            name: secondaryWall.name,
            imageWidth: secondaryWall.imageWidth,
            imageHeight: secondaryWall.imageHeight,
            updatedAt: secondaryWall.updatedAt,
            ...secondaryImg,
          },
        }
      : {}),
    ...(leftWall
      ? {
          leftWall: {
            id: leftWall.id,
            name: leftWall.name,
            imageWidth: leftWall.imageWidth,
            imageHeight: leftWall.imageHeight,
            updatedAt: leftWall.updatedAt,
            ...leftImg,
          },
        }
      : {}),
    holds: state.holds,
    routes: state.routes,
  };
  return serializeWallBackup(payload);
}

export async function importFullBackupJson(
  jsonString: string
): Promise<Wall | null> {
  const payload = parseWallBackup(jsonString);
  const state = await getWebState();
  const nextWalls: Wall[] = [];

  if (payload.wall) {
    nextWalls.push({
      id: payload.wall.id ?? WALL_PRIMARY_ID,
      name: payload.wall.name,
      imageUri: base64ToDataUri(
        payload.wall.imageBase64,
        payload.wall.imageExtension
      ),
      imageWidth: payload.wall.imageWidth,
      imageHeight: payload.wall.imageHeight,
      updatedAt: payload.wall.updatedAt,
    });
  }
  if (payload.secondaryWall) {
    nextWalls.push({
      id: payload.secondaryWall.id ?? WALL_SECONDARY_ID,
      name: payload.secondaryWall.name,
      imageUri: base64ToDataUri(
        payload.secondaryWall.imageBase64,
        payload.secondaryWall.imageExtension
      ),
      imageWidth: payload.secondaryWall.imageWidth,
      imageHeight: payload.secondaryWall.imageHeight,
      updatedAt: payload.secondaryWall.updatedAt,
    });
  }
  if (payload.leftWall) {
    nextWalls.push({
      id: payload.leftWall.id ?? WALL_LEFT_ID,
      name: payload.leftWall.name,
      imageUri: base64ToDataUri(
        payload.leftWall.imageBase64,
        payload.leftWall.imageExtension
      ),
      imageWidth: payload.leftWall.imageWidth,
      imageHeight: payload.leftWall.imageHeight,
      updatedAt: payload.leftWall.updatedAt,
    });
  }

  await persistWebState({
    ...state,
    walls: nextWalls,
    holds: payload.holds,
    routes: payload.routes,
  });
  return nextWalls[0] ?? null;
}

export async function exportSingleRouteJson(id: string): Promise<string> {
  const route = await getRouteWithSteps(id);
  if (!route) {
    throw new Error(`Tracciato non trovato: ${id}`);
  }
  return serializeSingleRoute({
    version: 1,
    exportedAt: new Date().toISOString(),
    route,
  });
}

export async function importSingleRouteJson(
  jsonString: string
): Promise<RouteWithSteps> {
  const payload = parseSingleRoute(jsonString);
  const state = await getWebState();
  const existingHoldIds = new Set(state.holds.map((h) => h.id));
  const exists = state.routes.some((r) => r.id === payload.route.id);
  const routeId = exists ? createId() : payload.route.id;

  const steps = payload.route.steps.map((step) => ({
    ...step,
    id: exists ? createId() : step.id,
    routeId,
    holdId: step.holdId && existingHoldIds.has(step.holdId) ? step.holdId : null,
  }));

  return saveRouteWithSteps({ ...payload.route, id: routeId }, steps);
}

export async function getRouteStepIndex(): Promise<RouteStepIndex> {
  const state = await getWebState();
  const stepCounts: Record<string, number> = {};
  const routeHoldIds: Record<string, string[]> = {};

  for (const r of state.routes) {
    stepCounts[r.id] = r.steps.length;
    const set = new Set<string>();
    for (const s of r.steps) {
      if (s.holdId) {
        set.add(s.holdId);
      }
    }
    if (set.size > 0) {
      routeHoldIds[r.id] = Array.from(set);
    }
  }
  return { stepCounts, routeHoldIds };
}

export async function listAllRoutesWithSteps(): Promise<RouteWithSteps[]> {
  const state = await getWebState();
  return [...state.routes];
}

export async function readWallPhotoForCloud(
  uri?: string
): Promise<{ imageBase64?: string; imageExtension?: string }> {
  return parseDataUri(uri);
}

export async function getCloudSettings(): Promise<CloudSettings> {
  const state = await getWebState();
  const s = state.cloudSettings;
  const sessionToken = (s.sessionToken ?? '').trim();
  const storedRole: CloudRole =
    s.role === 'admin' || s.role === 'friend' ? s.role : 'viewer';

  if (!sessionToken) {
    if (storedRole !== 'viewer') {
      const cleaned: CloudSettings = {
        deviceId: s.deviceId,
        sessionToken: '',
        userId: null,
        username: '',
        role: 'viewer',
        defaultSetterName: '',
        lastSyncedAt: s.lastSyncedAt ?? null,
      };
      await persistWebState({ ...state, cloudSettings: cleaned });
      return cleaned;
    }
    return {
      deviceId: s.deviceId,
      sessionToken: '',
      userId: null,
      username: '',
      role: 'viewer',
      defaultSetterName: (s.defaultSetterName ?? '').trim(),
      lastSyncedAt: s.lastSyncedAt ?? null,
    };
  }

  const userId = s.userId?.trim() || null;
  const username = (s.username ?? '').trim();
  const defaultSetterName = username
    ? username
    : (s.defaultSetterName ?? '').trim();

  return {
    deviceId: s.deviceId,
    sessionToken,
    userId,
    username,
    role: storedRole,
    defaultSetterName,
    lastSyncedAt: s.lastSyncedAt ?? null,
  };
}

export async function saveCloudSettingsPatch(
  patch: Partial<Omit<CloudSettings, 'deviceId'>>
): Promise<CloudSettings> {
  const state = await getWebState();
  const nextSessionToken =
    patch.sessionToken !== undefined
      ? patch.sessionToken.trim()
      : (state.cloudSettings.sessionToken ?? '').trim();
  const nextUsername =
    patch.username !== undefined
      ? patch.username.trim()
      : (state.cloudSettings.username ?? '').trim();
  const nextDefaultSetterName =
    patch.defaultSetterName !== undefined
      ? patch.defaultSetterName.trim()
      : nextSessionToken && nextUsername
        ? nextUsername
        : (state.cloudSettings.defaultSetterName ?? '').trim();
  const nextSettings: CloudSettings = {
    deviceId: state.cloudSettings.deviceId,
    sessionToken: nextSessionToken,
    userId:
      patch.userId !== undefined
        ? patch.userId
          ? patch.userId.trim()
          : null
        : state.cloudSettings.userId ?? null,
    username: nextUsername,
    role: patch.role !== undefined ? patch.role : state.cloudSettings.role,
    defaultSetterName:
      nextSessionToken && nextUsername ? nextUsername : nextDefaultSetterName,
    lastSyncedAt:
      patch.lastSyncedAt !== undefined
        ? patch.lastSyncedAt
        : state.cloudSettings.lastSyncedAt ?? null,
  };
  await persistWebState({ ...state, cloudSettings: nextSettings });
  return getCloudSettings();
}

const WEB_INTERVAL_TIMER_STORAGE_KEY = 'bclimb_interval_timer_v1';
let memoryIntervalTimerConfig: IntervalTimerConfig | null = null;

export async function getIntervalTimerConfig(): Promise<IntervalTimerConfig> {
  try {
    const storage = globalThis.localStorage;
    if (storage) {
      const raw = storage.getItem(WEB_INTERVAL_TIMER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<IntervalTimerConfig>;
        const clamped = clampTimerConfig(
          parsed && typeof parsed === 'object' ? parsed : {}
        );
        memoryIntervalTimerConfig = clamped;
        return clamped;
      }
    }
  } catch {
    // Fallback to in-memory config
  }
  return memoryIntervalTimerConfig
    ? { ...memoryIntervalTimerConfig }
    : { ...DEFAULT_INTERVAL_TIMER_CONFIG };
}

export async function saveIntervalTimerConfig(
  config: IntervalTimerConfig
): Promise<IntervalTimerConfig> {
  const clamped = clampTimerConfig(config);
  memoryIntervalTimerConfig = clamped;
  try {
    globalThis.localStorage?.setItem(
      WEB_INTERVAL_TIMER_STORAGE_KEY,
      JSON.stringify(clamped)
    );
  } catch {
    // Ignore storage quota/availability errors
  }
  return clamped;
}

export async function enqueueSyncItem(item: {
  entityType: SyncEntityType;
  entityId: string;
  action: SyncActionType;
  payloadJson?: string | null;
}): Promise<void> {
  const state = await getWebState();
  const filtered = state.syncQueue.filter(
    (q) => !(q.entityType === item.entityType && q.entityId === item.entityId)
  );
  const nextItem: SyncQueueItem = {
    id: createId(),
    entityType: item.entityType,
    entityId: item.entityId,
    action: item.action,
    payloadJson: item.payloadJson ?? null,
    createdAt: new Date().toISOString(),
  };
  await persistWebState({ ...state, syncQueue: [...filtered, nextItem] });
}

export async function listSyncQueue(): Promise<SyncQueueItem[]> {
  const state = await getWebState();
  return [...state.syncQueue];
}

export async function getSyncQueueCount(): Promise<number> {
  const state = await getWebState();
  return state.syncQueue.length;
}

export async function removeSyncQueueItem(id: string): Promise<void> {
  const state = await getWebState();
  await persistWebState({
    ...state,
    syncQueue: state.syncQueue.filter((q) => q.id !== id),
  });
}

export async function clearSyncQueue(): Promise<void> {
  const state = await getWebState();
  await persistWebState({
    ...state,
    syncQueue: [],
  });
}

export async function applyCloudPullBatch(
  batch: CloudPullBatch
): Promise<{ appliedRoutes: number; removedRoutes: number; appliedHolds: number }> {
  const state = await getWebState();
  const pendingRouteIds = new Set(
    state.syncQueue
      .filter((q) => q.entityType === 'route')
      .map((q) => q.entityId)
  );
  const pendingListIds = new Set(
    state.syncQueue
      .filter((q) => q.entityType === 'list')
      .map((q) => q.entityId)
  );
  const pendingSetterIds = new Set(
    state.syncQueue
      .filter((q) => q.entityType === 'setter')
      .map((q) => q.entityId)
  );
  const pendingRouteStateIds = new Set(
    state.syncQueue
      .filter((q) => q.entityType === 'route_state')
      .map((q) => q.entityId)
  );
  const hasPendingHolds = state.syncQueue.some((q) => q.entityType === 'holds');

  // 1. Walls
  const wallMap = new Map(state.walls.map((w) => [w.id, w]));
  for (const cw of batch.walls) {
    if (cw.deletedAt) {
      if (cw.id !== WALL_PRIMARY_ID) {
        wallMap.delete(cw.id);
      }
      continue;
    }
    const existing = wallMap.get(cw.id);
    const nextUri = cw.imageBase64
      ? base64ToDataUri(cw.imageBase64, cw.imageExtension)
      : existing?.imageUri ?? '';
    wallMap.set(cw.id, {
      id: cw.id,
      name: cw.name,
      imageUri: nextUri,
      imageWidth: cw.imageWidth,
      imageHeight: cw.imageHeight,
      updatedAt: cw.updatedAt,
    });
  }

  // 2. Holds
  let appliedHolds = 0;
  const holdMap = new Map(state.holds.map((h) => [h.id, h]));
  if (!hasPendingHolds) {
    for (const ch of batch.holds) {
      if (ch.deletedAt) {
        holdMap.delete(ch.id);
      } else {
        holdMap.set(ch.id, {
          id: ch.id,
          wallId: ch.wallId,
          shapeType: ch.shapeType,
          geometry: ch.geometry,
          ...(ch.label ? { label: ch.label } : {}),
        });
        appliedHolds += 1;
      }
    }
  }

  // 3. Routes (preserving local isCompleted / isFavorite!)
  let appliedRoutes = 0;
  let removedRoutes = 0;
  const routeMap = new Map(state.routes.map((r) => [r.id, r]));

  for (const entry of batch.routes) {
    const id = entry.route.id;
    if (pendingRouteIds.has(id)) {
      continue;
    }
    if (entry.deletedAt) {
      if (routeMap.delete(id)) {
        removedRoutes += 1;
      }
      continue;
    }
    const existing = routeMap.get(id);
    const resolvedOwnerDeviceId =
      existing?.ownerDeviceId ?? entry.route.ownerDeviceId;
    const resolvedOwnerUserId =
      existing?.ownerUserId ?? entry.route.ownerUserId;
    routeMap.set(id, {
      ...entry.route,
      ...(resolvedOwnerDeviceId !== undefined
        ? { ownerDeviceId: resolvedOwnerDeviceId }
        : {}),
      ...(resolvedOwnerUserId !== undefined
        ? { ownerUserId: resolvedOwnerUserId }
        : {}),
      isCompleted: Boolean(existing?.isCompleted),
      isFavorite: Boolean(existing?.isFavorite),
    });
    appliedRoutes += 1;
  }

  // 4. Route lists
  const listMap = new Map(state.routeLists.map((l) => [l.id, l]));
  if (batch.lists) {
    for (const entry of batch.lists) {
      const id = entry.list.id;
      if (pendingListIds.has(id)) {
        continue;
      }
      if (entry.deletedAt) {
        listMap.delete(id);
        continue;
      }
      listMap.set(id, {
        ...entry.list,
        name: entry.list.name.trim(),
        routeIds: normalizeRouteListIds(entry.list.routeIds),
      });
    }
  }

  // 5. Cloud members
  let nextMembers = state.cloudMembers;
  if (batch.members !== undefined) {
    const memberMap = new Map<string, CloudMember>();
    for (const member of batch.members) {
      const deviceId = (member.userId ?? member.deviceId).trim();
      if (!deviceId) continue;
      memberMap.set(deviceId, {
        deviceId,
        userId: member.userId?.trim() || deviceId,
        displayName:
          member.displayName.trim() ||
          (member.role === 'admin' ? 'Admin' : 'Amico'),
        role: member.role,
        ...(member.createdAt !== undefined
          ? { createdAt: member.createdAt }
          : {}),
        lastSeenAt: member.lastSeenAt,
      });
    }
    nextMembers = Array.from(memberMap.values()).sort((a, b) =>
      b.lastSeenAt.localeCompare(a.lastSeenAt)
    );
  }

  // 6. Cloud setters
  const setterMap = new Map(state.cloudSetters.map((s) => [s.id, s]));
  if (batch.setters) {
    for (const entry of batch.setters) {
      const id = entry.setter.id;
      if (pendingSetterIds.has(id)) {
        continue;
      }
      if (entry.deletedAt) {
        setterMap.delete(id);
        continue;
      }
      const cleanName = entry.setter.name.trim();
      if (!cleanName) continue;
      setterMap.set(id, {
        ...entry.setter,
        name: cleanName,
      });
    }
  }

  // 7. Apply per-user route states (skip routes with pending local route_state sync)
  if (batch.userRouteStates !== undefined) {
    const stateByRouteId = new Map(
      batch.userRouteStates.map((st) => [st.routeId, st])
    );
    if (batch.userRouteStatesFullSnapshot) {
      for (const [routeId, route] of routeMap.entries()) {
        if (pendingRouteStateIds.has(routeId)) {
          continue;
        }
        const st = stateByRouteId.get(routeId);
        routeMap.set(routeId, {
          ...route,
          isCompleted: Boolean(st?.isCompleted),
          isFavorite: Boolean(st?.isFavorite),
        });
      }
    } else {
      for (const st of batch.userRouteStates) {
        if (pendingRouteStateIds.has(st.routeId)) {
          continue;
        }
        const route = routeMap.get(st.routeId);
        if (!route) {
          continue;
        }
        routeMap.set(st.routeId, {
          ...route,
          isCompleted: Boolean(st.isCompleted),
          isFavorite: Boolean(st.isFavorite),
        });
      }
    }
  }

  await persistWebState({
    ...state,
    walls: Array.from(wallMap.values()).sort((a, b) => a.id - b.id),
    holds: Array.from(holdMap.values()),
    routes: Array.from(routeMap.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    ),
    routeLists: Array.from(listMap.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    ),
    cloudMembers: nextMembers,
    cloudSetters: Array.from(setterMap.values()).sort((a, b) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase())
    ),
  });

  return { appliedRoutes, removedRoutes, appliedHolds };
}
