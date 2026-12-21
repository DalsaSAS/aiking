import { WALL_LEFT_ID, WALL_PRIMARY_ID, WALL_SECONDARY_ID } from '@/constants';
import type {
  CloudMember,
  CloudSetter,
  CloudSettings,
  Hold,
  RouteList,
  RouteWithSteps,
  SyncQueueItem,
  Wall,
} from '@/types/climbing';
import { parseWallBackup } from '@/utils/backup';
import wallSeedJson from '../../assets/seed/wall-seed.json';

export interface WebStoreState {
  walls: Wall[];
  holds: Hold[];
  routes: RouteWithSteps[];
  routeLists: RouteList[];
  cloudMembers: CloudMember[];
  cloudSetters: CloudSetter[];
  cloudSettings: CloudSettings;
  syncQueue: SyncQueueItem[];
  seededLeftWallV1?: boolean;
}

const IDB_NAME = 'bclimb_web_db';
const IDB_STORE = 'kv';
const IDB_KEY = 'state_v1';
const LS_FALLBACK_KEY = 'bclimb_web_state_v1';

let stateCache: WebStoreState | null = null;
let initPromise: Promise<WebStoreState> | null = null;

function createId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) {
    return randomUuid;
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function extensionToMime(ext?: string): string {
  const clean = (ext ?? '.jpg').trim().toLowerCase();
  if (clean.endsWith('png')) return 'image/png';
  if (clean.endsWith('webp')) return 'image/webp';
  return 'image/jpeg';
}

export function base64ToDataUri(base64?: string, ext?: string): string {
  if (!base64) return '';
  if (base64.startsWith('data:')) return base64;
  return `data:${extensionToMime(ext)};base64,${base64}`;
}

function buildSeedState(): WebStoreState {
  const walls: Wall[] = [];
  let holds: Hold[] = [];
  let routes: RouteWithSteps[] = [];

  try {
    const seed = parseWallBackup(JSON.stringify(wallSeedJson));
    if (seed.wall) {
      walls.push({
        id: seed.wall.id ?? WALL_PRIMARY_ID,
        name: seed.wall.name,
        imageUri: base64ToDataUri(seed.wall.imageBase64, seed.wall.imageExtension),
        imageWidth: seed.wall.imageWidth,
        imageHeight: seed.wall.imageHeight,
        updatedAt: seed.wall.updatedAt,
      });
    }
    if (seed.secondaryWall) {
      walls.push({
        id: seed.secondaryWall.id ?? WALL_SECONDARY_ID,
        name: seed.secondaryWall.name,
        imageUri: base64ToDataUri(
          seed.secondaryWall.imageBase64,
          seed.secondaryWall.imageExtension
        ),
        imageWidth: seed.secondaryWall.imageWidth,
        imageHeight: seed.secondaryWall.imageHeight,
        updatedAt: seed.secondaryWall.updatedAt,
      });
    }
    if (seed.leftWall) {
      walls.push({
        id: seed.leftWall.id ?? WALL_LEFT_ID,
        name: seed.leftWall.name,
        imageUri: base64ToDataUri(
          seed.leftWall.imageBase64,
          seed.leftWall.imageExtension
        ),
        imageWidth: seed.leftWall.imageWidth,
        imageHeight: seed.leftWall.imageHeight,
        updatedAt: seed.leftWall.updatedAt,
      });
    }
    holds = seed.holds;
    routes = seed.routes;
  } catch (error) {
    console.warn('Impossibile leggere il seed iniziale su Web:', error);
  }

  return {
    walls,
    holds,
    routes,
    routeLists: [],
    cloudMembers: [],
    cloudSetters: [],
    cloudSettings: {
      deviceId: createId(),
      sessionToken: '',
      userId: null,
      username: '',
      role: 'viewer',
      defaultSetterName: '',
      lastSyncedAt: null,
    },
    syncQueue: [],
    seededLeftWallV1: true,
  };
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readFromStorage(): Promise<WebStoreState | null> {
  const db = await openIdb();
  if (db) {
    try {
      const stored = await new Promise<WebStoreState | null>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
        req.onsuccess = () =>
          resolve((req.result as WebStoreState | undefined) ?? null);
        req.onerror = () => resolve(null);
      });
      if (stored && Array.isArray(stored.walls)) {
        return stored;
      }
    } catch {
      // Fall through to localStorage
    }
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as WebStoreState;
        if (parsed && Array.isArray(parsed.walls)) {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore storage read failure
  }

  return null;
}

export async function persistWebState(state: WebStoreState): Promise<void> {
  stateCache = state;
  const db = await openIdb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(state, IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return;
    } catch {
      // Fall back to localStorage below
    }
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore quota errors in private browsing mode
  }
}

