import { WALL_PRIMARY_ID } from '@/constants';
import type {
  FontGrade,
  Hold,
  NormalizedPoint,
  RouteStep,
  RouteType,
  StepLimb,
  StepRole,
} from '@/types/climbing';
import { isValidFontGrade } from '@/utils/font-grades';
import {
  clamp01,
  findHoldAtPoint,
  getGeometryCentroid,
} from '@/utils/geometry';

export interface PhotoCornerPoint {
  x: number;
  y: number;
}

export interface PhotoWallCorners {
  topLeft: PhotoCornerPoint;
  topRight: PhotoCornerPoint;
  bottomRight: PhotoCornerPoint;
  bottomLeft: PhotoCornerPoint;
}

export interface DetectedPhotoHold {
  /** Bounding box [ymin, xmin, ymax, xmax] in 0..1000 (or 0..1) relative to uploaded photo */
  box_2d: [number, number, number, number];
  /** One or more step numbers written on/next to this hold (e.g. [18, 19] for "18-19"). Empty or [0] if unnumbered (e.g. START/TOP without number). */
  orders?: number[];
  /** Raw text written near the hold (e.g. "START SX", "TOP", "18-19", "7A") */
  label?: string;
  role?: StepRole;
  limb?: StepLimb | 'left' | 'right';
  topGrade?: string;
}

export interface PhotoRouteAnalysisPayload {
  routeName?: string | null;
  gradeFont?: string | null;
  secondaryGradeFont?: string | null;
  setterName?: string | null;
  notes?: string | null;
  wallCorners?: PhotoWallCorners | null;
  detectedHolds: DetectedPhotoHold[];
}

export interface ImportedRouteDraft {
  type: RouteType;
  name: string;
  gradeFont?: FontGrade;
  secondaryGradeFont?: FontGrade;
  setterName?: string;
  notes?: string;
  steps: RouteStep[];
  detectedCount: number;
  matchedHoldCount: number;
  unmatchedCount: number;
}

type Matrix3x3 = [
  number, number, number,
  number, number, number,
  number, number, number,
];

function normalizePhotoCoord(value: number, scaleIsThousand: boolean): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return scaleIsThousand ? value / 1000 : value;
}

function detectThousandScale(values: readonly number[]): boolean {
  for (const v of values) {
    if (Number.isFinite(v) && Math.abs(v) > 1.5) {
      return true;
    }
  }
  return false;
}

function solveLinearSystem8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, idx) => [...row, b[idx]]);

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r += 1) {
      const val = Math.abs(M[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-10) {
      return null;
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j += 1) {
      M[col][j] /= pivot;
    }

    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j <= n; j += 1) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

function quadArea(pts: readonly NormalizedPoint[]): number {
  if (pts.length !== 4) return 0;
  let twice = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2;
}

/**
 * Computes a 3x3 homography matrix mapping the 4 wall corners in the uploaded photo
 * (`topLeft`, `topRight`, `bottomRight`, `bottomLeft` in normalized 0..1 photo coordinates)
 * to the upright reference wall rectangle: (0,0), (1,0), (1,1), (0,1).
 * Automatically handles any rotation (0/90/180/270 deg) and perspective tilt.
 */
export function computeHomographyToUnitSquare(
  corners: PhotoWallCorners
): Matrix3x3 | null {
  const rawVals = [
    corners.topLeft.x,
    corners.topLeft.y,
    corners.topRight.x,
    corners.topRight.y,
    corners.bottomRight.x,
    corners.bottomRight.y,
    corners.bottomLeft.x,
    corners.bottomLeft.y,
  ];
  if (rawVals.some((v) => !Number.isFinite(v))) {
    return null;
  }

  const isThousand = detectThousandScale(rawVals);
  const src: NormalizedPoint[] = [
    {
      x: normalizePhotoCoord(corners.topLeft.x, isThousand),
      y: normalizePhotoCoord(corners.topLeft.y, isThousand),
    },
    {
      x: normalizePhotoCoord(corners.topRight.x, isThousand),
      y: normalizePhotoCoord(corners.topRight.y, isThousand),
    },
    {
      x: normalizePhotoCoord(corners.bottomRight.x, isThousand),
      y: normalizePhotoCoord(corners.bottomRight.y, isThousand),
    },
    {
      x: normalizePhotoCoord(corners.bottomLeft.x, isThousand),
      y: normalizePhotoCoord(corners.bottomLeft.y, isThousand),
    },
  ];

  // Reject degenerate or tiny quads (< 4% of the photo area)
  if (quadArea(src) < 0.04) {
    return null;
  }

  const dst: NormalizedPoint[] = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];

  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i += 1) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }

  const h = solveLinearSystem8(A, b);
  if (!h || h.some((v) => !Number.isFinite(v))) {
    return null;
  }

  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function projectPointWithHomography(
  H: Matrix3x3,
  point: NormalizedPoint
): NormalizedPoint | null {
  const denom = H[6] * point.x + H[7] * point.y + H[8];
  if (!Number.isFinite(denom) || Math.abs(denom) < 1e-9) {
    return null;
  }
  const u = (H[0] * point.x + H[1] * point.y + H[2]) / denom;
  const v = (H[3] * point.x + H[4] * point.y + H[5]) / denom;
  if (!Number.isFinite(u) || !Number.isFinite(v)) {
    return null;
  }
  return { x: u, y: v };
}

