import type {
  FootRule,
  Hold,
  HoldGeometry,
  MatchRule,
  NormalizedPoint,
  RouteStep,
  RouteType,
  RouteWithSteps,
  SingleRoutePayload,
  StepLimb,
  StepRole,
  WallBackupPayload,
  WallBackupWall,
} from '@/types/climbing';
import { isValidFontGrade } from './font-grades';

const VALID_ROUTE_TYPES = new Set<RouteType>(['boulder', 'giro']);
const VALID_FOOT_RULES = new Set<FootRule>(['obligated', 'free', 'marked_only']);
const VALID_STEP_ROLES = new Set<StepRole>([
  'start',
  'hand',
  'finish',
  'foot_only',
  'kneebar',
]);
const VALID_STEP_LIMBS = new Set<StepLimb>([
  'any',
  'hand_dx',
  'hand_sx',
  'foot_dx',
  'foot_sx',
]);
const VALID_MATCH_RULES = new Set<MatchRule>(['free', 'match', 'no_match']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Campo "${fieldName}" non valido o mancante.`);
  }
  return value;
}

function assertFiniteNumber(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Campo numerico "${fieldName}" non valido.`);
  }
  return value;
}

function parseNormalizedPoint(value: unknown, context: string): NormalizedPoint {
  if (!isRecord(value)) {
    throw new Error(`Punto non valido in ${context}.`);
  }
  return {
    x: assertFiniteNumber(value.x, `${context}.x`),
    y: assertFiniteNumber(value.y, `${context}.y`),
  };
}

function parseHoldGeometry(
  value: unknown,
  expectedShape: 'circle' | 'polygon',
  context: string
): HoldGeometry {
  if (!isRecord(value)) {
    throw new Error(`Geometria non valida in ${context}.`);
  }

  if (expectedShape === 'circle') {
    if (value.type !== 'circle') {
      throw new Error(`Tipo geometria atteso "circle" in ${context}.`);
    }
    const cx = assertFiniteNumber(value.cx, `${context}.cx`);
    const cy = assertFiniteNumber(value.cy, `${context}.cy`);
    const r = assertFiniteNumber(value.r, `${context}.r`);
    if (r <= 0) {
      throw new Error(`Raggio cerchio non valido in ${context}.`);
    }
    return { type: 'circle', cx, cy, r };
  }

  if (value.type !== 'polygon' || !Array.isArray(value.points) || value.points.length < 3) {
    throw new Error(`Poligono non valido in ${context}.`);
  }
  return {
    type: 'polygon',
    points: value.points.map((pt, idx) =>
      parseNormalizedPoint(pt, `${context}.points[${idx}]`)
    ),
  };
}

function parseHold(value: unknown, index: number): Hold {
  const ctx = `holds[${index}]`;
  if (!isRecord(value)) {
    throw new Error(`Presa non valida in ${ctx}.`);
  }
  const id = assertNonEmptyString(value.id, `${ctx}.id`);
  const wallId = assertFiniteNumber(value.wallId, `${ctx}.wallId`);
  if (value.shapeType !== 'circle' && value.shapeType !== 'polygon') {
    throw new Error(`shapeType non valido in ${ctx}.`);
  }
  const geometry = parseHoldGeometry(value.geometry, value.shapeType, `${ctx}.geometry`);
  const label = typeof value.label === 'string' ? value.label : undefined;

  return {
    id,
    wallId,
    shapeType: value.shapeType,
    geometry,
    ...(label !== undefined ? { label } : {}),
  };
}

