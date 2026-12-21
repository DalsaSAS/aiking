export type FontGrade =
  | '?'
  | '4'
  | '4+'
  | '5'
  | '5+'
  | '6A'
  | '6A+'
  | '6B'
  | '6B+'
  | '6C'
  | '6C+'
  | '7A'
  | '7A+'
  | '7B'
  | '7B+'
  | '7C'
  | '7C+'
  | '8A'
  | '8A+'
  | '8B'
  | '8B+'
  | '8C'
  | '8C+';

export type RouteType = 'boulder' | 'giro';

export type FootRule = 'obligated' | 'free' | 'marked_only';

export type StepRole = 'start' | 'hand' | 'finish' | 'foot_only' | 'kneebar';

export type StepLimb = 'any' | 'hand_dx' | 'hand_sx' | 'foot_dx' | 'foot_sx';

export type MatchRule = 'free' | 'match' | 'no_match';

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface CircleGeometry {
  type: 'circle';
  cx: number;
  cy: number;
  r: number;
}

export interface PolygonGeometry {
  type: 'polygon';
  points: NormalizedPoint[];
}

export type HoldGeometry = CircleGeometry | PolygonGeometry;

export interface Hold {
  id: string;
  wallId: number;
  shapeType: 'circle' | 'polygon';
  geometry: HoldGeometry;
  label?: string;
}

export interface Wall {
  id: number;
  name: string;
  imageUri: string;
  imageWidth: number;
  imageHeight: number;
  updatedAt: string;
}

export interface RouteStep {
  id: string;
  routeId: string;
  wallId?: number;
  stepOrder: number;
  holdId: string | null;
  freehandPath: NormalizedPoint[] | null;
  role: StepRole;
  topGrade?: FontGrade;
  limb: StepLimb;
  matchRule: MatchRule;
  note?: string;
}

export type CloudRole = 'viewer' | 'friend' | 'admin';

export interface CloudSettings {
  deviceId: string;
  sessionToken: string;
  userId: string | null;
  username: string;
  role: CloudRole;
  defaultSetterName: string;
  lastSyncedAt: string | null;
}

export type SyncEntityType =
  | 'route'
  | 'wall'
  | 'holds'
  | 'list'
  | 'setter'
  | 'route_state';
export type SyncActionType = 'upsert' | 'delete' | 'replace' | 'grade';

export type SyncQueueOperation =
  | 'list_upsert'
  | 'list_delete'
  | 'setter_upsert'
  | 'setter_delete';

export interface RouteList {
  id: string;
  name: string;
  routeIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CloudMember {
  deviceId: string; // stores user.id for compatibility with SQLite PK
  userId?: string; // user.id
  displayName: string; // user.username
  role: Exclude<CloudRole, 'viewer'>;
  createdAt?: string;
  lastSeenAt: string;
}

export interface UserRouteState {
  routeId: string;
  isCompleted: boolean;
  isFavorite: boolean;
  updatedAt: string;
}

export interface CloudSetter {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface SyncQueueItem {
  id: string;
  entityType: SyncEntityType;
  entityId: string;
  action: SyncActionType;
  payloadJson: string | null;
  createdAt: string;
}

export interface Route {
  id: string;
  type: RouteType;
  name: string;
  gradeFont: FontGrade;
  secondaryGradeFont?: FontGrade;
  footRule: FootRule;
  setterName?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
  ownerDeviceId?: string;
  ownerUserId?: string;
  isCompleted?: boolean;
  isFavorite?: boolean;
}

export type RouteWithSteps = Route & {
  steps: RouteStep[];
};

export interface WallBackupWall {
  id?: number;
  name: string;
  imageWidth: number;
  imageHeight: number;
  updatedAt: string;
  imageBase64?: string;
  imageExtension?: string;
}

export interface WallBackupPayload {
  version: 1;
  exportedAt?: string;
  wall: WallBackupWall | null;
  secondaryWall?: WallBackupWall | null;
  leftWall?: WallBackupWall | null;
  holds: Hold[];
  routes: RouteWithSteps[];
}

export interface SingleRoutePayload {
  version: 1;
  exportedAt?: string;
  route: RouteWithSteps;
}