export async function getWebState(): Promise<WebStoreState> {
  if (stateCache) {
    return stateCache;
  }
  if (!initPromise) {
    initPromise = (async () => {
      const existing = await readFromStorage();
      if (existing) {
        let migrated = false;
        if (!existing.cloudSettings?.deviceId) {
          existing.cloudSettings = {
            deviceId: createId(),
            sessionToken: '',
            userId: null,
            username: '',
            role: 'viewer',
            defaultSetterName: '',
            lastSyncedAt: null,
          };
          migrated = true;
        } else {
          const rawSettings = existing.cloudSettings as CloudSettings & {
            pin?: unknown;
          };
          if (typeof rawSettings.sessionToken !== 'string') {
            existing.cloudSettings = {
              deviceId: rawSettings.deviceId,
              sessionToken: '',
              userId: null,
              username: '',
              role: 'viewer',
              defaultSetterName: '',
              lastSyncedAt: rawSettings.lastSyncedAt ?? null,
            };
            migrated = true;
          } else {
            if ('pin' in rawSettings) {
              delete rawSettings.pin;
              migrated = true;
            }
            if (rawSettings.userId === undefined) {
              rawSettings.userId = null;
              migrated = true;
            }
            if (typeof rawSettings.username !== 'string') {
              rawSettings.username = '';
              migrated = true;
            }
            if (
              !rawSettings.sessionToken.trim() &&
              rawSettings.role !== 'viewer'
            ) {
              rawSettings.sessionToken = '';
              rawSettings.userId = null;
              rawSettings.username = '';
              rawSettings.role = 'viewer';
              rawSettings.defaultSetterName = '';
              migrated = true;
            }
          }
        }
        if (!Array.isArray(existing.syncQueue)) {
          existing.syncQueue = [];
          migrated = true;
        }
        if (!Array.isArray(existing.routeLists)) {
          existing.routeLists = [];
          migrated = true;
        }
        if (!Array.isArray(existing.cloudMembers)) {
          existing.cloudMembers = [];
          migrated = true;
        }
        if (!Array.isArray(existing.cloudSetters)) {
          existing.cloudSetters = [];
          migrated = true;
        }
        if (
          !existing.seededLeftWallV1 &&
          !existing.walls.some((w) => w.id === WALL_LEFT_ID)
        ) {
          try {
            const seed = parseWallBackup(JSON.stringify(wallSeedJson));
            if (seed.leftWall) {
              existing.walls.push({
                id: seed.leftWall.id ?? WALL_LEFT_ID,
                name: seed.leftWall.name,
                imageUri: base64ToDataUri(
                  seed.leftWall.imageBase64,
                  seed.leftWall.imageExtension
                ),
                imageWidth: seed.leftWall.imageWidth,
                imageHeight: seed.leftWall.imageHeight,
                updatedAt: seed.leftWall.updatedAt,
              });
            }
          } catch {
            // Ignore seed read failure
          }
          existing.seededLeftWallV1 = true;
          migrated = true;
        }
        if (migrated) {
          await persistWebState(existing);
        }
        stateCache = existing;
        return existing;
      }
      const seeded = buildSeedState();
      await persistWebState(seeded);
      return seeded;
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export async function initDatabase(): Promise<WebStoreState> {
  return getWebState();
}

export async function getDatabase(): Promise<WebStoreState> {
  return getWebState();
}
