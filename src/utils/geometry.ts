import type {
  CircleGeometry,
  Hold,
  HoldGeometry,
  NormalizedPoint,
  PolygonGeometry,
  RouteStep,
} from '@/types/climbing';

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

export function normalizePoint(
  pixelPoint: { x: number; y: number },
  width: number,
  height: number
): NormalizedPoint {
  if (width <= 0 || height <= 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: clamp01(pixelPoint.x / width),
    y: clamp01(pixelPoint.y / height),
  };
}

export function denormalizePoint(
  point: NormalizedPoint,
  width: number,
  height: number
): { x: number; y: number } {
  return {
    x: point.x * width,
    y: point.y * height,
  };
}

function perpendicularDistance(
  point: NormalizedPoint,
  lineStart: NormalizedPoint,
  lineEnd: NormalizedPoint
): number {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const lengthSq = dx * dx + dy * dy;

  if (lengthSq === 0) {
    return Math.hypot(point.x - lineStart.x, point.y - lineStart.y);
  }

  const area2 = Math.abs(
    dy * point.x - dx * point.y + lineEnd.x * lineStart.y - lineEnd.y * lineStart.x
  );
  return area2 / Math.sqrt(lengthSq);
}

export function simplifyPolygonRDP(
  points: readonly NormalizedPoint[],
  epsilon = 0.004
): NormalizedPoint[] {
  if (points.length <= 2) {
    return points.map((p) => ({ x: p.x, y: p.y }));
  }

  const first = points[0];
  const last = points[points.length - 1];
  let maxDistance = 0;
  let splitIndex = 0;

  for (let i = 1; i < points.length - 1; i += 1) {
    const distance = perpendicularDistance(points[i], first, last);
    if (distance > maxDistance) {
      maxDistance = distance;
      splitIndex = i;
    }
  }

  if (maxDistance > epsilon) {
    const left = simplifyPolygonRDP(points.slice(0, splitIndex + 1), epsilon);
    const right = simplifyPolygonRDP(points.slice(splitIndex), epsilon);
    return [...left.slice(0, -1), ...right];
  }

  return [
    { x: first.x, y: first.y },
    { x: last.x, y: last.y },
  ];
}

export function isPointInCircle(
  point: NormalizedPoint,
  circle: CircleGeometry
): boolean {
  if (circle.r <= 0) {
    return false;
  }
  const dx = point.x - circle.cx;
  const dy = point.y - circle.cy;
  return dx * dx + dy * dy <= circle.r * circle.r;
}

export function isPointInPolygon(
  point: NormalizedPoint,
  polygon: PolygonGeometry
): boolean {
  const { points } = polygon;
  if (points.length < 3) {
    return false;
  }

  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const xi = points[i].x;
    const yi = points[i].y;
    const xj = points[j].x;
    const yj = points[j].y;

    const crossesY = yi > point.y !== yj > point.y;
    if (crossesY) {
      const intersectX = ((xj - xi) * (point.y - yi)) / (yj - yi) + xi;
      if (point.x < intersectX) {
        inside = !inside;
      }
    }
  }

  return inside;
}

function getGeometryArea(geometry: HoldGeometry): number {
  if (geometry.type === 'circle') {
    return Math.PI * geometry.r * geometry.r;
  }
  const { points } = geometry;
  if (points.length < 3) {
    return 0;
  }
  let twiceArea = 0;
  for (let i = 0; i < points.length; i += 1) {
    const p0 = points[i];
    const p1 = points[(i + 1) % points.length];
    twiceArea += p0.x * p1.y - p1.x * p0.y;
  }
  return Math.abs(twiceArea) / 2;
}

export function findHoldAtPoint(
  point: NormalizedPoint,
  holds: readonly Hold[]
): Hold | null {
  let bestHold: Hold | null = null;
  let bestArea = Number.POSITIVE_INFINITY;

  for (const hold of holds) {
    const hit =
      hold.geometry.type === 'circle'
        ? isPointInCircle(point, hold.geometry)
        : isPointInPolygon(point, hold.geometry);

    if (!hit) {
      continue;
    }

    const area = getGeometryArea(hold.geometry);
    if (area <= bestArea) {
      bestArea = area;
      bestHold = hold;
    }
  }

  return bestHold;
}

