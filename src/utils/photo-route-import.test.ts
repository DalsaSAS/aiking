import { describe, expect, it } from '@jest/globals';
import { WALL_LEFT_ID, WALL_PRIMARY_ID, WALL_SECONDARY_ID } from '@/constants';
import type { Hold } from '@/types/climbing';
import {
  buildImportedRouteDraft,
  computeHomographyToUnitSquare,
  projectPointWithHomography,
} from '@/utils/photo-route-import';

const SAMPLE_HOLDS: Hold[] = [
  {
    id: 'hold-tl',
    wallId: WALL_PRIMARY_ID,
    shapeType: 'circle',
    geometry: { type: 'circle', cx: 0.2, cy: 0.2, r: 0.02 },
  },
  {
    id: 'hold-mid',
    wallId: WALL_PRIMARY_ID,
    shapeType: 'circle',
    geometry: { type: 'circle', cx: 0.5, cy: 0.5, r: 0.02 },
  },
  {
    id: 'hold-br',
    wallId: WALL_PRIMARY_ID,
    shapeType: 'circle',
    geometry: { type: 'circle', cx: 0.8, cy: 0.8, r: 0.02 },
  },
  {
    id: 'hold-right-wall',
    wallId: WALL_SECONDARY_ID,
    shapeType: 'circle',
    geometry: { type: 'circle', cx: 0.5, cy: 0.5, r: 0.03 },
  },
  {
    id: 'hold-left-wall',
    wallId: WALL_LEFT_ID,
    shapeType: 'circle',
    geometry: { type: 'circle', cx: 0.5, cy: 0.5, r: 0.03 },
  },
];

describe('photo-route-import', () => {
  it('computes homography for a 90-degree clockwise rotated sheet photo (like portrait A4 photos)', () => {
    // Wall topLeft is at top-right of portrait photo (x=900, y=100)
    // Wall topRight is at bottom-right (x=900, y=900)
    // Wall bottomRight is at bottom-left (x=100, y=900)
    // Wall bottomLeft is at top-left (x=100, y=100)
    const H = computeHomographyToUnitSquare({
      topLeft: { x: 900, y: 100 },
      topRight: { x: 900, y: 900 },
      bottomRight: { x: 100, y: 900 },
      bottomLeft: { x: 100, y: 100 },
    });
    expect(H).not.toBeNull();

    // Photo center (0.5, 0.5) should project to wall center (0.5, 0.5)
    const center = projectPointWithHomography(H!, { x: 0.5, y: 0.5 });
    expect(center?.x).toBeCloseTo(0.5, 4);
    expect(center?.y).toBeCloseTo(0.5, 4);

    // A point near wall top-left (u=0.2, v=0.2):
    // In this 90° CW photo: photo_x = 0.9 - 0.8*v = 0.74, photo_y = 0.1 + 0.8*u = 0.26
    const tl = projectPointWithHomography(H!, { x: 0.74, y: 0.26 });
    expect(tl?.x).toBeCloseTo(0.2, 4);
    expect(tl?.y).toBeCloseTo(0.2, 4);
  });

  it('snaps rotated detections onto WALL_PRIMARY_ID holds, splits double numbers, and parses metadata', () => {
    const draft = buildImportedRouteDraft(
      {
        routeName: 'MR. M COLPISCE ANCORA!!',
        gradeFont: '6c',
        notes: '15-16 gialla dietro spigolo',
        wallCorners: {
          topLeft: { x: 900, y: 100 },
          topRight: { x: 900, y: 900 },
          bottomRight: { x: 100, y: 900 },
          bottomLeft: { x: 100, y: 100 },
        },
        detectedHolds: [
          {
            // Maps to wall (0.2, 0.2) -> hold-tl
            box_2d: [250, 730, 270, 750],
            label: 'START SX',
            role: 'start',
          },
          {
            // Maps to wall (0.5, 0.5) -> hold-mid, double move 18-19
            box_2d: [490, 490, 510, 510],
            orders: [18, 19],
            label: '18-19',
          },
          {
            // Maps to wall (0.8, 0.8) -> hold-br, TOP
            // photo_x = 0.9 - 0.8*0.8 = 0.26, photo_y = 0.1 + 0.8*0.8 = 0.74
            box_2d: [730, 250, 750, 270],
            label: 'TOP',
            role: 'finish',
          },
        ],
      },
      SAMPLE_HOLDS,
      'giro'
    );

    expect(draft.name).toBe('MR. M COLPISCE ANCORA!!');
    expect(draft.gradeFont).toBe('6C');
    expect(draft.notes).toBe('15-16 gialla dietro spigolo');
    expect(draft.matchedHoldCount).toBe(3);
    expect(draft.unmatchedCount).toBe(0);
    expect(draft.steps).toHaveLength(4);
    expect(draft.steps[0].holdId).toBe('hold-tl');
    expect(draft.steps[0].role).toBe('start');
    expect(draft.steps[0].limb).toBe('hand_sx');
    expect(draft.steps[1].holdId).toBe('hold-mid');
    expect(draft.steps[1].stepOrder).toBe(18);
    expect(draft.steps[2].holdId).toBe('hold-mid');
    expect(draft.steps[2].stepOrder).toBe(19);
    expect(draft.steps[3].holdId).toBe('hold-br');
    expect(draft.steps[3].role).toBe('finish');
  });

  it('falls back to a freehand polygon when a detected hold is far from any mapped hold', () => {
    const draft = buildImportedRouteDraft(
      {
        detectedHolds: [
          {
            box_2d: [50, 50, 70, 70],
            orders: [1],
          },
        ],
      },
      SAMPLE_HOLDS,
      'boulder'
    );

    expect(draft.matchedHoldCount).toBe(0);
    expect(draft.unmatchedCount).toBe(1);
    expect(draft.steps).toHaveLength(1);
    expect(draft.steps[0].holdId).toBeNull();
    expect(draft.steps[0].freehandPath?.length).toBeGreaterThanOrEqual(8);
    expect(draft.steps[0].role).toBe('start');
  });
});