function normalizeGradeToken(raw?: string | null): FontGrade | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (isValidFontGrade(cleaned)) {
    return cleaned;
  }
  const match = cleaned.match(/[4-9][ABC]\+?/);
  if (match && isValidFontGrade(match[0])) {
    return match[0];
  }
  return undefined;
}

function parseStepOrdersFromLabel(label?: string): number[] {
  if (!label) return [];
  const upper = label.toUpperCase();
  // Avoid interpreting grades like "7A" or "6C+" as move order 7 or 6
  const withoutGrades = upper.replace(/\b[4-9][ABC]\+?\b/g, ' ');
  const matches = withoutGrades.match(/\b\d{1,3}\b/g);
  if (!matches) return [];
  const result: number[] = [];
  for (const token of matches) {
    const n = Number.parseInt(token, 10);
    if (Number.isFinite(n) && n > 0 && n <= 200 && !result.includes(n)) {
      result.push(n);
    }
  }
  return result;
}

function inferRoleFromDetection(det: DetectedPhotoHold): StepRole {
  if (
    det.role === 'start' ||
    det.role === 'hand' ||
    det.role === 'finish' ||
    det.role === 'foot_only' ||
    det.role === 'kneebar'
  ) {
    return det.role;
  }
  const label = (det.label ?? '').toUpperCase();
  if (/\b(START|PARTENZA)\b/.test(label)) {
    return 'start';
  }
  if (/\b(TOP|FINE|ARRIVO)\b/.test(label)) {
    return 'finish';
  }
  if (/\b(PIEDE|PIEDI|FOOT)\b/.test(label)) {
    return 'foot_only';
  }
  if (/\b(KNEE|KNEEBAR|GINOCCHIO)\b/.test(label)) {
    return 'kneebar';
  }
  return 'hand';
}

function inferLimbFromDetection(
  det: DetectedPhotoHold,
  role: StepRole
): StepLimb {
  if (
    det.limb === 'any' ||
    det.limb === 'hand_dx' ||
    det.limb === 'hand_sx' ||
    det.limb === 'foot_dx' ||
    det.limb === 'foot_sx'
  ) {
    return det.limb;
  }
  const isFoot = role === 'foot_only';
  if (det.limb === 'left') {
    return isFoot ? 'foot_sx' : 'hand_sx';
  }
  if (det.limb === 'right') {
    return isFoot ? 'foot_dx' : 'hand_dx';
  }
  const label = (det.label ?? '').toUpperCase();
  const hasLeft = /\b(SX|SINISTRA|LEFT|L)\b/.test(label);
  const hasRight = /\b(DX|DESTRA|RIGHT|R)\b/.test(label);
  if (hasLeft && !hasRight) return isFoot ? 'foot_sx' : 'hand_sx';
  if (hasRight && !hasLeft) return isFoot ? 'foot_dx' : 'hand_dx';
  return 'any';
}

