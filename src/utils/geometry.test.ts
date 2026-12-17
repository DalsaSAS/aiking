import { describe, expect, it } from '@jest/globals';
import type { Hold, NormalizedPoint, RouteStep } from '@/types/climbing';
import {
  clamp01,
  computeWallHoldScale,
  denormalizePoint,
  findHoldAtPoint,
  freehandPointsToSvgPath,
  geometryToSvgPath,
  getGeometryCentroid,
  groupStepsByHoldId,
  isPointInCircle,
  isPointInPolygon,
  layoutHoldBadges,
  normalizePoint,
  simplifyPolygonRDP,
} from './geometry';

describe('geometry', () => {
  it('clamps, normalizes, and denormalizes points', () => {
    expect(clamp01(-0.5)).toBe(0);
    expect(clamp01(0.42)).toBe(0.42);
    expect(clamp01(1.8)).toBe(1);
    expect(clamp01(Number.NaN)).toBe(0);

    expect(normalizePoint({ x: 250, y: 500 }, 1000, 2000)).toEqual({ x: 0.25, y: 0.25 });
    expect(normalizePoint({ x: -10, y: 3000 }, 1000, 2000)).toEqual({ x: 0, y: 1 });
    expect(normalizePoint({ x: 100, y: 100 }, 0, 1000)).toEqual({ x: 0, y: 0 });

    expect(denormalizePoint({ x: 0.25, y: 0.5 }, 1000, 800)).toEqual({ x: 250, y: 400 });
  });

  it('simplifies polygons with Ramer-Douglas-Peucker', () => {
    const collinear: NormalizedPoint[] = [
      { x: 0, y: 0 },
      { x: 0.25, y: 0.001 },
      { x: 0.5, y: 0.002 },
      { x: 0.75, y: 0.001 },
      { x: 1, y: 0 },
    ];
    expect(simplifyPolygonRDP(collinear, 0.01)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ]);

    const corner: NormalizedPoint[] = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.5 },
      { x: 1, y: 0 },
    ];
    expect(simplifyPolygonRDP(corner, 0.01)).toEqual(corner);
  });

  it('performs hit testing for circles, polygons, and overlapping holds', () => {
    const circleHold: Hold = {
      id: 'h-big',
      wallId: 1,
      shapeType: 'circle',
      geometry: { type: 'circle', cx: 0.5, cy: 0.5, r: 0.2 },
    };
    const polyHold: Hold = {
      id: 'h-small',
      wallId: 1,
      shapeType: 'polygon',
      geometry: {
        type: 'polygon',
        points: [
          { x: 0.45, y: 0.45 },
          { x: 0.55, y: 0.45 },
          { x: 0.55, y: 0.55 },
          { x: 0.45, y: 0.55 },
        ],
      },
    };

    expect(isPointInCircle({ x: 0.5, y: 0.5 }, circleHold.geometry as any)).toBe(true);
    expect(isPointInCircle({ x: 0.9, y: 0.9 }, circleHold.geometry as any)).toBe(false);
    expect(isPointInPolygon({ x: 0.5, y: 0.5 }, polyHold.geometry as any)).toBe(true);
    expect(isPointInPolygon({ x: 0.2, y: 0.2 }, polyHold.geometry as any)).toBe(false);

    // Inside both: smaller hold wins
    expect(findHoldAtPoint({ x: 0.5, y: 0.5 }, [circleHold, polyHold])?.id).toBe('h-small');
    // Inside only circle
    expect(findHoldAtPoint({ x: 0.65, y: 0.5 }, [circleHold, polyHold])?.id).toBe('h-big');
    // Outside both
    expect(findHoldAtPoint({ x: 0.1, y: 0.1 }, [circleHold, polyHold])).toBeNull();
  });

  it('computes geometry centroids accurately', () => {
    expect(getGeometryCentroid({ type: 'circle', cx: 0.3, cy: 0.7, r: 0.05 })).toEqual({
      x: 0.3,
      y: 0.7,
    });

    const squareCentroid = getGeometryCentroid({
      type: 'polygon',
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.4, y: 0.2 },
        { x: 0.4, y: 0.4 },
        { x: 0.2, y: 0.4 },
      ],
    });
    expect(squareCentroid.x).toBeCloseTo(0.3, 6);
    expect(squareCentroid.y).toBeCloseTo(0.3, 6);
  });

  it('groups route steps by holdId sorted by stepOrder and skips freehand steps', () => {
    const steps: RouteStep[] = [
      {
        id: 's3',
        routeId: 'r1',
        stepOrder: 14,
        holdId: 'h1',
        freehandPath: null,
        role: 'hand',
        limb: 'hand_sx',
        matchRule: 'free',
      },
      {
        id: 's2',
        routeId: 'r1',
        stepOrder: 5,
        holdId: null,
        freehandPath: [
          { x: 0.1, y: 0.1 },
          { x: 0.2, y: 0.2 },
        ],
        role: 'foot_only',
        limb: 'foot_dx',
        matchRule: 'free',
      },
      {
        id: 's1',
        routeId: 'r1',
        stepOrder: 3,
        holdId: 'h1',
        freehandPath: null,
        role: 'start',
        limb: 'hand_dx',
        matchRule: 'match',
      },
    ];

    const grouped = groupStepsByHoldId(steps);
    expect(Object.keys(grouped)).toEqual(['h1']);
    expect(grouped.h1.map((s) => s.stepOrder)).toEqual([3, 14]);
  });

  it('generates SVG paths for circles, polygons, and freehand strokes', () => {
    const circlePath = geometryToSvgPath(
      { type: 'circle', cx: 0.5, cy: 0.5, r: 0.1 },
      100,
      200
    );
    expect(circlePath).toBe('M 40 100 A 10 20 0 1 0 60 100 A 10 20 0 1 0 40 100 Z');

    const polyPath = geometryToSvgPath(
      {
        type: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 0.5, y: 1 },
        ],
      },
      100,
      200
    );
    expect(polyPath).toBe('M 0 0 L 100 0 L 50 200 Z');

    const freehandPath = freehandPointsToSvgPath(
      [
        { x: 0.1, y: 0.2 },
        { x: 0.3, y: 0.4 },
      ],
      100,
      100
    );
    expect(freehandPath).toBe('M 10 20 L 30 40');
    expect(freehandPointsToSvgPath([], 100, 100)).toBe('');
  });

  it('computes adaptive wall hold scale for empty and dense walls', () => {
    const emptyScale = computeWallHoldScale([]);
    expect(emptyScale.radiusPresets).toHaveLength(4);
    expect(emptyScale.strokeFactor).toBe(1);

    const smallHolds: Hold[] = Array.from({ length: 20 }, (_, i) => ({
      id: `h-${i}`,
      wallId: 1,
      shapeType: 'circle',
      geometry: {
        type: 'circle',
        cx: 0.5,
        cy: 0.5,
        r: 0.005 + i * 0.0005,
      },
    }));

    const denseScale = computeWallHoldScale(smallHolds);
    expect(denseScale.minCircleRadius).toBeLessThan(0.01);
    expect(denseScale.defaultCircleRadius).toBeLessThan(0.02);
    expect(denseScale.lassoEpsilon).toBeLessThanOrEqual(0.0035);
    expect(denseScale.strokeFactor).toBeLessThan(0.75);
    expect(denseScale.radiusPresets[0]).toBeLessThan(denseScale.radiusPresets[1]);
    expect(denseScale.radiusPresets[1]).toBeLessThan(denseScale.radiusPresets[2]);
    expect(denseScale.radiusPresets[2]).toBeLessThan(denseScale.radiusPresets[3]);
  });

  it('orders numbered steps before unnumbered (0) steps in groupStepsByHoldId', () => {
    const steps: RouteStep[] = [
      {
        id: 's-unnumbered',
        routeId: 'r1',
        stepOrder: 0,
        holdId: 'h1',
        freehandPath: null,
        role: 'foot_only',
        limb: 'any',
        matchRule: 'free',
      },
      {
        id: 's-two',
        routeId: 'r1',
        stepOrder: 2,
        holdId: 'h1',
        freehandPath: null,
        role: 'hand',
        limb: 'hand_dx',
        matchRule: 'free',
      },
    ];

    const grouped = groupStepsByHoldId(steps);
    expect(grouped.h1.map((s) => s.stepOrder)).toEqual([2, 0]);
  });

  it('places badges without overlapping neighboring holds or other badges', () => {
    const holdA = { left: 100, top: 100, right: 120, bottom: 120 };
    const holdAboveA = { left: 95, top: 75, right: 125, bottom: 95 };
    const holdB = { left: 124, top: 100, right: 144, bottom: 120 };

    const layout = layoutHoldBadges(
      [
        { key: 'a', anchorBounds: holdA, width: 22, height: 10 },
        { key: 'b', anchorBounds: holdB, width: 22, height: 10 },
      ],
      [holdA, holdAboveA, holdB],
      300,
      300
    );

    expect(layout).toHaveLength(2);
    const [posA, posB] = layout;
    const rectA = {
      left: posA.x - 11,
      top: posA.y - 5,
      right: posA.x + 11,
      bottom: posA.y + 5,
    };
    const rectB = {
      left: posB.x - 11,
      top: posB.y - 5,
      right: posB.x + 11,
      bottom: posB.y + 5,
    };

    // Badge A should avoid holdAboveA (which occupies y=75..95 directly above holdA)
    const overlapsAbove =
      Math.min(rectA.right, holdAboveA.right) > Math.max(rectA.left, holdAboveA.left) &&
      Math.min(rectA.bottom, holdAboveA.bottom) > Math.max(rectA.top, holdAboveA.top);
    expect(overlapsAbove).toBe(false);

    // Badge A and Badge B should not overlap each other
    const badgesOverlap =
      Math.min(rectA.right, rectB.right) > Math.max(rectA.left, rectB.left) &&
      Math.min(rectA.bottom, rectB.bottom) > Math.max(rectA.top, rectB.top);
    expect(badgesOverlap).toBe(false);

    // Even in crowded clusters, badges stay tightly anchored near their holds
    const packedHold = { left: 50, top: 50, right: 64, bottom: 64 };
    const surrounding = [
      packedHold,
      { left: 45, top: 30, right: 70, bottom: 48 },
      { left: 45, top: 66, right: 70, bottom: 84 },
      { left: 30, top: 45, right: 48, bottom: 70 },
      { left: 66, top: 45, right: 84, bottom: 70 },
    ];
    const [packedPos] = layoutHoldBadges(
      [{ key: 'p', anchorBounds: packedHold, width: 16, height: 8 }],
      surrounding,
      200,
      200
    );
    expect(Math.hypot(packedPos.x - 57, packedPos.y - 57)).toBeLessThanOrEqual(26);
  });
});