export function getGeometryCentroid(geometry: HoldGeometry): NormalizedPoint {
  if (geometry.type === 'circle') {
    return { x: geometry.cx, y: geometry.cy };
  }

  const { points } = geometry;
  if (points.length === 0) {
    return { x: 0, y: 0 };
  }
  if (points.length === 1) {
    return { x: points[0].x, y: points[0].y };
  }
  if (points.length === 2) {
    return {
      x: (points[0].x + points[1].x) / 2,
      y: (points[0].y + points[1].y) / 2,
    };
  }

  let twiceArea = 0;
  let cx = 0;
  let cy = 0;

  for (let i = 0; i < points.length; i += 1) {
    const p0 = points[i];
    const p1 = points[(i + 1) % points.length];
    const cross = p0.x * p1.y - p1.x * p0.y;
    twiceArea += cross;
    cx += (p0.x + p1.x) * cross;
    cy += (p0.y + p1.y) * cross;
  }

  if (Math.abs(twiceArea) < 1e-9) {
    const sum = points.reduce(
      (acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }),
      { x: 0, y: 0 }
    );
    return { x: sum.x / points.length, y: sum.y / points.length };
  }

  return {
    x: cx / (3 * twiceArea),
    y: cy / (3 * twiceArea),
  };
}

export function groupStepsByHoldId(
  steps: readonly RouteStep[]
): Record<string, RouteStep[]> {
  const grouped: Record<string, RouteStep[]> = {};

  for (const step of steps) {
    if (!step.holdId) {
      continue;
    }
    if (!grouped[step.holdId]) {
      grouped[step.holdId] = [];
    }
    grouped[step.holdId].push(step);
  }

  for (const holdId of Object.keys(grouped)) {
    grouped[holdId].sort((a, b) => {
      if (a.stepOrder === 0 && b.stepOrder === 0) return 0;
      if (a.stepOrder === 0) return 1;
      if (b.stepOrder === 0) return -1;
      return a.stepOrder - b.stepOrder;
    });
  }

  return grouped;
}

export function geometryToSvgPath(
  geometry: HoldGeometry,
  width: number,
  height: number,
  offsetX = 0,
  offsetY = 0
): string {
  if (width <= 0 || height <= 0) {
    return '';
  }

  if (geometry.type === 'circle') {
    if (geometry.r <= 0) {
      return '';
    }
    const cx = offsetX + geometry.cx * width;
    const cy = offsetY + geometry.cy * height;
    const rx = geometry.r * width;
    const ry = geometry.r * height;
    const startX = cx - rx;
    const endX = cx + rx;
    return `M ${startX} ${cy} A ${rx} ${ry} 0 1 0 ${endX} ${cy} A ${rx} ${ry} 0 1 0 ${startX} ${cy} Z`;
  }

  const { points } = geometry;
  if (points.length === 0) {
    return '';
  }

  const commands = points.map((point, index) => {
    const { x, y } = denormalizePoint(point, width, height);
    return `${index === 0 ? 'M' : 'L'} ${offsetX + x} ${offsetY + y}`;
  });

  return `${commands.join(' ')} Z`;
}

export function freehandPointsToSvgPath(
  points: readonly NormalizedPoint[],
  width: number,
  height: number,
  offsetX = 0,
  offsetY = 0
): string {
  if (points.length === 0 || width <= 0 || height <= 0) {
    return '';
  }

  if (points.length === 1) {
    const { x, y } = denormalizePoint(points[0], width, height);
    const px = offsetX + x;
    const py = offsetY + y;
    return `M ${px} ${py} L ${px} ${py}`;
  }

  return points
    .map((point, index) => {
      const { x, y } = denormalizePoint(point, width, height);
      return `${index === 0 ? 'M' : 'L'} ${offsetX + x} ${offsetY + y}`;
    })
    .join(' ');
}

