import type {
  CloudRole,
  CloudSetter,
  FontGrade,
  FootRule,
  Hold,
  HoldGeometry,
  RouteList,
  RouteStep,
  RouteType,
  RouteWithSteps,
} from '@/types/climbing';
import { isCloudConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

export interface CloudWallRow {
  id: number;
  name: string;
  image_width: number;
  image_height: number;
  image_extension: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface CloudWallImageRow {
  wall_id: number;
  image_base64: string;
  image_extension: string;
  updated_at: string;
}

export interface CloudHoldRow {
  id: string;
  wall_id: number;
  shape_type: 'circle' | 'polygon';
  geometry_json: HoldGeometry;
  label: string | null;
  updated_at: string;
  deleted_at: string | null;
}

export interface CloudRouteRow {
  id: string;
  type: RouteType;
  name: string;
  grade_font: FontGrade;
  secondary_grade_font: FontGrade | null;
  foot_rule: FootRule;
  setter_name: string | null;
  notes: string | null;
  steps_json: RouteStep[];
  owner_device_id: string | null;
  owner_user_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface CloudListRow {
  id: string;
  name: string;
  route_ids_json: string[];
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface CloudUserInfo {
  id: string;
  username: string;
  role: Exclude<CloudRole, 'viewer'>;
  createdAt: string;
  lastSeenAt: string;
}

export interface CloudUserRow {
  id: string;
  username: string;
  role: Exclude<CloudRole, 'viewer'>;
  created_at: string;
  last_seen_at: string;
}

export interface CloudUserRouteStateRow {
  route_id: string;
  is_completed: boolean;
  is_favorite: boolean;
  updated_at: string;
}

export interface CloudSetterRow {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

const DEFAULT_TIMEOUT_MS = 15000;
const UPLOAD_TIMEOUT_MS = 45000;

function getBaseUrl(): string {
  return SUPABASE_URL.trim().replace(/\/+$/, '');
}

function getHeaders(): Record<string, string> {
  const key = SUPABASE_ANON_KEY.trim();
  const headers: Record<string, string> = {
    apikey: key,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  // Legacy JWT anon keys (eyJ...) also use Authorization Bearer; new sb_publishable_ keys use apikey only.
  if (key.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

async function fetchJson<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<T> {
  if (!isCloudConfigured()) {
    throw new Error('Cloud Supabase non configurato.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${getBaseUrl()}${path}`, {
      ...init,
      headers: {
        ...getHeaders(),
        ...(init.headers as Record<string, string> | undefined),
      },
      signal: controller.signal,
    });

    const text = await response.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!response.ok) {
      const errObj =
        parsed && typeof parsed === 'object'
          ? (parsed as {
              code?: string;
              message?: string;
              hint?: string;
              details?: string;
            })
          : null;
      const detail =
        errObj?.message ??
        (typeof parsed === 'string' && parsed.trim().length > 0
          ? parsed
          : `HTTP ${response.status}`);
      const error = new Error(detail) as Error & { code?: string };
      if (typeof errObj?.code === 'string') {
        error.code = errObj.code;
      }
      throw error;
    }

    return parsed as T;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Connessione al cloud scaduta (timeout).');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function registerCloudUser(
  username: string,
  password: string,
  deviceId: string
): Promise<{ token: string; user: CloudUserInfo }> {
  return fetchJson<{ token: string; user: CloudUserInfo }>(
    '/rest/v1/rpc/register_user',
    {
      method: 'POST',
      body: JSON.stringify({
        p_username: username,
        p_password: password,
        p_device_id: deviceId,
      }),
    }
  );
}

export async function loginCloudUser(
  username: string,
  password: string,
  deviceId: string
): Promise<{ token: string; user: CloudUserInfo }> {
  return fetchJson<{ token: string; user: CloudUserInfo }>(
    '/rest/v1/rpc/login_user',
    {
      method: 'POST',
      body: JSON.stringify({
        p_username: username,
        p_password: password,
        p_device_id: deviceId,
      }),
    }
  );
}

export async function logoutCloudUser(token: string): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>('/rest/v1/rpc/logout_user', {
    method: 'POST',
    body: JSON.stringify({ p_token: token }),
  });
}

export async function verifyCloudSession(
  token: string
): Promise<{ valid: boolean; user: CloudUserInfo | null }> {
  return fetchJson<{ valid: boolean; user: CloudUserInfo | null }>(
    '/rest/v1/rpc/verify_session',
    {
      method: 'POST',
      body: JSON.stringify({ p_token: token }),
    }
  );
}

export async function fetchCloudUsers(): Promise<CloudUserRow[]> {
  const rows = await fetchJson<CloudUserRow[] | null>(
    '/rest/v1/rpc/list_cloud_users',
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
  return Array.isArray(rows) ? rows : [];
}

export async function fetchCloudUserRouteStates(
  token: string,
  since?: string | null
): Promise<CloudUserRouteStateRow[]> {
  const rows = await fetchJson<CloudUserRouteStateRow[] | null>(
    '/rest/v1/rpc/fetch_user_route_states',
    {
      method: 'POST',
      body: JSON.stringify({
        p_token: token,
        p_since: since ?? null,
      }),
    }
  );
  return Array.isArray(rows) ? rows : [];
}

export async function pushCloudUserRouteState(
  token: string,
  routeId: string,
  isCompleted: boolean,
  isFavorite: boolean
): Promise<{
  routeId: string;
  isCompleted: boolean;
  isFavorite: boolean;
  updatedAt: string;
}> {
  return fetchJson<{
    routeId: string;
    isCompleted: boolean;
    isFavorite: boolean;
    updatedAt: string;
  }>('/rest/v1/rpc/upsert_user_route_state', {
    method: 'POST',
    body: JSON.stringify({
      p_token: token,
      p_route_id: routeId,
      p_is_completed: isCompleted,
      p_is_favorite: isFavorite,
    }),
  });
}

export async function mergeCloudUserRouteStates(
  token: string,
  states: ReadonlyArray<{
    routeId: string;
    isCompleted: boolean;
    isFavorite: boolean;
  }>
): Promise<{ merged: number }> {
  return fetchJson<{ merged: number }>(
    '/rest/v1/rpc/merge_user_route_states',
    {
      method: 'POST',
      body: JSON.stringify({
        p_token: token,
        p_states: states,
      }),
    }
  );
}

export async function adminResetCloudUserPassword(
  token: string,
  targetUserId: string,
  newPassword: string
): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>(
    '/rest/v1/rpc/admin_reset_user_password',
    {
      method: 'POST',
      body: JSON.stringify({
        p_token: token,
        p_target_user_id: targetUserId,
        p_new_password: newPassword,
      }),
    }
  );
}

export async function adminSetCloudUserRole(
  token: string,
  targetUserId: string,
  role: Exclude<CloudRole, 'viewer'>
): Promise<{ id: string; role: Exclude<CloudRole, 'viewer'> }> {
  return fetchJson<{ id: string; role: Exclude<CloudRole, 'viewer'> }>(
    '/rest/v1/rpc/admin_set_user_role',
    {
      method: 'POST',
      body: JSON.stringify({
        p_token: token,
        p_target_user_id: targetUserId,
        p_role: role,
      }),
    }
  );
}

export async function adminDeleteCloudUser(
  token: string,
  targetUserId: string
): Promise<{ id: string; deleted: boolean }> {
  return fetchJson<{ id: string; deleted: boolean }>(
    '/rest/v1/rpc/admin_delete_user',
    {
      method: 'POST',
      body: JSON.stringify({
        p_token: token,
        p_target_user_id: targetUserId,
      }),
    }
  );
}

export async function adminRenameCloudUser(
  token: string,
  targetUserId: string,
  newUsername: string
): Promise<{
  id: string;
  username: string;
  oldUsername?: string;
  updatedRoutes: number;
}> {
  return fetchJson<{
    id: string;
    username: string;
    oldUsername?: string;
    updatedRoutes: number;
  }>('/rest/v1/rpc/admin_rename_user', {
    method: 'POST',
    body: JSON.stringify({
      p_token: token,
      p_target_user_id: targetUserId,
      p_new_username: newUsername,
    }),
  });
}

export async function fetchCloudWalls(
  since?: string | null
): Promise<CloudWallRow[]> {
  const filter = since
    ? `&updated_at=gt.${encodeURIComponent(since)}`
    : '';
  return fetchJson<CloudWallRow[]>(
    `/rest/v1/cloud_walls?select=id,name,image_width,image_height,image_extension,updated_at,deleted_at&order=id.asc${filter}`
  );
}

export async function fetchCloudWallImage(
  wallId: number
): Promise<CloudWallImageRow | null> {
  const rows = await fetchJson<CloudWallImageRow[]>(
    `/rest/v1/cloud_wall_images?select=wall_id,image_base64,image_extension,updated_at&wall_id=eq.${wallId}&limit=1`,
    {},
    UPLOAD_TIMEOUT_MS
  );
  return rows[0] ?? null;
}

export async function fetchCloudHolds(
  since?: string | null
): Promise<CloudHoldRow[]> {
  const filter = since
    ? `&updated_at=gt.${encodeURIComponent(since)}`
    : '';
  return fetchJson<CloudHoldRow[]>(
    `/rest/v1/cloud_holds?select=id,wall_id,shape_type,geometry_json,label,updated_at,deleted_at&order=id.asc${filter}`
  );
}

export async function fetchCloudRoutes(
  since?: string | null
): Promise<CloudRouteRow[]> {
  const filter = since
    ? `&updated_at=gt.${encodeURIComponent(since)}`
    : '';
  return fetchJson<CloudRouteRow[]>(
    `/rest/v1/cloud_routes?select=id,type,name,grade_font,secondary_grade_font,foot_rule,setter_name,notes,steps_json,owner_device_id,owner_user_id,created_at,updated_at,deleted_at&order=created_at.desc${filter}`
  );
}

export async function pushCloudRouteUpsert(
  token: string,
  deviceId: string,
  route: RouteWithSteps
): Promise<{
  id: string;
  ownerDeviceId: string | null;
  ownerUserId: string | null;
  updatedAt: string;
}> {
  return fetchJson<{
    id: string;
    ownerDeviceId: string | null;
    ownerUserId: string | null;
    updatedAt: string;
  }>('/rest/v1/rpc/upsert_cloud_route', {
    method: 'POST',
    body: JSON.stringify({
      p_token: token,
      p_device_id: deviceId,
      p_route: route,
    }),
  });
}

export async function pushCloudRouteDelete(
  token: string,
  deviceId: string,
  routeId: string
): Promise<{ id: string; deletedAt: string }> {
  return fetchJson<{ id: string; deletedAt: string }>(
    '/rest/v1/rpc/delete_cloud_route',
    {
      method: 'POST',
      body: JSON.stringify({
        p_token: token,
        p_device_id: deviceId,
        p_route_id: routeId,
      }),
    }
  );
}

export async function pushCloudProjectGrade(
  token: string,
  routeId: string,
  gradeFont: FontGrade,
  secondaryGradeFont?: FontGrade
): Promise<{
  id: string;
  gradeFont: FontGrade;
  secondaryGradeFont: FontGrade | null;
  updatedAt: string;
}> {
  return fetchJson<{
    id: string;
    gradeFont: FontGrade;
    secondaryGradeFont: FontGrade | null;
    updatedAt: string;
  }>('/rest/v1/rpc/grade_cloud_project', {
    method: 'POST',
    body: JSON.stringify({
      p_token: token,
      p_route_id: routeId,
      p_grade_font: gradeFont,
      p_secondary_grade_font: secondaryGradeFont ?? null,
    }),
  });
}

export async function pushCloudWallUpsert(
  token: string,
  payload: {
    id: number;
    name: string;
    imageWidth: number;
    imageHeight: number;
    imageBase64?: string;
    imageExtension?: string;
  }
): Promise<{ id: number; updatedAt: string }> {
  return fetchJson<{ id: number; updatedAt: string }>(
    '/rest/v1/rpc/upsert_cloud_wall',
    {
      method: 'POST',
      body: JSON.stringify({
        p_token: token,
        p_id: payload.id,
        p_name: payload.name,
        p_image_width: payload.imageWidth,
        p_image_height: payload.imageHeight,
        p_image_base64: payload.imageBase64 ?? null,
        p_image_extension: payload.imageExtension ?? '.jpg',
      }),
    },
    UPLOAD_TIMEOUT_MS
  );
}

export async function pushCloudSecondaryWallDelete(
  token: string
): Promise<{ id: number; deletedAt: string }> {
  return fetchJson<{ id: number; deletedAt: string }>(
    '/rest/v1/rpc/delete_cloud_secondary_wall',
    {
      method: 'POST',
      body: JSON.stringify({ p_token: token }),
    }
  );
}

export async function pushCloudHoldsReplace(
  token: string,
  holds: readonly Hold[]
): Promise<{ count: number; updatedAt: string }> {
  return fetchJson<{ count: number; updatedAt: string }>(
    '/rest/v1/rpc/replace_cloud_holds',
    {
      method: 'POST',
      body: JSON.stringify({
        p_token: token,
        p_holds: holds,
      }),
    },
    UPLOAD_TIMEOUT_MS
  );
}

export async function fetchCloudLists(
  since?: string | null
): Promise<CloudListRow[]> {
  const filter = since
    ? `&updated_at=gt.${encodeURIComponent(since)}`
    : '';
  return fetchJson<CloudListRow[]>(
    `/rest/v1/cloud_lists?select=id,name,route_ids_json,created_at,updated_at,deleted_at&order=updated_at.desc${filter}`
  );
}

export async function pushCloudListUpsert(
  token: string,
  list: RouteList
): Promise<{ id: string; updatedAt: string }> {
  return fetchJson<{ id: string; updatedAt: string }>(
    '/rest/v1/rpc/upsert_cloud_list',
    {
      method: 'POST',
      body: JSON.stringify({
        p_token: token,
        p_list: list,
      }),
    }
  );
}

export async function pushCloudListDelete(
  token: string,
  listId: string
): Promise<{ id: string; deletedAt: string }> {
  return fetchJson<{ id: string; deletedAt: string }>(
    '/rest/v1/rpc/delete_cloud_list',
    {
      method: 'POST',
      body: JSON.stringify({
        p_token: token,
        p_list_id: listId,
      }),
    }
  );
}

export async function fetchCloudSetters(
  since?: string | null
): Promise<CloudSetterRow[]> {
  const filter = since
    ? `&updated_at=gt.${encodeURIComponent(since)}`
    : '';
  return fetchJson<CloudSetterRow[]>(
    `/rest/v1/cloud_setters?select=id,name,created_at,updated_at,deleted_at&order=name.asc${filter}`
  );
}

export async function pushCloudSetterUpsert(
  token: string,
  setter: CloudSetter
): Promise<{ id: string; updatedAt: string }> {
  return fetchJson<{ id: string; updatedAt: string }>(
    '/rest/v1/rpc/upsert_cloud_setter',
    {
      method: 'POST',
      body: JSON.stringify({
        p_token: token,
        p_setter: setter,
      }),
    }
  );
}

export async function pushCloudSetterDelete(
  token: string,
  setterId: string
): Promise<{ id: string; deletedAt: string }> {
  return fetchJson<{ id: string; deletedAt: string }>(
    '/rest/v1/rpc/delete_cloud_setter',
    {
      method: 'POST',
      body: JSON.stringify({
        p_token: token,
        p_setter_id: setterId,
      }),
    }
  );
}
