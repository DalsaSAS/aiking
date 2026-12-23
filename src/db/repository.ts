import { Directory, EncodingType, File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  DEFAULT_LEFT_WALL_NAME,
  DEFAULT_SECONDARY_WALL_NAME,
  DEFAULT_WALL_NAME,
  WALL_LEFT_ID,
  WALL_PRIMARY_ID,
  WALL_SECONDARY_ID,
  WALL_STORAGE_DIR,
} from '@/constants';
import type {
  CloudMember,
  CloudRole,
  CloudSetter,
  CloudSettings,
  FontGrade,
  FootRule,
  Hold,
  HoldGeometry,
  MatchRule,
  NormalizedPoint,
  Route,
  RouteList,
  RouteStep,
  RouteType,
  RouteWithSteps,
  StepLimb,
  StepRole,
  SyncActionType,
  SyncEntityType,
  SyncQueueItem,
  UserRouteState,
  Wall,
  WallBackupPayload,
} from '@/types/climbing';
import { normalizeRouteListIds } from '@/cloud/permissions';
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
import { getDatabase, withDbTransaction } from './database';

interface WallRow {
  id: number;
  name: string;
  image_uri: string;
  image_width: number;
  image_height: number;
  updated_at: string;
}

interface HoldRow {
  id: string;
  wall_id: number;
  shape_type: 'circle' | 'polygon';
  geometry_json: string;
  label: string | null;
}

interface RouteRow {
  id: string;
  type: RouteType;
  name: string;
  grade_font: FontGrade;
  secondary_grade_font: FontGrade | null;
  foot_rule: FootRule;
  setter_name: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string | null;
  owner_device_id: string | null;
  owner_user_id: string | null;
  is_completed: number;
  is_favorite: number;
}

interface RouteStepRow {
  id: string;
  route_id: string;
  wall_id: number;
  step_order: number;
  hold_id: string | null;
  freehand_path_json: string | null;
  role: StepRole;
  top_grade: FontGrade | null;
  limb: StepLimb;
  match_rule: MatchRule;
  note: string | null;
}

interface RouteListRow {
  id: string;
  name: string;
  route_ids_json: string;
  created_at: string;
  updated_at: string;
}

interface CloudMemberRow {
  device_id: string;
  display_name: string;
  role: Exclude<CloudRole, 'viewer'>;
  last_seen_at: string;
}

interface CloudSetterRow {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

function createId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) {
    return randomUuid;
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function mapWallRow(row: WallRow): Wall {
  return {
    id: row.id,
    name: row.name,
    imageUri: row.image_uri,
    imageWidth: row.image_width,
    imageHeight: row.image_height,
    updatedAt: row.updated_at,
  };
}

function mapHoldRow(row: HoldRow): Hold {
  return {
    id: row.id,
    wallId: row.wall_id,
    shapeType: row.shape_type,
    geometry: JSON.parse(row.geometry_json) as HoldGeometry,
    ...(row.label !== null ? { label: row.label } : {}),
  };
}

function mapRouteRow(row: RouteRow): Route {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    gradeFont: row.grade_font,
    ...(row.secondary_grade_font !== null
      ? { secondaryGradeFont: row.secondary_grade_font }
      : {}),
    footRule: row.foot_rule,
    ...(row.setter_name !== null ? { setterName: row.setter_name } : {}),
    ...(row.notes !== null ? { notes: row.notes } : {}),
    createdAt: row.created_at,
    ...(row.updated_at !== null ? { updatedAt: row.updated_at } : {}),
    ...(row.owner_device_id !== null
      ? { ownerDeviceId: row.owner_device_id }
      : {}),
    ...(row.owner_user_id != null ? { ownerUserId: row.owner_user_id } : {}),
    isCompleted: Boolean(row.is_completed),
    isFavorite: Boolean(row.is_favorite),
  };
}

function mapRouteStepRow(row: RouteStepRow): RouteStep {
  return {
    id: row.id,
    routeId: row.route_id,
    wallId: row.wall_id ?? WALL_PRIMARY_ID,
    stepOrder: row.step_order,
    holdId: row.hold_id,
    freehandPath: row.freehand_path_json
      ? (JSON.parse(row.freehand_path_json) as NormalizedPoint[])
      : null,
    role: row.role,
    ...(row.top_grade !== null ? { topGrade: row.top_grade } : {}),
    limb: row.limb,
    matchRule: row.match_rule,
    ...(row.note !== null ? { note: row.note } : {}),
  };
}

function parseRouteIdsJson(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return normalizeRouteListIds(
      parsed.filter((item): item is string => typeof item === 'string')
    );
  } catch {
    return [];
  }
}