export interface WallHoldScale {
  minCircleRadius: number;
  maxCircleRadius: number;
  defaultCircleRadius: number;
  circleRadiusStep: number;
  radiusPresets: readonly [number, number, number, number];
  lassoMinStep: number;
  lassoEpsilon: number;
  strokeFactor: number;
}

const DEFAULT_WALL_HOLD_SCALE: WallHoldScale = {
  minCircleRadius: 0.006,
  maxCircleRadius: 0.1,
  defaultCircleRadius: 0.02,
  circleRadiusStep: 0.002,
  radiusPresets: [0.01, 0.02, 0.035, 0.06],
  lassoMinStep: 0.0025,
  lassoEpsilon: 0.0025,
  strokeFactor: 1,
};

function clampRange(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const index = clampRange(Math.floor((sorted.length - 1) * p), 0, sorted.length - 1);
  return sorted[index];
}

export function computeWallHoldScale(holds: readonly Hold[]): WallHoldScale {
  if (holds.length === 0) {
    return DEFAULT_WALL_HOLD_SCALE;
  }

  const radii: number[] = [];
  for (const hold of holds) {
    const area = getGeometryArea(hold.geometry);
    if (area > 0) {
      radii.push(Math.sqrt(area / Math.PI));
    }
  }

  if (radii.length === 0) {
    return DEFAULT_WALL_HOLD_SCALE;
  }

  radii.sort((a, b) => a - b);

  const p25 = percentile(radii, 0.25);
  const p50 = percentile(radii, 0.5);
  const p75 = percentile(radii, 0.75);
  const p90 = percentile(radii, 0.9);
  const p98 = percentile(radii, 0.98);

  const minCircleRadius = round4(clampRange(p25 * 0.65, 0.0035, 0.01));
  const maxCircleRadius = round4(clampRange(p98 * 2.2, 0.08, 0.16));
  const defaultCircleRadius = round4(
    clampRange(p50 * 1.25, minCircleRadius, Math.min(0.05, maxCircleRadius))
  );
  const circleRadiusStep =
    p50 < 0.012 ? 0.0015 : p50 < 0.025 ? 0.0025 : 0.004;

  const r1 = round4(clampRange(p25, minCircleRadius, maxCircleRadius));
  const r2 = round4(
    clampRange(Math.max(p50 * 1.35, r1 + circleRadiusStep), minCircleRadius, maxCircleRadius)
  );
  const r3 = round4(
    clampRange(Math.max(p75 * 1.8, r2 + circleRadiusStep * 2), minCircleRadius, maxCircleRadius)
  );
  const r4 = round4(
    clampRange(Math.max(p90 * 2.2, r3 + circleRadiusStep * 3), minCircleRadius, maxCircleRadius)
  );

  const lassoEpsilon = round4(clampRange(p50 * 0.3, 0.0016, 0.004));
  const lassoMinStep = round4(clampRange(p50 * 0.28, 0.0014, 0.0035));
  const strokeFactor = round4(clampRange(p50 / 0.018, 0.42, 1.15));

  return {
    minCircleRadius,
    maxCircleRadius,
    defaultCircleRadius,
    circleRadiusStep,
    radiusPresets: [r1, r2, r3, r4],
    lassoMinStep,
    lassoEpsilon,
    strokeFactor,
  };
}

export interface RectBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface BadgeLayoutInput {
  key: string;
  anchorBounds: RectBox;
  width: number;
  height: number;
}

export interface BadgeLayoutResult {
  key: string;
  x: number;
  y: number;
}

function rectOverlapArea(a: RectBox, b: RectBox): number {
  const ox = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const oy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return ox * oy;
}

