import { Directory, EncodingType, File, Paths } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  DATABASE_NAME,
  WALL_LEFT_ID,
  WALL_SECONDARY_ID,
  WALL_STORAGE_DIR,
} from '@/constants';
import type { WallBackupWall } from '@/types/climbing';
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
  secondary_grade_font TEXT,
  foot_rule TEXT NOT NULL CHECK (foot_rule IN ('obligated', 'free', 'marked_only')),
  setter_name TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  owner_device_id TEXT,
  owner_user_id TEXT,
  is_completed INTEGER NOT NULL DEFAULT 0,
  is_favorite INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS route_steps (
  id TEXT PRIMARY KEY NOT NULL,
  route_id TEXT NOT NULL,
  wall_id INTEGER NOT NULL DEFAULT 1,
  step_order INTEGER NOT NULL,
  hold_id TEXT,
  freehand_path_json TEXT,
  role TEXT NOT NULL CHECK (role IN ('start', 'hand', 'finish', 'foot_only', 'kneebar')),
  top_grade TEXT,
  limb TEXT NOT NULL CHECK (limb IN ('any', 'hand_dx', 'hand_sx', 'foot_dx', 'foot_sx')),
  match_rule TEXT NOT NULL CHECK (match_rule IN ('free', 'match', 'no_match')),
  note TEXT,
  FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE CASCADE,
  FOREIGN KEY (hold_id) REFERENCES holds(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS cloud_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_queue (
  id TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  payload_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS route_lists (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  route_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cloud_members (
  device_id TEXT PRIMARY KEY NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('friend', 'admin')),
  last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cloud_setters (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_holds_wall_id ON holds(wall_id);
CREATE INDEX IF NOT EXISTS idx_routes_type ON routes(type);
CREATE INDEX IF NOT EXISTS idx_routes_grade_font ON routes(grade_font);
CREATE INDEX IF NOT EXISTS idx_route_steps_route_id_order ON route_steps(route_id, step_order);
CREATE INDEX IF NOT EXISTS idx_route_steps_hold_id ON route_steps(hold_id);
CREATE INDEX IF NOT EXISTS idx_sync_queue_created_at ON sync_queue(created_at);
CREATE INDEX IF NOT EXISTS idx_route_lists_updated_at ON route_lists(updated_at);
CREATE INDEX IF NOT EXISTS idx_cloud_members_last_seen_at ON cloud_members(last_seen_at);
CREATE INDEX IF NOT EXISTS idx_cloud_setters_name ON cloud_setters(name);
`;

async function writeSeedPhoto(
  wallData: WallBackupWall,
  baseName: string
): Promise<string> {
  if (!wallData.imageBase64) {
    return '';
  }
  const wallDir = new Directory(Paths.document, WALL_STORAGE_DIR);
  wallDir.create({ intermediates: true, idempotent: true });
  const ext = wallData.imageExtension?.trim()
    ? wallData.imageExtension.trim().startsWith('.')
      ? wallData.imageExtension.trim().toLowerCase()
      : `.${wallData.imageExtension.trim().toLowerCase()}`
    : '.jpg';
  const targetFile = new File(wallDir, `${baseName}${ext}`);
  targetFile.create({ intermediates: true, overwrite: true });
  await targetFile.write(wallData.imageBase64, {
    encoding: EncodingType.Base64,
  });
  return targetFile.uri;
}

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

  const seedImageUri = await writeSeedPhoto(seed.wall, 'wall-seed');
  const secondarySeedUri = seed.secondaryWall
    ? await writeSeedPhoto(seed.secondaryWall, 'wall-secondary-seed')
    : '';
  const leftSeedUri = seed.leftWall
    ? await writeSeedPhoto(seed.leftWall, 'wall-left-seed')
    : '';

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

    if (seed.secondaryWall) {
      const secWallId = seed.secondaryWall.id ?? WALL_SECONDARY_ID;
      await db.runAsync(
        'INSERT OR IGNORE INTO wall (id, name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        [
          secWallId,
          seed.secondaryWall.name,
          secondarySeedUri,
          seed.secondaryWall.imageWidth,
          seed.secondaryWall.imageHeight,
          seed.secondaryWall.updatedAt,
        ]
      );
    }

    if (seed.leftWall) {
      const leftWallId = seed.leftWall.id ?? WALL_LEFT_ID;
      await db.runAsync(
        'INSERT OR IGNORE INTO wall (id, name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        [
          leftWallId,
          seed.leftWall.name,
          leftSeedUri,
          seed.leftWall.imageWidth,
          seed.leftWall.imageHeight,
          seed.leftWall.updatedAt,
        ]
      );
      await db.runAsync(
        'INSERT OR REPLACE INTO cloud_settings (key, value) VALUES (?, ?)',
        ['seeded_left_wall_v1', '1']
      );
    }

    const insertedHoldIds = new Set<string>();
    for (const hold of seed.holds) {
      await db.runAsync(
        'INSERT INTO holds (id, wall_id, shape_type, geometry_json, label) VALUES (?, ?, ?, ?, ?)',
        [
          hold.id,
          hold.wallId ?? wallId,
          hold.shapeType,
          JSON.stringify(hold.geometry),
          hold.label ?? null,
        ]
      );
      insertedHoldIds.add(hold.id);
    }

    for (const route of seed.routes) {
      await db.runAsync(
        'INSERT INTO routes (id, type, name, grade_font, secondary_grade_font, foot_rule, setter_name, notes, created_at, is_completed, is_favorite) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          route.id,
          route.type,
          route.name,
          route.gradeFont,
          route.secondaryGradeFont ?? null,
          route.footRule,
          route.setterName ?? null,
          route.notes ?? null,
          route.createdAt,
          route.isCompleted ? 1 : 0,
          route.isFavorite ? 1 : 0,
        ]
      );

      for (const step of route.steps) {
        const resolvedHoldId =
          step.holdId && insertedHoldIds.has(step.holdId) ? step.holdId : null;
        await db.runAsync(
          'INSERT INTO route_steps (id, route_id, wall_id, step_order, hold_id, freehand_path_json, role, top_grade, limb, match_rule, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            step.id,
            route.id,
            step.wallId ?? 1,
            step.stepOrder,
            resolvedHoldId,
            step.freehandPath ? JSON.stringify(step.freehandPath) : null,
            step.role,
            step.topGrade ?? null,
            step.limb,
            step.matchRule,
            step.note ?? null,
          ]
        );
      }
    }
  });
}

async function seedSecondaryWallIfMissing(db: SQLiteDatabase): Promise<void> {
  const existingPrimary = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM wall ORDER BY id ASC LIMIT 1'
  );
  if (!existingPrimary) {
    return;
  }
  const existingSecondary = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM wall WHERE id = ?',
    [WALL_SECONDARY_ID]
  );
  if (existingSecondary) {
    return;
  }
  const seed = parseWallBackup(JSON.stringify(wallSeedJson));
  if (!seed.secondaryWall) {
    return;
  }
  const uri = await writeSeedPhoto(seed.secondaryWall, 'wall-secondary-seed');
  await db.runAsync(
    'INSERT OR IGNORE INTO wall (id, name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    [
      WALL_SECONDARY_ID,
      seed.secondaryWall.name,
      uri,
      seed.secondaryWall.imageWidth,
      seed.secondaryWall.imageHeight,
      seed.secondaryWall.updatedAt,
    ]
  );
}

async function seedLeftWallIfMissing(db: SQLiteDatabase): Promise<void> {
  const existingPrimary = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM wall ORDER BY id ASC LIMIT 1'
  );
  if (!existingPrimary) {
    return;
  }
  const alreadySeeded = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM cloud_settings WHERE key = ?',
    ['seeded_left_wall_v1']
  );
  if (alreadySeeded?.value === '1') {
    return;
  }
  const existingLeft = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM wall WHERE id = ?',
    [WALL_LEFT_ID]
  );
  if (existingLeft) {
    await db.runAsync(
      'INSERT OR REPLACE INTO cloud_settings (key, value) VALUES (?, ?)',
      ['seeded_left_wall_v1', '1']
    );
    return;
  }
  const seed = parseWallBackup(JSON.stringify(wallSeedJson));
  if (!seed.leftWall) {
    return;
  }
  const uri = await writeSeedPhoto(seed.leftWall, 'wall-left-seed');
  await db.runAsync(
    'INSERT OR IGNORE INTO wall (id, name, image_uri, image_width, image_height, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    [
      WALL_LEFT_ID,
      seed.leftWall.name,
      uri,
      seed.leftWall.imageWidth,
      seed.leftWall.imageHeight,
      seed.leftWall.updatedAt,
    ]
  );
  await db.runAsync(
    'INSERT OR REPLACE INTO cloud_settings (key, value) VALUES (?, ?)',
    ['seeded_left_wall_v1', '1']
  );
}

async function runMigrations(db: SQLiteDatabase): Promise<void> {
  const routeCols = await db.getAllAsync<{ name: string }>(
    'PRAGMA table_info(routes)'
  );
  if (!routeCols.some((col) => col.name === 'setter_name')) {
    await db.execAsync('ALTER TABLE routes ADD COLUMN setter_name TEXT;');
  }
  if (!routeCols.some((col) => col.name === 'secondary_grade_font')) {
    await db.execAsync('ALTER TABLE routes ADD COLUMN secondary_grade_font TEXT;');
  }
  if (!routeCols.some((col) => col.name === 'is_completed')) {
    await db.execAsync(
      'ALTER TABLE routes ADD COLUMN is_completed INTEGER NOT NULL DEFAULT 0;'
    );
  }
  if (!routeCols.some((col) => col.name === 'is_favorite')) {
    await db.execAsync(
      'ALTER TABLE routes ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0;'
    );
  }
  if (!routeCols.some((col) => col.name === 'owner_device_id')) {
    await db.execAsync('ALTER TABLE routes ADD COLUMN owner_device_id TEXT;');
  }
  if (!routeCols.some((col) => col.name === 'owner_user_id')) {
    await db.execAsync('ALTER TABLE routes ADD COLUMN owner_user_id TEXT;');
  }
  if (!routeCols.some((col) => col.name === 'updated_at')) {
    await db.execAsync('ALTER TABLE routes ADD COLUMN updated_at TEXT;');
  }
  await db.execAsync(
    'CREATE INDEX IF NOT EXISTS idx_routes_setter_name ON routes(setter_name);'
  );

  const stepCols = await db.getAllAsync<{ name: string }>(
    'PRAGMA table_info(route_steps)'
  );
  const hasWallId = stepCols.some((col) => col.name === 'wall_id');
  if (!hasWallId) {
    await db.execAsync(
      'ALTER TABLE route_steps ADD COLUMN wall_id INTEGER NOT NULL DEFAULT 1;'
    );
    await seedSecondaryWallIfMissing(db);
  }
  await seedLeftWallIfMissing(db);

  const hasTopGrade = stepCols.some((col) => col.name === 'top_grade');
  if (!hasTopGrade) {
    await db.execAsync(`
      PRAGMA foreign_keys = OFF;
      BEGIN TRANSACTION;
      CREATE TABLE route_steps_v3 (
        id TEXT PRIMARY KEY NOT NULL,
        route_id TEXT NOT NULL,
        wall_id INTEGER NOT NULL DEFAULT 1,
        step_order INTEGER NOT NULL,
        hold_id TEXT,
        freehand_path_json TEXT,
        role TEXT NOT NULL CHECK (role IN ('start', 'hand', 'finish', 'foot_only', 'kneebar')),
        top_grade TEXT,
        limb TEXT NOT NULL CHECK (limb IN ('any', 'hand_dx', 'hand_sx', 'foot_dx', 'foot_sx')),
        match_rule TEXT NOT NULL CHECK (match_rule IN ('free', 'match', 'no_match')),
        note TEXT,
        FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE CASCADE,
        FOREIGN KEY (hold_id) REFERENCES holds(id) ON DELETE SET NULL
      );
      INSERT INTO route_steps_v3 (id, route_id, wall_id, step_order, hold_id, freehand_path_json, role, top_grade, limb, match_rule, note)
      SELECT id, route_id, wall_id, step_order, hold_id, freehand_path_json, role, NULL, limb, match_rule, note FROM route_steps;
      DROP TABLE route_steps;
      ALTER TABLE route_steps_v3 RENAME TO route_steps;
      CREATE INDEX IF NOT EXISTS idx_route_steps_route_id_order ON route_steps(route_id, step_order);
      CREATE INDEX IF NOT EXISTS idx_route_steps_hold_id ON route_steps(hold_id);
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }
}

async function openAndInitialize(): Promise<SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  await db.execAsync(SCHEMA_SQL);
  await runMigrations(db);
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