function makeCirclePolygon(
  center: NormalizedPoint,
  radius = 0.015,
  segments = 10
): NormalizedPoint[] {
  const pts: NormalizedPoint[] = [];
  for (let i = 0; i < segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2;
    pts.push({
      x: clamp01(center.x + Math.cos(angle) * radius),
      y: clamp01(center.y + Math.sin(angle) * radius),
    });
  }
  return pts;
}

function findNearestMappedHold(
  wallPoint: NormalizedPoint,
  primaryHolds: readonly Hold[],
  centroids: readonly { hold: Hold; centroid: NormalizedPoint }[],
  maxSnapDistance: number
): Hold | null {
  const exact = findHoldAtPoint(wallPoint, primaryHolds);
  if (exact) {
    return exact;
  }

  let best: Hold | null = null;
  let bestDistSq = maxSnapDistance * maxSnapDistance;
  for (const entry of centroids) {
    const dx = entry.centroid.x - wallPoint.x;
    const dy = entry.centroid.y - wallPoint.y;
    const distSq = dx * dx + dy * dy;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = entry.hold;
    }
  }
  return best;
}

/**
 * Projects AI-detected holds from the uploaded paper photo onto the primary climbing wall,
 * snaps each detection to the nearest mapped hold, and builds a ready-to-edit route draft.
 */
