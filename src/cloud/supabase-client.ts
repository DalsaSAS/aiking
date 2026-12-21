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

export interface CloudMemberRow {
  device_id: string;
  display_name: string;
  role: Exclude<CloudRole, 'viewer'>;
  last_seen_at: string;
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
          ? (parsed as { message?: string; hint?: string; details?: string })
          : null;
      const detail =
        errObj?.message ??
        (typeof parsed === 'string' && parsed.trim().length > 0
          ? parsed
          : `HTTP ${response.status}`);
      throw new Error(detail);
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

export async function verifyCloudPin(
  pin: string
): Promise<CloudRole | 'invalid'> {
  const result = await fetchJson<string>('/rest/v1/rpc/verify_pin', {
    method: 'POST',
    body: JSON.stringify({ p_pin: pin }),
  });

  if (result === 'admin' || result === 'friend') {
    return result;
  }
  return 'invalid';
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
    `/rest/v1/cloud_routes?select=id,type,name,grade_font,secondary_grade_font,foot_rule,setter_name,notes,steps_json,owner_device_id,created_at,updated_at,deleted_at&order=created_at.desc${filter}`
  );
}

export async function pushCloudRouteUpsert(
  pin: string,
  deviceId: string,
  route: RouteWithSteps
): Promise<{ id: string; ownerDeviceId: string | null; updatedAt: string }> {
  return fetchJson<{
    id: string;
    ownerDeviceId: string | null;
    updatedAt: string;
  }>('/rest/v1/rpc/upsert_cloud_route', {
    method: 'POST',
    body: JSON.stringify({
      p_pin: pin,
      p_device_id: deviceId,
      p_route: route,
    }),
  });
}

export async function pushCloudRouteDelete(
  pin: string,
  deviceId: string,
  routeId: string
): Promise<{ id: string; deletedAt: string }> {
  return fetchJson<{ id: string; deletedAt: string }>(
    '/rest/v1/rpc/delete_cloud_route',
    {
      method: 'POST',
      body: JSON.stringify({
        p_pin: pin,
        p_device_id: deviceId,
        p_route_id: routeId,
      }),
    }
  );
}

export async function pushCloudProjectGrade(
  pin: string,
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
      p_pin: pin,
      p_route_id: routeId,
      p_grade_font: gradeFont,
      p_secondary_grade_font: secondaryGradeFont ?? null,
    }),
  });
}

export async function pushCloudWallUpsert(
  pin: string,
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
        p_pin: pin,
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
  pin: string
): Promise<{ id: number; deletedAt: string }> {
  return fetchJson<{ id: number; deletedAt: string }>(
    '/rest/v1/rpc/delete_cloud_secondary_wall',
    {
      method: 'POST',
      body: JSON.stringify({ p_pin: pin }),
    }
  );
}

export async function pushCloudHoldsReplace(
  pin: string,
  holds: readonly Hold[]
): Promise<{ count: number; updatedAt: string }> {
  return fetchJson<{ count: number; updatedAt: string }>(
    '/rest/v1/rpc/replace_cloud_holds',
    {
      method: 'POST',
      body: JSON.stringify({
        p_pin: pin,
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
  pin: string,
  list: RouteList
): Promise<{ id: string; updatedAt: string }> {
  return fetchJson<{ id: string; updatedAt: string }>(
    '/rest/v1/rpc/upsert_cloud_list',
    {
      method: 'POST',
      body: JSON.stringify({
        p_pin: pin,
        p_list: list,
      }),
    }
  );
}

export async function pushCloudListDelete(
  pin: string,
  listId: string
): Promise<{ id: string; deletedAt: string }> {
  return fetchJson<{ id: string; deletedAt: string }>(
    '/rest/v1/rpc/delete_cloud_list',
    {
      method: 'POST',
      body: JSON.stringify({
        p_pin: pin,
        p_list_id: listId,
      }),
    }
  );
}

export async function fetchCloudMembers(): Promise<CloudMemberRow[]> {
  return fetchJson<CloudMemberRow[]>(
    '/rest/v1/cloud_members?select=device_id,display_name,role,last_seen_at&order=last_seen_at.desc'
  );
}

export async function pushCloudMemberRegister(
  pin: string,
  deviceId: string,
  displayName: string
): Promise<{
  deviceId: string;
  displayName: string;
  role: Exclude<CloudRole, 'viewer'>;
  lastSeenAt: string;
}> {
  return fetchJson<{
    deviceId: string;
    displayName: string;
    role: Exclude<CloudRole, 'viewer'>;
    lastSeenAt: string;
  }>('/rest/v1/rpc/register_cloud_member', {
    method: 'POST',
    body: JSON.stringify({
      p_pin: pin,
      p_device_id: deviceId,
      p_display_name: displayName,
    }),
  });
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
  pin: string,
  setter: CloudSetter
): Promise<{ id: string; updatedAt: string }> {
  return fetchJson<{ id: string; updatedAt: string }>(
    '/rest/v1/rpc/upsert_cloud_setter',
    {
      method: 'POST',
      body: JSON.stringify({
        p_pin: pin,
        p_setter: setter,
      }),
    }
  );
}

export async function pushCloudSetterDelete(
  pin: string,
  setterId: string
): Promise<{ id: string; deletedAt: string }> {
  return fetchJson<{ id: string; deletedAt: string }>(
    '/rest/v1/rpc/delete_cloud_setter',
    {
      method: 'POST',
      body: JSON.stringify({
        p_pin: pin,
        p_setter_id: setterId,
      }),
    }
  );
}