function parseRouteStep(value: unknown, index: number, routeContext: string): RouteStep {
  const ctx = `${routeContext}.steps[${index}]`;
  if (!isRecord(value)) {
    throw new Error(`Passo non valido in ${ctx}.`);
  }

  const id = assertNonEmptyString(value.id, `${ctx}.id`);
  const routeId = assertNonEmptyString(value.routeId, `${ctx}.routeId`);
  const stepOrder = assertFiniteNumber(value.stepOrder, `${ctx}.stepOrder`);
  if (!Number.isInteger(stepOrder) || stepOrder < 0) {
    throw new Error(`stepOrder non valido in ${ctx}.`);
  }

  let holdId: string | null = null;
  if (value.holdId !== null && value.holdId !== undefined) {
    holdId = assertNonEmptyString(value.holdId, `${ctx}.holdId`);
  }

  let freehandPath: NormalizedPoint[] | null = null;
  if (value.freehandPath !== null && value.freehandPath !== undefined) {
    if (!Array.isArray(value.freehandPath)) {
      throw new Error(`freehandPath non valido in ${ctx}.`);
    }
    freehandPath = value.freehandPath.map((pt, ptIdx) =>
      parseNormalizedPoint(pt, `${ctx}.freehandPath[${ptIdx}]`)
    );
  }

  if (typeof value.role !== 'string' || !VALID_STEP_ROLES.has(value.role as StepRole)) {
    throw new Error(`role non valido in ${ctx}.`);
  }
  if (typeof value.limb !== 'string' || !VALID_STEP_LIMBS.has(value.limb as StepLimb)) {
    throw new Error(`limb non valido in ${ctx}.`);
  }
  if (
    typeof value.matchRule !== 'string' ||
    !VALID_MATCH_RULES.has(value.matchRule as MatchRule)
  ) {
    throw new Error(`matchRule non valido in ${ctx}.`);
  }

  const note = typeof value.note === 'string' ? value.note : undefined;
  const wallId =
    value.wallId !== undefined
      ? assertFiniteNumber(value.wallId, `${ctx}.wallId`)
      : undefined;
  let topGrade: RouteStep['topGrade'];
  if (value.topGrade !== undefined && value.topGrade !== null) {
    if (typeof value.topGrade !== 'string' || !isValidFontGrade(value.topGrade)) {
      throw new Error(`topGrade non valido in ${ctx}.`);
    }
    topGrade = value.topGrade;
  }

  return {
    id,
    routeId,
    ...(wallId !== undefined ? { wallId } : {}),
    stepOrder,
    holdId,
    freehandPath,
    role: value.role as StepRole,
    ...(topGrade !== undefined ? { topGrade } : {}),
    limb: value.limb as StepLimb,
    matchRule: value.matchRule as MatchRule,
    ...(note !== undefined ? { note } : {}),
  };
}

function parseRouteWithSteps(value: unknown, ctx: string): RouteWithSteps {
  if (!isRecord(value)) {
    throw new Error(`Tracciato non valido in ${ctx}.`);
  }

  const id = assertNonEmptyString(value.id, `${ctx}.id`);
  if (typeof value.type !== 'string' || !VALID_ROUTE_TYPES.has(value.type as RouteType)) {
    throw new Error(`type non valido in ${ctx}.`);
  }
  const name = assertNonEmptyString(value.name, `${ctx}.name`);
  if (typeof value.gradeFont !== 'string' || !isValidFontGrade(value.gradeFont)) {
    throw new Error(`gradeFont non valido in ${ctx}.`);
  }
  let secondaryGradeFont: RouteWithSteps['secondaryGradeFont'];
  if (value.secondaryGradeFont !== undefined && value.secondaryGradeFont !== null) {
    if (
      typeof value.secondaryGradeFont !== 'string' ||
      !isValidFontGrade(value.secondaryGradeFont)
    ) {
      throw new Error(`secondaryGradeFont non valido in ${ctx}.`);
    }
    secondaryGradeFont = value.secondaryGradeFont;
  }
  if (
    typeof value.footRule !== 'string' ||
    !VALID_FOOT_RULES.has(value.footRule as FootRule)
  ) {
    throw new Error(`footRule non valido in ${ctx}.`);
  }
  const createdAt = assertNonEmptyString(value.createdAt, `${ctx}.createdAt`);
  const setterName =
    typeof value.setterName === 'string' && value.setterName.trim().length > 0
      ? value.setterName.trim()
      : undefined;
  const notes = typeof value.notes === 'string' ? value.notes : undefined;
  const isCompleted =
    typeof value.isCompleted === 'boolean' ? value.isCompleted : undefined;
  const isFavorite =
    typeof value.isFavorite === 'boolean' ? value.isFavorite : undefined;

  if (!Array.isArray(value.steps)) {
    throw new Error(`steps mancante o non valido in ${ctx}.`);
  }

  const steps = value.steps
    .map((step, idx) => parseRouteStep(step, idx, ctx))
    .sort((a, b) => a.stepOrder - b.stepOrder);

  return {
    id,
    type: value.type as RouteType,
    name,
    gradeFont: value.gradeFont,
    ...(secondaryGradeFont !== undefined ? { secondaryGradeFont } : {}),
    footRule: value.footRule as FootRule,
    ...(setterName !== undefined ? { setterName } : {}),
    ...(notes !== undefined ? { notes } : {}),
    createdAt,
    ...(isCompleted !== undefined ? { isCompleted } : {}),
    ...(isFavorite !== undefined ? { isFavorite } : {}),
    steps,
  };
}

