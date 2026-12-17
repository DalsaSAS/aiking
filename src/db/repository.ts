import { Directory, EncodingType, File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  DEFAULT_SECONDARY_WALL_NAME,
  DEFAULT_WALL_NAME,
  WALL_PRIMARY_ID,
  WALL_SECONDARY_ID,
  WALL_STORAGE_DIR,
} from '@/constants';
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
  secondary_grade_font: FontGrade | null;
  foot_rule: FootRule;
  setter_name: string | null;
  notes: string | null;
  created_at: string;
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
}> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<WallRow>(
    'SELECT id, name, image_uri, image_width, image_height, updated_at FROM wall ORDER BY id ASC'
  );
  const primaryRow = rows.find((r) => r.id === WALL_PRIMARY_ID) ?? rows[0] ?? null;
  const secondaryRow =
    rows.find((r) => r.id === WALL_SECONDARY_ID) ?? null;
  return {
    primary: primaryRow ? mapWallRow(primaryRow) : null,
    secondary: secondaryRow ? mapWallRow(secondaryRow) : null,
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

export async function deleteSecondaryWall(): Promise<void> {
  const wallDir = getWallDirectory();
  let previousImageUri: string | null = null;

  await withDbTransaction(async (db) => {
    const existing = await db.getFirstAsync<WallRow>(
      'SELECT id, name, image_uri, image_width, image_height, updated_at FROM wall WHERE id = ?',
      [WALL_SECONDARY_ID]
    );
    if (!existing) {
      return;
    }
    previousImageUri = existing.image_uri;
    await db.runAsync('DELETE FROM route_steps WHERE wall_id = ?', [
      WALL_SECONDARY_ID,
    ]);
    await db.runAsync('DELETE FROM wall WHERE id = ?', [WALL_SECONDARY_ID]);
  });

  if (previousImageUri) {
    tryDeleteManagedPhoto(previousImageUri, wallDir.uri);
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

export async function listSetters(type?: RouteType): Promise<string[]> {
  const db = await getDatabase();
  const whereSql = type ? 'WHERE type = ? AND setter_name IS NOT NULL AND TRIM(setter_name) != ""' : 'WHERE setter_name IS NOT NULL AND TRIM(setter_name) != ""';
  const params = type ? [type] : [];
  const rows = await db.getAllAsync<{ setter_name: string }>(
    `SELECT DISTINCT TRIM(setter_name) AS setter_name FROM routes ${whereSql} ORDER BY LOWER(TRIM(setter_name)) ASC`,
    params
  );
  return rows.map((row) => row.setter_name);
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
    clauses.push('LOWER(TRIM(setter_name)) = LOWER(TRIM(?))');
    params.push(setterFilter);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await db.getAllAsync<RouteRow>(
    `SELECT id, type, name, grade_font, secondary_grade_font, foot_rule, setter_name, notes, created_at, is_completed, is_favorite FROM routes ${whereSql} ORDER BY created_at DESC`,
    params
  );

  const routes = rows.map(mapRouteRow);
  return filterRoutesByGradeAndQuery(routes, gradeFilter, searchQuery, setterFilter);
}

export async function getRouteWithSteps(id: string): Promise<RouteWithSteps | null> {
  const db = await getDatabase();
  const routeRow = await db.getFirstAsync<RouteRow>(
    'SELECT id, type, name, grade_font, secondary_grade_font, foot_rule, setter_name, notes, created_at, is_completed, is_favorite FROM routes WHERE id = ?',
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
  const createdAt = route.createdAt ?? new Date().toISOString();

  const trimmedSetter = route.setterName?.trim();
  const hasIsCompleted = route.isCompleted !== undefined ? 1 : 0;
  const hasIsFavorite = route.isFavorite !== undefined ? 1 : 0;

  await db.runAsync(
    `INSERT INTO routes (id, type, name, grade_font, secondary_grade_font, foot_rule, setter_name, notes, created_at, is_completed, is_favorite)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       type = excluded.type,
       name = excluded.name,
       grade_font = excluded.grade_font,
       secondary_grade_font = excluded.secondary_grade_font,
       foot_rule = excluded.foot_rule,
       setter_name = excluded.setter_name,
       notes = excluded.notes,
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
      route.isCompleted ? 1 : 0,
      route.isFavorite ? 1 : 0,
      hasIsCompleted,
      hasIsFavorite,
    ]
  );

  const savedStatus = await db.getFirstAsync<{
    is_completed: number;
    is_favorite: number;
  }>('SELECT is_completed, is_favorite FROM routes WHERE id = ?', [routeId]);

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
  const { primary: wall, secondary: secondaryWall } = await getWalls();
  const holds = await listHolds();
  const routeRows = await db.getAllAsync<RouteRow>(
    'SELECT id, type, name, grade_font, secondary_grade_font, foot_rule, setter_name, notes, created_at, is_completed, is_favorite FROM routes ORDER BY created_at DESC'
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

  const [primaryImg, secondaryImg] = await Promise.all([
    readWallPhotoBase64(wall?.imageUri),
    readWallPhotoBase64(secondaryWall?.imageUri),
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

      const insertedHoldIds = new Set<string>();
      for (const hold of payload.holds) {
        const resolvedWallId =
          hold.wallId === WALL_SECONDARY_ID && secondaryWallId !== null
            ? secondaryWallId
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
      if (oldUri !== newPhotoUri && oldUri !== newSecondaryPhotoUri) {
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
