import { Directory, EncodingType, File, Paths } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { DATABASE_NAME, WALL_STORAGE_DIR } from '@/constants';
import { parseWallBackup } from '@/utils/backup';
import wallSeedJson from '../../assets/seed/wall-seed.json';

let dbPromise: Promise<SQLiteDatabase> | null = null;
let txQueue: Promise<void> = Promise.resolve();

const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS wall (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  image_uri TEXT NOT NULL,
  image_width INTEGER NOT NULL,
  image_height INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS holds (
  id TEXT PRIMARY KEY NOT NULL,
  wall_id INTEGER NOT NULL,
  shape_type TEXT NOT NULL CHECK (shape_type IN ('circle', 'polygon')),
  geometry_json TEXT NOT NULL,
  label TEXT,
  FOREIGN KEY (wall_id) REFERENCES wall(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS routes (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('boulder', 'giro')),
  name TEXT NOT NULL,
  grade_font TEXT NOT NULL,
  foot_rule TEXT NOT NULL CHECK (foot_rule IN ('obligated', 'free', 'marked_only')),
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS route_steps (
  id TEXT PRIMARY KEY NOT NULL,
  route_id TEXT NOT NULL,
  step_order INTEGER NOT NULL,
  hold_id TEXT,
  freehand_path_json TEXT,
  role TEXT NOT NULL CHECK (role IN ('start', 'hand', 'finish', 'foot_only')),
  limb TEXT NOT NULL CHECK (limb IN ('any', 'hand_dx', 'hand_sx', 'foot_dx', 'foot_sx')),
  match_rule TEXT NOT NULL CHECK (match_rule IN ('free', 'match', 'no_match')),
  note TEXT,
  FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE CASCADE,
  FOREIGN KEY (hold_id) REFERENCES holds(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_holds_wall_id ON holds(wall_id);
CREATE INDEX IF NOT EXISTS idx_routes_type ON routes(type);
CREATE INDEX IF NOT EXISTS idx_routes_grade_font ON routes(grade_font);
CREATE INDEX IF NOT EXISTS idx_route_steps_route_id_order ON route_steps(route_id, step_order);
CREATE INDEX IF NOT EXISTS idx_route_steps_hold_id ON route_steps(hold_id);
`;

async function seedIfEmpty(db: SQLiteDatabase): Promise<void> {
  const countRow = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) AS count FROM wall'
  );
  if ((countRow?.count ?? 0) > 0) {
    return;
  }

  const seed = parseWallBackup(JSON.stringify(wallSeedJson));
  if (seed.wall === null) {
    return;
  }

  let seedImageUri = '';
  if (seed.wall.imageBase64) {
    const wallDir = new Directory(Paths.document, WALL_STORAGE_DIR);
    wallDir.create({ intermediates: true, idempotent: true });
    const ext = seed.wall.imageExtension?.trim()
      ? seed.wall.imageExtension.trim().startsWith('.')
        ? seed.wall.imageExtension.trim().toLowerCase()
        : `.${seed.wall.imageExtension.trim().toLowerCase()}`
      : '.jpg';
    const targetFile = new File(wallDir, `wall-seed${ext}`);
    targetFile.create({ intermediates: true, overwrite: true });
    await targetFile.write(seed.wall.imageBase64, {
      encoding: EncodingType.Base64,
    });
    seedImageUri = targetFile.uri;
  }

  await db.withTransactionAsync(async () => {
    const seedWall = seed.wall!;
    let wallId: number;

    if (seedWall.id !== undefined) {
      await db.runAsync(
        'INSERT INTO wall (id, name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        [
          seedWall.id,
          seedWall.name,
          seedImageUri,
          seedWall.imageWidth,
          seedWall.imageHeight,
          seedWall.updatedAt,
        ]
      );
      wallId = seedWall.id;
    } else {
      const wallResult = await db.runAsync(
        'INSERT INTO wall (name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?)',
        [
          seedWall.name,
          seedImageUri,
          seedWall.imageWidth,
          seedWall.imageHeight,
          seedWall.updatedAt,
        ]
      );
      wallId = wallResult.lastInsertRowId;
    }

    const insertedHoldIds = new Set<string>();
    for (const hold of seed.holds) {
      await db.runAsync(
        'INSERT INTO holds (id, wall_id, shape_type, geometry_json, label) VALUES (?, ?, ?, ?, ?)',
        [
          hold.id,
          wallId,
          hold.shapeType,
          JSON.stringify(hold.geometry),
          hold.label ?? null,
        ]
      );
      insertedHoldIds.add(hold.id);
    }

    for (const route of seed.routes) {
      await db.runAsync(
        'INSERT INTO routes (id, type, name, grade_font, foot_rule, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          route.id,
          route.type,
          route.name,
          route.gradeFont,
          route.footRule,
          route.notes ?? null,
          route.createdAt,
        ]
      );

      for (const step of route.steps) {
        const resolvedHoldId =
          step.holdId && insertedHoldIds.has(step.holdId) ? step.holdId : null;
        await db.runAsync(
          'INSERT INTO route_steps (id, route_id, step_order, hold_id, freehand_path_json, role, limb, match_rule, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            step.id,
            route.id,
            step.stepOrder,
            resolvedHoldId,
            step.freehandPath ? JSON.stringify(step.freehandPath) : null,
            step.role,
            step.limb,
            step.matchRule,
            step.note ?? null,
          ]
        );
      }
    }
  });
}

async function openAndInitialize(): Promise<SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  await db.execAsync(SCHEMA_SQL);
  await seedIfEmpty(db);
  return db;
}

export function initDatabase(): Promise<SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = openAndInitialize().catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

export function getDatabase(): Promise<SQLiteDatabase> {
  return initDatabase();
}

export async function withDbTransaction<T>(
  task: (db: SQLiteDatabase) => Promise<T>
): Promise<T> {
  const db = await getDatabase();
  let result!: T;

  const next = txQueue.then(async () => {
    await db.withTransactionAsync(async () => {
      result = await task(db);
    });
  });

  txQueue = next.catch(() => {});
  await next;
  return result;
}