function parseWallBackupWall(value: unknown): WallBackupWall {
  if (!isRecord(value)) {
    throw new Error('Dati muro non validi nel backup.');
  }

  const name = assertNonEmptyString(value.name, 'wall.name');
  const imageWidth = assertFiniteNumber(value.imageWidth, 'wall.imageWidth');
  const imageHeight = assertFiniteNumber(value.imageHeight, 'wall.imageHeight');
  if (imageWidth <= 0 || imageHeight <= 0) {
    throw new Error('Dimensioni immagine muro non valide nel backup.');
  }
  const updatedAt = assertNonEmptyString(value.updatedAt, 'wall.updatedAt');

  const id =
    value.id !== undefined ? assertFiniteNumber(value.id, 'wall.id') : undefined;
  const imageBase64 =
    typeof value.imageBase64 === 'string' ? value.imageBase64 : undefined;
  const imageExtension =
    typeof value.imageExtension === 'string' ? value.imageExtension : undefined;

  return {
    ...(id !== undefined ? { id } : {}),
    name,
    imageWidth,
    imageHeight,
    updatedAt,
    ...(imageBase64 !== undefined ? { imageBase64 } : {}),
    ...(imageExtension !== undefined ? { imageExtension } : {}),
  };
}

export function serializeWallBackup(payload: WallBackupPayload): string {
  return JSON.stringify(payload, null, 2);
}

export function parseWallBackup(jsonString: string): WallBackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error('Il file JSON del backup non è valido.');
  }

  if (!isRecord(parsed)) {
    throw new Error('Formato backup muro non valido.');
  }

  if (parsed.version !== 1) {
    throw new Error(`Versione backup non supportata: ${String(parsed.version)}.`);
  }

  const wall = parsed.wall === null ? null : parseWallBackupWall(parsed.wall);
  const secondaryWall =
    parsed.secondaryWall === undefined || parsed.secondaryWall === null
      ? parsed.secondaryWall
      : parseWallBackupWall(parsed.secondaryWall);
  const leftWall =
    parsed.leftWall === undefined || parsed.leftWall === null
      ? parsed.leftWall
      : parseWallBackupWall(parsed.leftWall);

  if (!Array.isArray(parsed.holds)) {
    throw new Error('Campo "holds" mancante o non valido.');
  }
  const holds = parsed.holds.map((hold, idx) => parseHold(hold, idx));

  if (wall === null && !secondaryWall && !leftWall && holds.length > 0) {
    throw new Error('Backup incoerente: presenti prese senza alcun muro.');
  }

  if (!Array.isArray(parsed.routes)) {
    throw new Error('Campo "routes" mancante o non valido.');
  }
  const routes = parsed.routes.map((route, idx) =>
    parseRouteWithSteps(route, `routes[${idx}]`)
  );

  const exportedAt =
    typeof parsed.exportedAt === 'string' ? parsed.exportedAt : undefined;

  return {
    version: 1,
    ...(exportedAt !== undefined ? { exportedAt } : {}),
    wall,
    ...(secondaryWall !== undefined ? { secondaryWall } : {}),
    ...(leftWall !== undefined ? { leftWall } : {}),
    holds,
    routes,
  };
}

export function serializeSingleRoute(payload: SingleRoutePayload): string {
  return JSON.stringify(payload, null, 2);
}

export function parseSingleRoute(jsonString: string): SingleRoutePayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error('Il file JSON del tracciato non è valido.');
  }

  if (!isRecord(parsed)) {
    throw new Error('Formato tracciato non valido.');
  }

  if (parsed.version !== 1) {
    throw new Error(`Versione tracciato non supportata: ${String(parsed.version)}.`);
  }

  const route = parseRouteWithSteps(parsed.route, 'route');
  const exportedAt =
    typeof parsed.exportedAt === 'string' ? parsed.exportedAt : undefined;

  return {
    version: 1,
    ...(exportedAt !== undefined ? { exportedAt } : {}),
    route,
  };
}