export function buildImportedRouteDraft(
  analysis: PhotoRouteAnalysisPayload,
  allHolds: readonly Hold[],
  routeType: RouteType,
  maxSnapDistance = 0.045
): ImportedRouteDraft {
  const primaryHolds = allHolds.filter((h) => h.wallId === WALL_PRIMARY_ID);
  const centroids = primaryHolds.map((hold) => ({
    hold,
    centroid: getGeometryCentroid(hold.geometry),
  }));

  const H = analysis.wallCorners
    ? computeHomographyToUnitSquare(analysis.wallCorners)
    : null;

  const allBoxValues = analysis.detectedHolds.flatMap((d) =>
    Array.isArray(d.box_2d) ? d.box_2d : []
  );
  const boxesAreThousand = detectThousandScale(allBoxValues);

  const builtSteps: RouteStep[] = [];
  let matchedHoldCount = 0;
  let unmatchedCount = 0;
  let seqCounter = 0;

  for (const det of analysis.detectedHolds) {
    if (!Array.isArray(det.box_2d) || det.box_2d.length !== 4) {
      continue;
    }
    const [rawYMin, rawXMin, rawYMax, rawXMax] = det.box_2d;
    if (
      !Number.isFinite(rawYMin) ||
      !Number.isFinite(rawXMin) ||
      !Number.isFinite(rawYMax) ||
      !Number.isFinite(rawXMax)
    ) {
      continue;
    }

    const photoCenter: NormalizedPoint = {
      x:
        (normalizePhotoCoord(rawXMin, boxesAreThousand) +
          normalizePhotoCoord(rawXMax, boxesAreThousand)) /
        2,
      y:
        (normalizePhotoCoord(rawYMin, boxesAreThousand) +
          normalizePhotoCoord(rawYMax, boxesAreThousand)) /
        2,
    };

    const projected = H
      ? projectPointWithHomography(H, photoCenter)
      : photoCenter;
    if (!projected) {
      continue;
    }

    // Discard detections well outside the printed climbing wall
    if (
      projected.x < -0.06 ||
      projected.x > 1.06 ||
      projected.y < -0.06 ||
      projected.y > 1.06
    ) {
      continue;
    }

    const wallPoint: NormalizedPoint = {
      x: clamp01(projected.x),
      y: clamp01(projected.y),
    };

    const matchedHold = findNearestMappedHold(
      wallPoint,
      primaryHolds,
      centroids,
      maxSnapDistance
    );
    if (matchedHold) {
      matchedHoldCount += 1;
    } else {
      unmatchedCount += 1;
    }

    const rawOrders = (det.orders ?? [])
      .map((n) => Math.round(n))
      .filter((n) => Number.isFinite(n) && n > 0 && n <= 200);
    const parsedOrders =
      rawOrders.length > 0 ? rawOrders : parseStepOrdersFromLabel(det.label);
    const role = inferRoleFromDetection(det);
    const limb = inferLimbFromDetection(det, role);
    const topGrade =
      role === 'finish'
        ? normalizeGradeToken(det.topGrade ?? det.label)
        : undefined;

    const effectiveOrders = parsedOrders.length > 0 ? parsedOrders : [0];
    for (const order of effectiveOrders) {
      seqCounter += 1;
      builtSteps.push({
        id: `ai-step-${seqCounter}-${Date.now().toString(36)}`,
        routeId: 'draft',
        wallId: WALL_PRIMARY_ID,
        stepOrder: order,
        holdId: matchedHold ? matchedHold.id : null,
        freehandPath: matchedHold ? null : makeCirclePolygon(wallPoint),
        role,
        ...(role === 'finish' && topGrade ? { topGrade } : {}),
        limb,
        matchRule: 'free',
      });
    }
  }

  // Sort numbered steps ascending, keeping START before numbered and TOP after numbered
  builtSteps.sort((a, b) => {
    const rank = (s: RouteStep) => {
      if (s.stepOrder > 0) return s.stepOrder;
      if (s.role === 'start') return -1;
      if (s.role === 'finish') return 10000;
      return 9999;
    };
    return rank(a) - rank(b);
  });

  // Deduplicate exact (holdId, stepOrder) collisions when AI detects the same number twice
  const seenKey = new Set<string>();
  const dedupedSteps = builtSteps.filter((step) => {
    if (!step.holdId) return true;
    const key = `${step.holdId}:${step.stepOrder}:${step.role}`;
    if (seenKey.has(key)) return false;
    seenKey.add(key);
    return true;
  });

  // Ensure start and finish roles are marked if none were explicitly labeled
  if (dedupedSteps.length > 0) {
    const hasStart = dedupedSteps.some((s) => s.role === 'start');
    if (!hasStart) {
      dedupedSteps[0] = { ...dedupedSteps[0], role: 'start' };
    }
    const hasFinish = dedupedSteps.some((s) => s.role === 'finish');
    if (!hasFinish && dedupedSteps.length >= 2) {
      const lastIdx = dedupedSteps.length - 1;
      dedupedSteps[lastIdx] = { ...dedupedSteps[lastIdx], role: 'finish' };
    }
  }

  const gradeFont = normalizeGradeToken(analysis.gradeFont);
  const secondaryCandidate = normalizeGradeToken(analysis.secondaryGradeFont);
  const secondaryGradeFont =
    routeType === 'giro' &&
    secondaryCandidate &&
    secondaryCandidate !== gradeFont
      ? secondaryCandidate
      : undefined;

  return {
    type: routeType,
    name: analysis.routeName?.trim() ?? '',
    ...(gradeFont ? { gradeFont } : {}),
    ...(secondaryGradeFont ? { secondaryGradeFont } : {}),
    ...(analysis.setterName?.trim()
      ? { setterName: analysis.setterName.trim() }
      : {}),
    ...(analysis.notes?.trim() ? { notes: analysis.notes.trim() } : {}),
    steps: dedupedSteps,
    detectedCount: analysis.detectedHolds.length,
    matchedHoldCount,
    unmatchedCount,
  };
}