function mapRouteListRow(row: RouteListRow): RouteList {
  return {
    id: row.id,
    name: row.name,
    routeIds: parseRouteIdsJson(row.route_ids_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCloudMemberRow(row: CloudMemberRow): CloudMember {
  return {
    deviceId: row.device_id,
    userId: row.device_id,
    displayName: row.display_name,
    role: row.role === 'admin' ? 'admin' : 'friend',
    lastSeenAt: row.last_seen_at,
  };
}

function mapCloudSetterRow(row: CloudSetterRow): CloudSetter {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getWallDirectory(): Directory {
  const dir = new Directory(Paths.document, WALL_STORAGE_DIR);
  dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function normalizeImageExtension(extension?: string): string {
  if (!extension) {
    return '.jpg';
  }
  const clean = extension.trim().toLowerCase();
  if (!clean) {
    return '.jpg';
  }
  return clean.startsWith('.') ? clean : `.${clean}`;
}

function tryDeleteManagedPhoto(uri: string, wallDirUri: string): void {
  if (!uri || !uri.startsWith(wallDirUri)) {
    return;
  }
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Ignore best-effort cleanup failure
  }
}

export async function getWall(): Promise<Wall | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<WallRow>(
    'SELECT id, name, image_uri, image_width, image_height, updated_at FROM wall ORDER BY id ASC LIMIT 1'
  );
  return row ? mapWallRow(row) : null;
}

export async function getWalls(): Promise<{
  primary: Wall | null;
  secondary: Wall | null;
  left: Wall | null;
}> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<WallRow>(
    'SELECT id, name, image_uri, image_width, image_height, updated_at FROM wall ORDER BY id ASC'
  );
  const primaryRow = rows.find((r) => r.id === WALL_PRIMARY_ID) ?? rows[0] ?? null;
  const secondaryRow =
    rows.find((r) => r.id === WALL_SECONDARY_ID) ?? null;
  const leftRow = rows.find((r) => r.id === WALL_LEFT_ID) ?? null;
  return {
    primary: primaryRow ? mapWallRow(primaryRow) : null,
    secondary: secondaryRow ? mapWallRow(secondaryRow) : null,
    left: leftRow ? mapWallRow(leftRow) : null,
  };
}

export async function saveWallPhoto(
  sourceUri: string,
  width: number,
  height: number,
  name?: string,
  wallId: number = WALL_PRIMARY_ID
): Promise<Wall> {
  const wallDir = getWallDirectory();
  const sourceFile = new File(sourceUri);
  const ext = normalizeImageExtension(sourceFile.extension);
  const targetFile = new File(wallDir, `wall-${wallId}-${Date.now()}${ext}`);

  await sourceFile.copy(targetFile, { overwrite: true });

  const now = new Date().toISOString();
  let previousImageUri: string | null = null;

  try {
    const savedWall = await withDbTransaction(async (db) => {
      const existing = await db.getFirstAsync<WallRow>(
        'SELECT id, name, image_uri, image_width, image_height, updated_at FROM wall WHERE id = ?',
        [wallId]
      );

      if (existing) {
        previousImageUri = existing.image_uri;
        const nextName = name?.trim() ? name.trim() : existing.name;
        await db.runAsync(
          'UPDATE wall SET name = ?, image_uri = ?, image_width = ?, image_height = ?, updated_at = ? WHERE id = ?',
          [nextName, targetFile.uri, width, height, now, existing.id]
        );
        return {
          id: existing.id,
          name: nextName,
          imageUri: targetFile.uri,
          imageWidth: width,
          imageHeight: height,
          updatedAt: now,
        };
      }

      const defaultName =
        wallId === WALL_SECONDARY_ID
          ? DEFAULT_SECONDARY_WALL_NAME
          : wallId === WALL_LEFT_ID
            ? DEFAULT_LEFT_WALL_NAME
            : DEFAULT_WALL_NAME;
      const nextName = name?.trim() ? name.trim() : defaultName;
      await db.runAsync(
        'INSERT INTO wall (id, name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        [wallId, nextName, targetFile.uri, width, height, now]
      );
      return {
        id: wallId,
        name: nextName,
        imageUri: targetFile.uri,
        imageWidth: width,
        imageHeight: height,
        updatedAt: now,
      };
    });

    if (previousImageUri && previousImageUri !== targetFile.uri) {
      tryDeleteManagedPhoto(previousImageUri, wallDir.uri);
    }

    return savedWall;
  } catch (error) {
    tryDeleteManagedPhoto(targetFile.uri, wallDir.uri);
    throw error;
  }
}

export async function deleteSideWall(wallId: number): Promise<void> {
  if (wallId === WALL_PRIMARY_ID) {
    return;
  }
  const wallDir = getWallDirectory();
  let previousImageUri: string | null = null;

  await withDbTransaction(async (db) => {
    const existing = await db.getFirstAsync<WallRow>(
      'SELECT id, name, image_uri, image_width, image_height, updated_at FROM wall WHERE id = ?',
      [wallId]
    );
    if (!existing) {
      return;
    }
    previousImageUri = existing.image_uri;
    await db.runAsync('DELETE FROM route_steps WHERE wall_id = ?', [wallId]);
    await db.runAsync('DELETE FROM wall WHERE id = ?', [wallId]);
  });

  if (previousImageUri) {
    tryDeleteManagedPhoto(previousImageUri, wallDir.uri);
  }
}

export async function deleteSecondaryWall(): Promise<void> {
  return deleteSideWall(WALL_SECONDARY_ID);
}

export async function deleteLeftWall(): Promise<void> {
  return deleteSideWall(WALL_LEFT_ID);
}

export async function listHolds(wallId?: number): Promise<Hold[]> {
  const db = await getDatabase();
  const rows =
    wallId !== undefined
      ? await db.getAllAsync<HoldRow>(
          'SELECT id, wall_id, shape_type, geometry_json, label FROM holds WHERE wall_id = ? ORDER BY rowid ASC',
          [wallId]
        )
      : await db.getAllAsync<HoldRow>(
          'SELECT id, wall_id, shape_type, geometry_json, label FROM holds ORDER BY rowid ASC'
        );

  return rows.map(mapHoldRow);
}

export async function saveHold(
  hold: Omit<Hold, 'id'> & { id?: string }
): Promise<Hold> {
  const db = await getDatabase();
  const id = hold.id ?? createId();

  await db.runAsync(
    'INSERT INTO holds (id, wall_id, shape_type, geometry_json, label) VALUES (?, ?, ?, ?, ?)',
    [
      id,
      hold.wallId,
      hold.shapeType,
      JSON.stringify(hold.geometry),
      hold.label ?? null,
    ]
  );

  return {
    id,
    wallId: hold.wallId,
    shapeType: hold.shapeType,
    geometry: hold.geometry,
    ...(hold.label !== undefined ? { label: hold.label } : {}),
  };
}

export async function updateHold(hold: Hold): Promise<Hold> {
  const db = await getDatabase();
  const result = await db.runAsync(
    'UPDATE holds SET wall_id = ?, shape_type = ?, geometry_json = ?, label = ? WHERE id = ?',
    [
      hold.wallId,
      hold.shapeType,
      JSON.stringify(hold.geometry),
      hold.label ?? null,
      hold.id,
    ]
  );

  if (result.changes === 0) {
    throw new Error(`Presa non trovata: ${hold.id}`);
  }

  return hold;
}

export async function deleteHold(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM holds WHERE id = ?', [id]);
}

export async function listSetters(type?: RouteType): Promise<string[]> {
  const db = await getDatabase();
  const whereSql = type
    ? 'WHERE type = ? AND setter_name IS NOT NULL AND TRIM(setter_name) != ""'
    : 'WHERE setter_name IS NOT NULL AND TRIM(setter_name) != ""';
  const params = type ? [type] : [];
  const rows = await db.getAllAsync<{ setter_name: string }>(
    `SELECT setter_name FROM routes ${whereSql}`,
    params
  );
  const seen = new Map<string, string>();
  for (const row of rows) {
    for (const name of parseSetterNames(row.setter_name)) {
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
  const db = await getDatabase();

  const clauses: string[] = [];
  const params: (string | number)[] = [];

  if (type) {
    clauses.push('type = ?');
    params.push(type);
  }

  if (gradeFilter) {
    clauses.push('(grade_font = ? OR secondary_grade_font = ?)');
    params.push(gradeFilter, gradeFilter);
  }

  if (setterFilter && setterFilter.trim().length > 0) {
    clauses.push('setter_name IS NOT NULL AND TRIM(setter_name) != ""');
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await db.getAllAsync<RouteRow>(
    `SELECT id, type, name, grade_font, secondary_grade_font, foot_rule, setter_name, notes, created_at, updated_at, owner_device_id, owner_user_id, is_completed, is_favorite FROM routes ${whereSql} ORDER BY created_at DESC`,
    params
  );

  const routes = rows.map(mapRouteRow);
  return filterRoutesByGradeAndQuery(routes, gradeFilter, searchQuery, setterFilter);
}

export async function listAllRoutes(): Promise<Route[]> {
  return listRoutes();
}

export async function listRouteLists(): Promise<RouteList[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<RouteListRow>(
    'SELECT id, name, route_ids_json, created_at, updated_at FROM route_lists ORDER BY updated_at DESC'
  );
  return rows.map(mapRouteListRow);
}

export async function getRouteList(id: string): Promise<RouteList | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<RouteListRow>(
    'SELECT id, name, route_ids_json, created_at, updated_at FROM route_lists WHERE id = ?',
    [id]
  );
  return row ? mapRouteListRow(row) : null;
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
  const dedupedRouteIds = normalizeRouteListIds(input.routeIds);
  const listId = input.id?.trim() || createId();
  const nowIso = new Date().toISOString();

  return withDbTransaction(async (db) => {
    const existing = await db.getFirstAsync<{ created_at: string }>(
      'SELECT created_at FROM route_lists WHERE id = ?',
      [listId]
    );
    const createdAt = input.createdAt ?? existing?.created_at ?? nowIso;

    await db.runAsync(
      `INSERT INTO route_lists (id, name, route_ids_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         route_ids_json = excluded.route_ids_json,
         updated_at = excluded.updated_at`,
      [listId, trimmedName, JSON.stringify(dedupedRouteIds), createdAt, nowIso]
    );

    return {
      id: listId,
      name: trimmedName,
      routeIds: dedupedRouteIds,
      createdAt,
      updatedAt: nowIso,
    };
  });
}

export async function deleteRouteList(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM route_lists WHERE id = ?', [id]);
}

export async function listCloudMembers(): Promise<CloudMember[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<CloudMemberRow>(
    'SELECT device_id, display_name, role, last_seen_at FROM cloud_members ORDER BY last_seen_at DESC'
  );
  return rows.map(mapCloudMemberRow);
}

export async function upsertLocalCloudMember(
  member: CloudMember
): Promise<void> {
  const deviceId = (member.userId ?? member.deviceId).trim();
  if (!deviceId) {
    return;
  }
  const displayName =
    member.displayName.trim() || (member.role === 'admin' ? 'Admin' : 'Amico');
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO cloud_members (device_id, display_name, role, last_seen_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(device_id) DO UPDATE SET
       display_name = excluded.display_name,
       role = excluded.role,
       last_seen_at = excluded.last_seen_at`,
    [deviceId, displayName, member.role, member.lastSeenAt]
  );
}

export async function listCloudSetters(): Promise<CloudSetter[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<CloudSetterRow>(
    'SELECT id, name, created_at, updated_at FROM cloud_setters ORDER BY LOWER(TRIM(name)) ASC'
  );
  return rows.map(mapCloudSetterRow);
}

export async function getCloudSetter(id: string): Promise<CloudSetter | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<CloudSetterRow>(
    'SELECT id, name, created_at, updated_at FROM cloud_setters WHERE id = ?',
    [id]
  );
  return row ? mapCloudSetterRow(row) : null;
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

  const nowIso = new Date().toISOString();

  return withDbTransaction(async (db) => {
    const existingByName = await db.getFirstAsync<CloudSetterRow>(
      'SELECT id, name, created_at, updated_at FROM cloud_setters WHERE LOWER(TRIM(name)) = LOWER(?) LIMIT 1',
      [trimmedName]
    );
    if (existingByName && (!input.id || existingByName.id === input.id.trim())) {
      await db.runAsync(
        'UPDATE cloud_setters SET name = ?, updated_at = ? WHERE id = ?',
        [trimmedName, nowIso, existingByName.id]
      );
      return {
        id: existingByName.id,
        name: trimmedName,
        createdAt: existingByName.created_at,
        updatedAt: nowIso,
      };
    }

    const setterId = input.id?.trim() || createId();
    const existing = await db.getFirstAsync<{ created_at: string }>(
      'SELECT created_at FROM cloud_setters WHERE id = ?',
      [setterId]
    );
    const createdAt = input.createdAt ?? existing?.created_at ?? nowIso;

    await db.runAsync(
      `INSERT INTO cloud_setters (id, name, created_at, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         updated_at = excluded.updated_at`,
      [setterId, trimmedName, createdAt, nowIso]
    );

    return {
      id: setterId,
      name: trimmedName,
      createdAt,
      updatedAt: nowIso,
    };
  });
}

export async function deleteCloudSetter(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM cloud_setters WHERE id = ?', [id]);
}

export async function getRouteWithSteps(id: string): Promise<RouteWithSteps | null> {
  const db = await getDatabase();
  const routeRow = await db.getFirstAsync<RouteRow>(
    'SELECT id, type, name, grade_font, secondary_grade_font, foot_rule, setter_name, notes, created_at, updated_at, owner_device_id, owner_user_id, is_completed, is_favorite FROM routes WHERE id = ?',
    [id]
  );

  if (!routeRow) {
    return null;
  }

  const stepRows = await db.getAllAsync<RouteStepRow>(
    'SELECT id, route_id, wall_id, step_order, hold_id, freehand_path_json, role, top_grade, limb, match_rule, note FROM route_steps WHERE route_id = ? ORDER BY step_order ASC',
    [id]
  );

  return {
    ...mapRouteRow(routeRow),
    steps: stepRows.map(mapRouteStepRow),
  };
}

async function persistRouteWithSteps(
  db: SQLiteDatabase,
  route: Omit<Route, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
  steps: Array<Omit<RouteStep, 'id' | 'routeId'> & { id?: string }>
): Promise<RouteWithSteps> {
  const routeId = route.id ?? createId();
  const nowIso = new Date().toISOString();
  const createdAt = route.createdAt ?? nowIso;
  const updatedAt = route.updatedAt ?? nowIso;

  const trimmedSetter = route.setterName?.trim();
  const hasIsCompleted = route.isCompleted !== undefined ? 1 : 0;
  const hasIsFavorite = route.isFavorite !== undefined ? 1 : 0;

  await db.runAsync(
    `INSERT INTO routes (id, type, name, grade_font, secondary_grade_font, foot_rule, setter_name, notes, created_at, updated_at, owner_device_id, owner_user_id, is_completed, is_favorite)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       type = excluded.type,
       name = excluded.name,
       grade_font = excluded.grade_font,
       secondary_grade_font = excluded.secondary_grade_font,
       foot_rule = excluded.foot_rule,
       setter_name = excluded.setter_name,
       notes = excluded.notes,
       updated_at = excluded.updated_at,
       owner_device_id = COALESCE(routes.owner_device_id, excluded.owner_device_id),
       owner_user_id = COALESCE(routes.owner_user_id, excluded.owner_user_id),
       is_completed = CASE WHEN ? = 1 THEN excluded.is_completed ELSE routes.is_completed END,
       is_favorite = CASE WHEN ? = 1 THEN excluded.is_favorite ELSE routes.is_favorite END`,
    [
      routeId,
      route.type,
      route.name,
      route.gradeFont,
      route.secondaryGradeFont ?? null,
      route.footRule,
      trimmedSetter && trimmedSetter.length > 0 ? trimmedSetter : null,
      route.notes ?? null,
      createdAt,
      updatedAt,
      route.ownerDeviceId ?? null,
      route.ownerUserId ?? null,
      route.isCompleted ? 1 : 0,
      route.isFavorite ? 1 : 0,
      hasIsCompleted,
      hasIsFavorite,
    ]
  );

  const savedStatus = await db.getFirstAsync<{
    is_completed: number;
    is_favorite: number;
    owner_device_id: string | null;
    owner_user_id: string | null;
  }>(
    'SELECT is_completed, is_favorite, owner_device_id, owner_user_id FROM routes WHERE id = ?',
    [routeId]
  );

  await db.runAsync('DELETE FROM route_steps WHERE route_id = ?', [routeId]);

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

  for (const step of resolvedSteps) {
    await db.runAsync(
      'INSERT INTO route_steps (id, route_id, wall_id, step_order, hold_id, freehand_path_json, role, top_grade, limb, match_rule, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        step.id,
        step.routeId,
        step.wallId ?? WALL_PRIMARY_ID,
        step.stepOrder,
        step.holdId,
        step.freehandPath ? JSON.stringify(step.freehandPath) : null,
        step.role,
        step.topGrade ?? null,
        step.limb,
        step.matchRule,
        step.note ?? null,
      ]
    );
  }

  return {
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
    createdAt,
    updatedAt,
    ...(savedStatus?.owner_device_id
      ? { ownerDeviceId: savedStatus.owner_device_id }
      : {}),
    ...(savedStatus?.owner_user_id
      ? { ownerUserId: savedStatus.owner_user_id }
      : {}),
    isCompleted: Boolean(savedStatus?.is_completed),
    isFavorite: Boolean(savedStatus?.is_favorite),
    steps: resolvedSteps,
  };
}

export async function saveRouteWithSteps(
  route: Omit<Route, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
  steps: Array<Omit<RouteStep, 'id' | 'routeId'> & { id?: string }>
): Promise<RouteWithSteps> {
  return withDbTransaction((db) => persistRouteWithSteps(db, route, steps));
}

export async function updateRouteProjectGrade(
  id: string,
  gradeFont: FontGrade,
  secondaryGradeFont?: FontGrade
): Promise<RouteWithSteps> {
  return withDbTransaction(async (db) => {
    const routeRow = await db.getFirstAsync<RouteRow>(
      'SELECT id, type, name, grade_font, secondary_grade_font, foot_rule, setter_name, notes, created_at, updated_at, owner_device_id, owner_user_id, is_completed, is_favorite FROM routes WHERE id = ?',
      [id]
    );
    if (!routeRow) {
      throw new Error('Tracciato non trovato');
    }

    const resolvedSecondary =
      routeRow.type === 'giro' &&
      secondaryGradeFont &&
      secondaryGradeFont !== gradeFont
        ? secondaryGradeFont
        : undefined;
    const nowIso = new Date().toISOString();

    await db.runAsync(
      'UPDATE routes SET grade_font = ?, secondary_grade_font = ?, updated_at = ? WHERE id = ?',
      [gradeFont, resolvedSecondary ?? null, nowIso, id]
    );

    const stepRows = await db.getAllAsync<RouteStepRow>(
      'SELECT id, route_id, wall_id, step_order, hold_id, freehand_path_json, role, top_grade, limb, match_rule, note FROM route_steps WHERE route_id = ? ORDER BY step_order ASC',
      [id]
    );

    const updatedRoute = mapRouteRow({
      ...routeRow,
      grade_font: gradeFont,
      secondary_grade_font: resolvedSecondary ?? null,
      updated_at: nowIso,
    });

    return {
      ...updatedRoute,
      steps: stepRows.map(mapRouteStepRow),
    };
  });
}

export async function toggleRouteCompleted(id: string): Promise<boolean> {
  return withDbTransaction(async (db) => {
    const result = await db.runAsync(
      'UPDATE routes SET is_completed = CASE WHEN is_completed = 0 THEN 1 ELSE 0 END WHERE id = ?',
      [id]
    );
    if (result.changes === 0) {
      throw new Error(`Tracciato non trovato: ${id}`);
    }
    const row = await db.getFirstAsync<{ is_completed: number }>(
      'SELECT is_completed FROM routes WHERE id = ?',
      [id]
    );
    return Boolean(row?.is_completed);
  });
}

export async function toggleRouteFavorite(id: string): Promise<boolean> {
  return withDbTransaction(async (db) => {
    const result = await db.runAsync(
      'UPDATE routes SET is_favorite = CASE WHEN is_favorite = 0 THEN 1 ELSE 0 END WHERE id = ?',
      [id]
    );
    if (result.changes === 0) {
      throw new Error(`Tracciato non trovato: ${id}`);
    }
    const row = await db.getFirstAsync<{ is_favorite: number }>(
      'SELECT is_favorite FROM routes WHERE id = ?',
      [id]
    );
    return Boolean(row?.is_favorite);
  });
}

export async function getRouteFlags(
  id: string
): Promise<{ isCompleted: boolean; isFavorite: boolean } | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{
    is_completed: number;
    is_favorite: number;
  }>('SELECT is_completed, is_favorite FROM routes WHERE id = ?', [id]);
  if (!row) {
    return null;
  }
  return {
    isCompleted: Boolean(row.is_completed),
    isFavorite: Boolean(row.is_favorite),
  };
}

export async function listLocalMarkedRouteStates(): Promise<
  Array<{ routeId: string; isCompleted: boolean; isFavorite: boolean }>
> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    is_completed: number;
    is_favorite: number;
  }>(
    'SELECT id, is_completed, is_favorite FROM routes WHERE is_completed != 0 OR is_favorite != 0'
  );
  return rows.map((row) => ({
    routeId: row.id,
    isCompleted: Boolean(row.is_completed),
    isFavorite: Boolean(row.is_favorite),
  }));
}

export async function clearLocalUserRouteStates(): Promise<void> {
  await withDbTransaction(async (db) => {
    await db.runAsync('UPDATE routes SET is_completed = 0, is_favorite = 0');
  });
}

export async function deleteRoute(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM routes WHERE id = ?', [id]);
}

async function readWallPhotoBase64(
  uri?: string
): Promise<{ imageBase64?: string; imageExtension?: string }> {
  if (!uri) {
    return {};
  }
  try {
    const photoFile = new File(uri);
    if (photoFile.exists) {
      return {
        imageBase64: await photoFile.base64(),
        imageExtension: normalizeImageExtension(photoFile.extension),
      };
    }
  } catch {
    // Omit image bytes if local file is missing or unreadable
  }
  return {};
}

export async function exportFullBackupJson(): Promise<string> {
  const db = await getDatabase();
  const { primary: wall, secondary: secondaryWall, left: leftWall } = await getWalls();
  const holds = await listHolds();
  const routeRows = await db.getAllAsync<RouteRow>(
    'SELECT id, type, name, grade_font, secondary_grade_font, foot_rule, setter_name, notes, created_at, updated_at, owner_device_id, owner_user_id, is_completed, is_favorite FROM routes ORDER BY created_at DESC'
  );
  const stepRows = await db.getAllAsync<RouteStepRow>(
    'SELECT id, route_id, wall_id, step_order, hold_id, freehand_path_json, role, top_grade, limb, match_rule, note FROM route_steps ORDER BY route_id ASC, step_order ASC'
  );

  const stepsByRoute = new Map<string, RouteStep[]>();
  for (const row of stepRows) {
    const step = mapRouteStepRow(row);
    const list = stepsByRoute.get(step.routeId);
    if (list) {
      list.push(step);
    } else {
      stepsByRoute.set(step.routeId, [step]);
    }
  }

  const routes: RouteWithSteps[] = routeRows.map((row) => {
    const route = mapRouteRow(row);
    return {
      ...route,
      steps: stepsByRoute.get(route.id) ?? [],
    };
  });

  const [primaryImg, secondaryImg, leftImg] = await Promise.all([
    readWallPhotoBase64(wall?.imageUri),
    readWallPhotoBase64(secondaryWall?.imageUri),
    readWallPhotoBase64(leftWall?.imageUri),
  ]);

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
          ...(primaryImg.imageBase64 !== undefined
            ? { imageBase64: primaryImg.imageBase64 }
            : {}),
          ...(primaryImg.imageExtension !== undefined
            ? { imageExtension: primaryImg.imageExtension }
            : {}),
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
            ...(secondaryImg.imageBase64 !== undefined
              ? { imageBase64: secondaryImg.imageBase64 }
              : {}),
            ...(secondaryImg.imageExtension !== undefined
              ? { imageExtension: secondaryImg.imageExtension }
              : {}),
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
            ...(leftImg.imageBase64 !== undefined
              ? { imageBase64: leftImg.imageBase64 }
              : {}),
            ...(leftImg.imageExtension !== undefined
              ? { imageExtension: leftImg.imageExtension }
              : {}),
          },
        }
      : {}),
    holds,
    routes,
  };

  return serializeWallBackup(payload);
}

export async function importFullBackupJson(jsonString: string): Promise<Wall | null> {
  const payload = parseWallBackup(jsonString);
  const wallDir = getWallDirectory();

  let newPhotoUri = '';
  if (payload.wall?.imageBase64) {
    const ext = normalizeImageExtension(payload.wall.imageExtension);
    const targetFile = new File(wallDir, `wall-1-${Date.now()}${ext}`);
    targetFile.create({ intermediates: true, overwrite: true });
    await targetFile.write(payload.wall.imageBase64, {
      encoding: EncodingType.Base64,
    });
    newPhotoUri = targetFile.uri;
  }

  let newSecondaryPhotoUri = '';
  if (payload.secondaryWall?.imageBase64) {
    const ext = normalizeImageExtension(payload.secondaryWall.imageExtension);
    const targetFile = new File(wallDir, `wall-2-${Date.now()}${ext}`);
    targetFile.create({ intermediates: true, overwrite: true });
    await targetFile.write(payload.secondaryWall.imageBase64, {
      encoding: EncodingType.Base64,
    });
    newSecondaryPhotoUri = targetFile.uri;
  }

  let newLeftPhotoUri = '';
  if (payload.leftWall?.imageBase64) {
    const ext = normalizeImageExtension(payload.leftWall.imageExtension);
    const targetFile = new File(wallDir, `wall-3-${Date.now()}${ext}`);
    targetFile.create({ intermediates: true, overwrite: true });
    await targetFile.write(payload.leftWall.imageBase64, {
      encoding: EncodingType.Base64,
    });
    newLeftPhotoUri = targetFile.uri;
  }

  const previousPhotoUris: string[] = [];

  try {
    const restoredWall = await withDbTransaction(async (db) => {
      const existingWalls = await db.getAllAsync<WallRow>(
        'SELECT id, name, image_uri, image_width, image_height, updated_at FROM wall'
      );
      for (const ew of existingWalls) {
        if (ew.image_uri) {
          previousPhotoUris.push(ew.image_uri);
        }
      }

      await db.runAsync('DELETE FROM route_steps');
      await db.runAsync('DELETE FROM routes');
      await db.runAsync('DELETE FROM holds');
      await db.runAsync('DELETE FROM wall');

      let wallResult: Wall | null = null;
      if (payload.wall) {
        const wallId = payload.wall.id ?? WALL_PRIMARY_ID;
        await db.runAsync(
          'INSERT INTO wall (id, name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
          [
            wallId,
            payload.wall.name,
            newPhotoUri,
            payload.wall.imageWidth,
            payload.wall.imageHeight,
            payload.wall.updatedAt,
          ]
        );

        wallResult = {
          id: wallId,
          name: payload.wall.name,
          imageUri: newPhotoUri,
          imageWidth: payload.wall.imageWidth,
          imageHeight: payload.wall.imageHeight,
          updatedAt: payload.wall.updatedAt,
        };
      }

      let secondaryWallId: number | null = null;
      if (payload.secondaryWall) {
        secondaryWallId = payload.secondaryWall.id ?? WALL_SECONDARY_ID;
        await db.runAsync(
          'INSERT INTO wall (id, name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
          [
            secondaryWallId,
            payload.secondaryWall.name,
            newSecondaryPhotoUri,
            payload.secondaryWall.imageWidth,
            payload.secondaryWall.imageHeight,
            payload.secondaryWall.updatedAt,
          ]
        );
      }

      let leftWallId: number | null = null;
      if (payload.leftWall) {
        leftWallId = payload.leftWall.id ?? WALL_LEFT_ID;
        await db.runAsync(
          'INSERT INTO wall (id, name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
          [
            leftWallId,
            payload.leftWall.name,
            newLeftPhotoUri,
            payload.leftWall.imageWidth,
            payload.leftWall.imageHeight,
            payload.leftWall.updatedAt,
          ]
        );
      }

      const insertedHoldIds = new Set<string>();
      for (const hold of payload.holds) {
        const resolvedWallId =
          hold.wallId === WALL_SECONDARY_ID && secondaryWallId !== null
            ? secondaryWallId
            : hold.wallId === WALL_LEFT_ID && leftWallId !== null
              ? leftWallId
              : (wallResult?.id ?? WALL_PRIMARY_ID);
        await db.runAsync(
          'INSERT INTO holds (id, wall_id, shape_type, geometry_json, label) VALUES (?, ?, ?, ?, ?)',
          [
            hold.id,
            resolvedWallId,
            hold.shapeType,
            JSON.stringify(hold.geometry),
            hold.label ?? null,
          ]
        );
        insertedHoldIds.add(hold.id);
      }

      for (const route of payload.routes) {
        const sanitizedSteps = route.steps.map((step) => ({
          ...step,
          holdId: step.holdId && insertedHoldIds.has(step.holdId) ? step.holdId : null,
        }));
        await persistRouteWithSteps(db, route, sanitizedSteps);
      }

      return wallResult;
    });

    for (const oldUri of previousPhotoUris) {
      if (
        oldUri !== newPhotoUri &&
        oldUri !== newSecondaryPhotoUri &&
        oldUri !== newLeftPhotoUri
      ) {
        tryDeleteManagedPhoto(oldUri, wallDir.uri);
      }
    }

    return restoredWall;
  } catch (error) {
    if (newPhotoUri) {
      tryDeleteManagedPhoto(newPhotoUri, wallDir.uri);
    }
    if (newSecondaryPhotoUri) {
      tryDeleteManagedPhoto(newSecondaryPhotoUri, wallDir.uri);
    }
    if (newLeftPhotoUri) {
      tryDeleteManagedPhoto(newLeftPhotoUri, wallDir.uri);
    }
    throw error;
  }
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
  const db = await getDatabase();

  const holdRows = await db.getAllAsync<{ id: string }>('SELECT id FROM holds');
  const existingHoldIds = new Set(holdRows.map((row) => row.id));

  const existingRoute = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM routes WHERE id = ?',
    [payload.route.id]
  );

  const shouldAssignNewIds = existingRoute !== null;
  const routeId = shouldAssignNewIds ? createId() : payload.route.id;

  const steps = payload.route.steps.map((step) => ({
    ...step,
    id: shouldAssignNewIds ? createId() : step.id,
    routeId,
    holdId: step.holdId && existingHoldIds.has(step.holdId) ? step.holdId : null,
  }));

  return withDbTransaction((txDb) =>
    persistRouteWithSteps(
      txDb,
      {
        ...payload.route,
        id: routeId,
      },
      steps
    )
  );
}

// ============================================================================
// Cloud Settings, Offline Sync Queue & Non-Destructive Cloud Merge Helpers
// ============================================================================

export interface RouteStepIndex {
  stepCounts: Record<string, number>;
  routeHoldIds: Record<string, string[]>;
}

export async function getRouteStepIndex(): Promise<RouteStepIndex> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    route_id: string;
    hold_id: string | null;
  }>('SELECT route_id, hold_id FROM route_steps');

  const stepCounts: Record<string, number> = {};
  const holdSets = new Map<string, Set<string>>();

  for (const row of rows) {
    stepCounts[row.route_id] = (stepCounts[row.route_id] ?? 0) + 1;
    if (row.hold_id) {
      let set = holdSets.get(row.route_id);
      if (!set) {
        set = new Set<string>();
        holdSets.set(row.route_id, set);
      }
      set.add(row.hold_id);
    }
  }

  const routeHoldIds: Record<string, string[]> = {};
  for (const [routeId, holdSet] of holdSets) {
    routeHoldIds[routeId] = Array.from(holdSet);
  }

  return { stepCounts, routeHoldIds };
}

export async function listAllRoutesWithSteps(): Promise<RouteWithSteps[]> {
  const db = await getDatabase();
  const routeRows = await db.getAllAsync<RouteRow>(
    'SELECT id, type, name, grade_font, secondary_grade_font, foot_rule, setter_name, notes, created_at, updated_at, owner_device_id, owner_user_id, is_completed, is_favorite FROM routes ORDER BY created_at DESC'
  );
  const stepRows = await db.getAllAsync<RouteStepRow>(
    'SELECT id, route_id, wall_id, step_order, hold_id, freehand_path_json, role, top_grade, limb, match_rule, note FROM route_steps ORDER BY route_id ASC, step_order ASC'
  );

  const stepsByRoute = new Map<string, RouteStep[]>();
  for (const row of stepRows) {
    const step = mapRouteStepRow(row);
    const list = stepsByRoute.get(step.routeId);
    if (list) {
      list.push(step);
    } else {
      stepsByRoute.set(step.routeId, [step]);
    }
  }

  return routeRows.map((row) => {
    const route = mapRouteRow(row);
    return {
      ...route,
      steps: stepsByRoute.get(route.id) ?? [],
    };
  });
}

export async function readWallPhotoForCloud(
  uri?: string
): Promise<{ imageBase64?: string; imageExtension?: string }> {
  return readWallPhotoBase64(uri);
}

export async function getCloudSettings(): Promise<CloudSettings> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    'SELECT key, value FROM cloud_settings'
  );
  const map = new Map(rows.map((r) => [r.key, r.value]));

  let deviceId = map.get('device_id')?.trim();
  if (!deviceId) {
    deviceId = createId();
    await db.runAsync(
      'INSERT OR REPLACE INTO cloud_settings (key, value) VALUES (?, ?)',
      ['device_id', deviceId]
    );
  }

  const sessionToken = (map.get('session_token') ?? '').trim();
  const rawRole = map.get('role');
  const storedRole: CloudRole =
    rawRole === 'admin' || rawRole === 'friend' ? rawRole : 'viewer';
  const lastSyncedAt = map.get('last_synced_at') || null;

  if (!sessionToken) {
    if (map.has('pin')) {
      await db.runAsync("DELETE FROM cloud_settings WHERE key = 'pin'");
    }
    if (storedRole !== 'viewer') {
      await db.runAsync(
        'INSERT OR REPLACE INTO cloud_settings (key, value) VALUES (?, ?)',
        ['role', 'viewer']
      );
      await db.runAsync(
        'INSERT OR REPLACE INTO cloud_settings (key, value) VALUES (?, ?)',
        ['user_id', '']
      );
      await db.runAsync(
        'INSERT OR REPLACE INTO cloud_settings (key, value) VALUES (?, ?)',
        ['username', '']
      );
      await db.runAsync(
        'INSERT OR REPLACE INTO cloud_settings (key, value) VALUES (?, ?)',
        ['default_setter_name', '']
      );
      return {
        deviceId,
        sessionToken: '',
        userId: null,
        username: '',
        role: 'viewer',
        defaultSetterName: '',
        lastSyncedAt,
      };
    }
    return {
      deviceId,
      sessionToken: '',
      userId: null,
      username: '',
      role: 'viewer',
      defaultSetterName: (map.get('default_setter_name') ?? '').trim(),
      lastSyncedAt,
    };
  }

  const userId = map.get('user_id')?.trim() || null;
  const username = (map.get('username') ?? '').trim();
  const defaultSetterName = username
    ? username
    : (map.get('default_setter_name') ?? '').trim();

  return {
    deviceId,
    sessionToken,
    userId,
    username,
    role: storedRole,
    defaultSetterName,
    lastSyncedAt,
  };
}

export async function saveCloudSettingsPatch(
  patch: Partial<Omit<CloudSettings, 'deviceId'>>
): Promise<CloudSettings> {
  await withDbTransaction(async (db) => {
    await db.runAsync("DELETE FROM cloud_settings WHERE key = 'pin'");
    const entries: Array<[string, string]> = [];
    if (patch.sessionToken !== undefined) {
      entries.push(['session_token', patch.sessionToken.trim()]);
    }
    if (patch.userId !== undefined) {
      entries.push(['user_id', patch.userId ? patch.userId.trim() : '']);
    }
    if (patch.username !== undefined) {
      const trimmedUsername = patch.username.trim();
      entries.push(['username', trimmedUsername]);
      if (trimmedUsername && patch.defaultSetterName === undefined) {
        entries.push(['default_setter_name', trimmedUsername]);
      }
    }
    if (patch.role !== undefined) {
      entries.push(['role', patch.role]);
    }
    if (patch.defaultSetterName !== undefined) {
      entries.push(['default_setter_name', patch.defaultSetterName.trim()]);
    }
    if (patch.lastSyncedAt !== undefined) {
      entries.push(['last_synced_at', patch.lastSyncedAt ?? '']);
    }
    for (const [k, v] of entries) {
      await db.runAsync(
        'INSERT OR REPLACE INTO cloud_settings (key, value) VALUES (?, ?)',
        [k, v]
      );
    }
  });
  return getCloudSettings();
}

const INTERVAL_TIMER_SETTINGS_KEY = 'interval_timer_config';

export async function getIntervalTimerConfig(): Promise<IntervalTimerConfig> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM cloud_settings WHERE key = ?',
    [INTERVAL_TIMER_SETTINGS_KEY]
  );
  if (!row?.value) {
    return { ...DEFAULT_INTERVAL_TIMER_CONFIG };
  }
  try {
    const parsed = JSON.parse(row.value) as Partial<IntervalTimerConfig>;
    return clampTimerConfig(parsed && typeof parsed === 'object' ? parsed : {});
  } catch {
    return { ...DEFAULT_INTERVAL_TIMER_CONFIG };
  }
}

export async function saveIntervalTimerConfig(
  config: IntervalTimerConfig
): Promise<IntervalTimerConfig> {
  const clamped = clampTimerConfig(config);
  const db = await getDatabase();
  await db.runAsync(
    'INSERT OR REPLACE INTO cloud_settings (key, value) VALUES (?, ?)',
    [INTERVAL_TIMER_SETTINGS_KEY, JSON.stringify(clamped)]
  );
  return clamped;
}

export async function enqueueSyncItem(item: {
  entityType: SyncEntityType;
  entityId: string;
  action: SyncActionType;
  payloadJson?: string | null;
}): Promise<void> {
  const now = new Date().toISOString();
  await withDbTransaction(async (db) => {
    await db.runAsync(
      'DELETE FROM sync_queue WHERE entity_type = ? AND entity_id = ?',
      [item.entityType, item.entityId]
    );
    await db.runAsync(
      'INSERT INTO sync_queue (id, entity_type, entity_id, action, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [
        createId(),
        item.entityType,
        item.entityId,
        item.action,
        item.payloadJson ?? null,
        now,
      ]
    );
  });
}

export async function listSyncQueue(): Promise<SyncQueueItem[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    entity_type: SyncEntityType;
    entity_id: string;
    action: SyncActionType;
    payload_json: string | null;
    created_at: string;
  }>(
    'SELECT id, entity_type, entity_id, action, payload_json, created_at FROM sync_queue ORDER BY created_at ASC'
  );
  return rows.map((r) => ({
    id: r.id,
    entityType: r.entity_type,
    entityId: r.entity_id,
    action: r.action,
    payloadJson: r.payload_json,
    createdAt: r.created_at,
  }));
}

export async function getSyncQueueCount(): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) AS count FROM sync_queue'
  );
  return row?.count ?? 0;
}

export async function removeSyncQueueItem(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM sync_queue WHERE id = ?', [id]);
}

export async function clearSyncQueue(): Promise<void> {
  await withDbTransaction(async (db) => {
    await db.runAsync('DELETE FROM sync_queue');
  });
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

export async function applyCloudPullBatch(
  batch: CloudPullBatch
): Promise<{ appliedRoutes: number; removedRoutes: number; appliedHolds: number }> {
  const wallDir = getWallDirectory();
  const writtenPhotos = new Map<number, string>();
  const oldPhotoUrisToDelete: string[] = [];

  for (const wall of batch.walls) {
    if (!wall.deletedAt && wall.imageBase64) {
      const ext = normalizeImageExtension(wall.imageExtension);
      const targetFile = new File(
        wallDir,
        `wall-cloud-${wall.id}-${Date.now()}${ext}`
      );
      targetFile.create({ intermediates: true, overwrite: true });
      await targetFile.write(wall.imageBase64, {
        encoding: EncodingType.Base64,
      });
      writtenPhotos.set(wall.id, targetFile.uri);
    }
  }

  let appliedRoutes = 0;
  let removedRoutes = 0;
  let appliedHolds = 0;

  try {
    await withDbTransaction(async (db) => {
      const pendingRows = await db.getAllAsync<{
        entity_type: string;
        entity_id: string;
      }>('SELECT entity_type, entity_id FROM sync_queue');
      const pendingRouteIds = new Set(
        pendingRows
          .filter((r) => r.entity_type === 'route')
          .map((r) => r.entity_id)
      );
      const pendingListIds = new Set(
        pendingRows
          .filter((r) => r.entity_type === 'list')
          .map((r) => r.entity_id)
      );
      const pendingSetterIds = new Set(
        pendingRows
          .filter((r) => r.entity_type === 'setter')
          .map((r) => r.entity_id)
      );
      const pendingRouteStateIds = new Set(
        pendingRows
          .filter((r) => r.entity_type === 'route_state')
          .map((r) => r.entity_id)
      );
      const hasPendingHolds = pendingRows.some((r) => r.entity_type === 'holds');

      // 1. Apply walls
      for (const wall of batch.walls) {
        const existing = await db.getFirstAsync<WallRow>(
          'SELECT id, name, image_uri, image_width, image_height, updated_at FROM wall WHERE id = ?',
          [wall.id]
        );
        if (wall.deletedAt) {
          if (existing && wall.id !== WALL_PRIMARY_ID) {
            if (existing.image_uri) {
              oldPhotoUrisToDelete.push(existing.image_uri);
            }
            await db.runAsync('DELETE FROM wall WHERE id = ?', [wall.id]);
          }
          continue;
        }

        const newUri = writtenPhotos.get(wall.id) ?? existing?.image_uri ?? '';
        if (existing) {
          if (
            writtenPhotos.has(wall.id) &&
            existing.image_uri &&
            existing.image_uri !== newUri
          ) {
            oldPhotoUrisToDelete.push(existing.image_uri);
          }
          await db.runAsync(
            'UPDATE wall SET name = ?, image_uri = ?, image_width = ?, image_height = ?, updated_at = ? WHERE id = ?',
            [
              wall.name,
              newUri,
              wall.imageWidth,
              wall.imageHeight,
              wall.updatedAt,
              wall.id,
            ]
          );
        } else {
          await db.runAsync(
            'INSERT INTO wall (id, name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
            [
              wall.id,
              wall.name,
              newUri,
              wall.imageWidth,
              wall.imageHeight,
              wall.updatedAt,
            ]
          );
        }
      }

      // 2. Apply holds (skip if admin has unsynced local hold changes pending)
      if (!hasPendingHolds) {
        for (const hold of batch.holds) {
          if (hold.deletedAt) {
            await db.runAsync('DELETE FROM holds WHERE id = ?', [hold.id]);
          } else {
            await db.runAsync(
              `INSERT INTO holds (id, wall_id, shape_type, geometry_json, label)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 wall_id = excluded.wall_id,
                 shape_type = excluded.shape_type,
                 geometry_json = excluded.geometry_json,
                 label = excluded.label`,
              [
                hold.id,
                hold.wallId,
                hold.shapeType,
                JSON.stringify(hold.geometry),
                hold.label ?? null,
              ]
            );
            appliedHolds += 1;
          }
        }
      }

      const holdRows = await db.getAllAsync<{ id: string }>(
        'SELECT id FROM holds'
      );
      const validHoldIds = new Set(holdRows.map((h) => h.id));

      // 3. Apply routes (preserving local is_completed / is_favorite!)
      for (const entry of batch.routes) {
        const routeId = entry.route.id;
        if (pendingRouteIds.has(routeId)) {
          continue;
        }
        if (entry.deletedAt) {
          const res = await db.runAsync('DELETE FROM routes WHERE id = ?', [
            routeId,
          ]);
          if (res.changes > 0) {
            removedRoutes += 1;
          }
          continue;
        }

        const sanitizedSteps = entry.route.steps.map((step) => ({
          ...step,
          holdId:
            step.holdId && validHoldIds.has(step.holdId) ? step.holdId : null,
        }));

        // Pass isCompleted & isFavorite as undefined so persistRouteWithSteps
        // keeps existing local flags untouched and defaults new routes to 0!
        await persistRouteWithSteps(
          db,
          {
            id: entry.route.id,
            type: entry.route.type,
            name: entry.route.name,
            gradeFont: entry.route.gradeFont,
            ...(entry.route.secondaryGradeFont !== undefined
              ? { secondaryGradeFont: entry.route.secondaryGradeFont }
              : {}),
            footRule: entry.route.footRule,
            ...(entry.route.setterName !== undefined
              ? { setterName: entry.route.setterName }
              : {}),
            ...(entry.route.notes !== undefined
              ? { notes: entry.route.notes }
              : {}),
            createdAt: entry.route.createdAt,
            ...(entry.route.updatedAt !== undefined
              ? { updatedAt: entry.route.updatedAt }
              : {}),
            ...(entry.route.ownerDeviceId !== undefined
              ? { ownerDeviceId: entry.route.ownerDeviceId }
              : {}),
            ...(entry.route.ownerUserId !== undefined
              ? { ownerUserId: entry.route.ownerUserId }
              : {}),
          },
          sanitizedSteps
        );
        appliedRoutes += 1;
      }

      // 4. Apply route lists (skip items with pending local sync queue edits)
      if (batch.lists) {
        for (const entry of batch.lists) {
          const listId = entry.list.id;
          if (pendingListIds.has(listId)) {
            continue;
          }
          if (entry.deletedAt) {
            await db.runAsync('DELETE FROM route_lists WHERE id = ?', [listId]);
            continue;
          }
          const dedupedIds = normalizeRouteListIds(entry.list.routeIds);
          await db.runAsync(
            `INSERT INTO route_lists (id, name, route_ids_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               route_ids_json = excluded.route_ids_json,
               updated_at = excluded.updated_at`,
            [
              listId,
              entry.list.name.trim(),
              JSON.stringify(dedupedIds),
              entry.list.createdAt,
              entry.list.updatedAt,
            ]
          );
        }
      }

      // 5. Apply cloud members (replace active members snapshot from cloud)
      if (batch.members !== undefined) {
        await db.runAsync('DELETE FROM cloud_members');
        for (const member of batch.members) {
          const deviceId = (member.userId ?? member.deviceId).trim();
          if (!deviceId) continue;
          const displayName =
            member.displayName.trim() ||
            (member.role === 'admin' ? 'Admin' : 'Amico');
          await db.runAsync(
            `INSERT INTO cloud_members (device_id, display_name, role, last_seen_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(device_id) DO UPDATE SET
               display_name = excluded.display_name,
               role = excluded.role,
               last_seen_at = excluded.last_seen_at`,
            [deviceId, displayName, member.role, member.lastSeenAt]
          );
        }
      }

      // 6. Apply cloud setters (skip items with pending local sync queue edits)
      if (batch.setters) {
        for (const entry of batch.setters) {
          const setterId = entry.setter.id;
          if (pendingSetterIds.has(setterId)) {
            continue;
          }
          if (entry.deletedAt) {
            await db.runAsync('DELETE FROM cloud_setters WHERE id = ?', [
              setterId,
            ]);
            continue;
          }
          const cleanName = entry.setter.name.trim();
          if (!cleanName) continue;
          await db.runAsync(
            `INSERT INTO cloud_setters (id, name, created_at, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               updated_at = excluded.updated_at`,
            [setterId, cleanName, entry.setter.createdAt, entry.setter.updatedAt]
          );
        }
      }

      // 7. Apply per-user route states (skip routes with pending local route_state sync)
      if (batch.userRouteStates !== undefined) {
        const stateByRouteId = new Map(
          batch.userRouteStates.map((st) => [st.routeId, st])
        );
        if (batch.userRouteStatesFullSnapshot) {
          const allRouteRows = await db.getAllAsync<{ id: string }>(
            'SELECT id FROM routes'
          );
          for (const routeRow of allRouteRows) {
            if (pendingRouteStateIds.has(routeRow.id)) {
              continue;
            }
            const st = stateByRouteId.get(routeRow.id);
            await db.runAsync(
              'UPDATE routes SET is_completed = ?, is_favorite = ? WHERE id = ?',
              [st?.isCompleted ? 1 : 0, st?.isFavorite ? 1 : 0, routeRow.id]
            );
          }
        } else {
          for (const st of batch.userRouteStates) {
            if (pendingRouteStateIds.has(st.routeId)) {
              continue;
            }
            await db.runAsync(
              'UPDATE routes SET is_completed = ?, is_favorite = ? WHERE id = ?',
              [st.isCompleted ? 1 : 0, st.isFavorite ? 1 : 0, st.routeId]
            );
          }
        }
      }
    });

    for (const oldUri of oldPhotoUrisToDelete) {
      tryDeleteManagedPhoto(oldUri, wallDir.uri);
    }

    return { appliedRoutes, removedRoutes, appliedHolds };
  } catch (error) {
    for (const uri of writtenPhotos.values()) {
      tryDeleteManagedPhoto(uri, wallDir.uri);
    }
    throw error;
  }
}