export function layoutHoldBadges(
  items: readonly BadgeLayoutInput[],
  obstacleBoxes: readonly RectBox[],
  canvasWidth: number,
  canvasHeight: number,
  gap = 1.1,
  margin = 2
): BadgeLayoutResult[] {
  if (items.length === 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return [];
  }

  const placedBadges: RectBox[] = [];
  const results: BadgeLayoutResult[] = [];
  const pad = 1.0;

  for (const item of items) {
    const { anchorBounds, width: bw, height: bh } = item;
    const hw = bw / 2;
    const hh = bh / 2;
    const cx = (anchorBounds.left + anchorBounds.right) / 2;
    const cy = (anchorBounds.top + anchorBounds.bottom) / 2;
    const cornerInsetX = (anchorBounds.right - anchorBounds.left) * 0.16;
    const cornerInsetY = (anchorBounds.bottom - anchorBounds.top) * 0.16;

    const minX = Math.min(canvasWidth / 2, hw + margin);
    const maxX = Math.max(minX, canvasWidth - hw - margin);
    const minY = Math.min(canvasHeight / 2, hh + margin);
    const maxY = Math.max(minY, canvasHeight - hh - margin);

    // Profile C ("Vicino"): preferred gap (~1.1px), strict outer cap (~2.5px)
    const outerGap = Math.max(gap, Math.min(gap + 1.4, gap * 2.25));
    const ringOffsets = outerGap > gap + 0.05 ? [gap, outerGap] : [gap];

    let bestX = clampRange(cx, minX, maxX);
    let bestY = clampRange(anchorBounds.top - hh - gap, minY, maxY);
    let bestScore = Number.POSITIVE_INFINITY;

    for (let ringIdx = 0; ringIdx < ringOffsets.length; ringIdx += 1) {
      const d = ringOffsets[ringIdx];
      const diag = d * 0.65;
      const candidates: ReadonlyArray<[number, number]> = [
        [cx, anchorBounds.top - hh - d],
        [cx, anchorBounds.bottom + hh + d],
        [anchorBounds.right + hw + d, cy],
        [anchorBounds.left - hw - d, cy],
        [
          anchorBounds.right - cornerInsetX + hw + diag,
          anchorBounds.top + cornerInsetY - hh - diag,
        ],
        [
          anchorBounds.left + cornerInsetX - hw - diag,
          anchorBounds.top + cornerInsetY - hh - diag,
        ],
        [
          anchorBounds.right - cornerInsetX + hw + diag,
          anchorBounds.bottom - cornerInsetY + hh + diag,
        ],
        [
          anchorBounds.left + cornerInsetX - hw - diag,
          anchorBounds.bottom - cornerInsetY + hh + diag,
        ],
      ];

      for (let dirIdx = 0; dirIdx < candidates.length; dirIdx += 1) {
        const rawX = candidates[dirIdx][0];
        const rawY = candidates[dirIdx][1];
        const x = clampRange(rawX, minX, maxX);
        const y = clampRange(rawY, minY, maxY);

        const paddedRect: RectBox = {
          left: x - hw - pad,
          top: y - hh - pad,
          right: x + hw + pad,
          bottom: y + hh + pad,
        };

        let badgePenalty = 0;
        for (const placed of placedBadges) {
          badgePenalty += rectOverlapArea(paddedRect, placed);
        }

        let holdPenalty = 0;
        for (const obs of obstacleBoxes) {
          holdPenalty += rectOverlapArea(paddedRect, obs);
        }

        const edgeClampPenalty =
          (Math.abs(rawX - x) + Math.abs(rawY - y)) * 6;
        const distPenalty = Math.hypot(x - cx, y - cy) * 3.0;
        const orderTieBreaker = ringIdx * 14 + dirIdx * 0.25;

        const score =
          badgePenalty * 28 +
          holdPenalty * 7 +
          edgeClampPenalty +
          distPenalty +
          orderTieBreaker;

        if (score < bestScore) {
          bestScore = score;
          bestX = x;
          bestY = y;
        }
      }

      if (bestScore < 10) {
        break;
      }
    }

    placedBadges.push({
      left: bestX - hw,
      top: bestY - hh,
      right: bestX + hw,
      bottom: bestY + hh,
    });
    results.push({ key: item.key, x: bestX, y: bestY });
  }

  return results;
}
