import { Directory, EncodingType, File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import { DEFAULT_WALL_NAME, WALL_STORAGE_DIR } from '@/constants';
import type {
  FontGrade,
  FootRule,
  Hold,
  HoldGeometry,
  MatchRule,
  NormalizedPoint,
  Route,
  RouteStep,
  RouteType,
  RouteWithSteps,
  StepLimb,
  StepRole,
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
  foot_rule: FootRule;
  notes: string | null;
  created_at: string;
}

interface RouteStepRow {
  id: string;
  route_id: string;
  step_order: number;
  hold_id: string | null;
  freehand_path_json: string | null;
  role: StepRole;
  limb: StepLimb;
  match_rule: MatchRule;
  note: string | null;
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
    footRule: row.foot_rule,
    ...(row.notes !== null ? { notes: row.notes } : {}),
    createdAt: row.created_at,
  };
}

function mapRouteStepRow(row: RouteStepRow): RouteStep {
  return {
    id: row.id,
    routeId: row.route_id,
    stepOrder: row.step_order,
    holdId: row.hold_id,
    freehandPath: row.freehand_path_json
      ? (JSON.parse(row.freehand_path_json) as NormalizedPoint[])
      : null,
    role: row.role,
    limb: row.limb,
    matchRule: row.match_rule,
    ...(row.note !== null ? { note: row.note } : {}),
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

export async function saveWallPhoto(
  sourceUri: string,
  width: number,
  height: number,
  name?: string
): Promise<Wall> {
  const wallDir = getWallDirectory();
  const sourceFile = new File(sourceUri);
  const ext = normalizeImageExtension(sourceFile.extension);
  const targetFile = new File(wallDir, `wall-${Date.now()}${ext}`);

  await sourceFile.copy(targetFile, { overwrite: true });

  const now = new Date().toISOString();
  let previousImageUri: string | null = null;

  try {
    const savedWall = await withDbTransaction(async (db) => {
      const existing = await db.getFirstAsync<WallRow>(
        'SELECT id, name, image_uri, image_width, image_height, updated_at FROM wall ORDER BY id ASC LIMIT 1'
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

      const nextName = name?.trim() ? name.trim() : DEFAULT_WALL_NAME;
      const result = await db.runAsync(
        'INSERT INTO wall (name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?)',
        [nextName, targetFile.uri, width, height, now]
      );
      return {
        id: result.lastInsertRowId,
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

export async function listRoutes(
  type?: RouteType,
  gradeFilter?: FontGrade | null,
  searchQuery?: string
): Promise<Route[]> {
  const db = await getDatabase();

  const clauses: string[] = [];
  const params: (string | number)[] = [];

  if (type) {
    clauses.push('type = ?');
    params.push(type);
  }

  if (gradeFilter) {
    clauses.push('grade_font = ?');
    params.push(gradeFilter);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await db.getAllAsync<RouteRow>(
    `SELECT id, type, name, grade_font, foot_rule, notes, created_at FROM routes ${whereSql} ORDER BY created_at DESC`,
    params
  );

  const routes = rows.map(mapRouteRow);
  return filterRoutesByGradeAndQuery(routes, gradeFilter, searchQuery);
}

export async function getRouteWithSteps(id: string): Promise<RouteWithSteps | null> {
  const db = await getDatabase();
  const routeRow = await db.getFirstAsync<RouteRow>(
    'SELECT id, type, name, grade_font, foot_rule, notes, created_at FROM routes WHERE id = ?',
    [id]
  );

  if (!routeRow) {
    return null;
  }

  const stepRows = await db.getAllAsync<RouteStepRow>(
    'SELECT id, route_id, step_order, hold_id, freehand_path_json, role, limb, match_rule, note FROM route_steps WHERE route_id = ? ORDER BY step_order ASC',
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
  const createdAt = route.createdAt ?? new Date().toISOString();

  await db.runAsync(
    `INSERT INTO routes (id, type, name, grade_font, foot_rule, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       type = excluded.type,
       name = excluded.name,
       grade_font = excluded.grade_font,
       foot_rule = excluded.foot_rule,
       notes = excluded.notes`,
    [
      routeId,
      route.type,
      route.name,
      route.gradeFont,
      route.footRule,
      route.notes ?? null,
      createdAt,
    ]
  );

  await db.runAsync('DELETE FROM route_steps WHERE route_id = ?', [routeId]);

  const resolvedSteps: RouteStep[] = [...steps]
    .sort((a, b) => a.stepOrder - b.stepOrder)
    .map((step) => ({
      id: step.id ?? createId(),
      routeId,
      stepOrder: step.stepOrder,
      holdId: step.holdId,
      freehandPath: step.freehandPath,
      role: step.role,
      limb: step.limb,
      matchRule: step.matchRule,
      ...(step.note !== undefined ? { note: step.note } : {}),
    }));

  for (const step of resolvedSteps) {
    await db.runAsync(
      'INSERT INTO route_steps (id, route_id, step_order, hold_id, freehand_path_json, role, limb, match_rule, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        step.id,
        step.routeId,
        step.stepOrder,
        step.holdId,
        step.freehandPath ? JSON.stringify(step.freehandPath) : null,
        step.role,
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
    footRule: route.footRule,
    ...(route.notes !== undefined ? { notes: route.notes } : {}),
    createdAt,
    steps: resolvedSteps,
  };
}

export async function saveRouteWithSteps(
  route: Omit<Route, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
  steps: Array<Omit<RouteStep, 'id' | 'routeId'> & { id?: string }>
): Promise<RouteWithSteps> {
  return withDbTransaction((db) => persistRouteWithSteps(db, route, steps));
}

export async function deleteRoute(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM routes WHERE id = ?', [id]);
}

export async function exportFullBackupJson(): Promise<string> {
  const db = await getDatabase();
  const wall = await getWall();
  const holds = await listHolds();
  const routeRows = await db.getAllAsync<RouteRow>(
    'SELECT id, type, name, grade_font, foot_rule, notes, created_at FROM routes ORDER BY created_at DESC'
  );
  const stepRows = await db.getAllAsync<RouteStepRow>(
    'SELECT id, route_id, step_order, hold_id, freehand_path_json, role, limb, match_rule, note FROM route_steps ORDER BY route_id ASC, step_order ASC'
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

  let imageBase64: string | undefined;
  let imageExtension: string | undefined;
  if (wall?.imageUri) {
    try {
      const photoFile = new File(wall.imageUri);
      if (photoFile.exists) {
        imageBase64 = await photoFile.base64();
        imageExtension = normalizeImageExtension(photoFile.extension);
      }
    } catch {
      // Omit image bytes if local file is missing or unreadable
    }
  }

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
          ...(imageBase64 !== undefined ? { imageBase64 } : {}),
          ...(imageExtension !== undefined ? { imageExtension } : {}),
        }
      : null,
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
    const targetFile = new File(wallDir, `wall-${Date.now()}${ext}`);
    targetFile.create({ intermediates: true, overwrite: true });
    await targetFile.write(payload.wall.imageBase64, {
      encoding: EncodingType.Base64,
    });
    newPhotoUri = targetFile.uri;
  }

  let previousPhotoUri: string | null = null;

  try {
    const restoredWall = await withDbTransaction(async (db) => {
      const existingWall = await db.getFirstAsync<WallRow>(
        'SELECT id, name, image_uri, image_width, image_height, updated_at FROM wall ORDER BY id ASC LIMIT 1'
      );
      previousPhotoUri = existingWall?.image_uri ?? null;

      await db.runAsync('DELETE FROM route_steps');
      await db.runAsync('DELETE FROM routes');
      await db.runAsync('DELETE FROM holds');
      await db.runAsync('DELETE FROM wall');

      let wallResult: Wall | null = null;
      if (payload.wall) {
        let wallId: number;
        if (payload.wall.id !== undefined) {
          await db.runAsync(
            'INSERT INTO wall (id, name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
            [
              payload.wall.id,
              payload.wall.name,
              newPhotoUri,
              payload.wall.imageWidth,
              payload.wall.imageHeight,
              payload.wall.updatedAt,
            ]
          );
          wallId = payload.wall.id;
        } else {
          const insertResult = await db.runAsync(
            'INSERT INTO wall (name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?)',
            [
              payload.wall.name,
              newPhotoUri,
              payload.wall.imageWidth,
              payload.wall.imageHeight,
              payload.wall.updatedAt,
            ]
          );
          wallId = insertResult.lastInsertRowId;
        }

        wallResult = {
          id: wallId,
          name: payload.wall.name,
          imageUri: newPhotoUri,
          imageWidth: payload.wall.imageWidth,
          imageHeight: payload.wall.imageHeight,
          updatedAt: payload.wall.updatedAt,
        };
      }

      const insertedHoldIds = new Set<string>();
      if (wallResult) {
        for (const hold of payload.holds) {
          await db.runAsync(
            'INSERT INTO holds (id, wall_id, shape_type, geometry_json, label) VALUES (?, ?, ?, ?, ?)',
            [
              hold.id,
              wallResult.id,
              hold.shapeType,
              JSON.stringify(hold.geometry),
              hold.label ?? null,
            ]
          );
          insertedHoldIds.add(hold.id);
        }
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

    if (previousPhotoUri && previousPhotoUri !== newPhotoUri) {
      tryDeleteManagedPhoto(previousPhotoUri, wallDir.uri);
    }

    return restoredWall;
  } catch (error) {
    if (newPhotoUri) {
      tryDeleteManagedPhoto(newPhotoUri, wallDir.uri);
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
