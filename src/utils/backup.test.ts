import { describe, expect, it } from '@jest/globals';
import type { SingleRoutePayload, WallBackupPayload } from '@/types/climbing';
import {
  parseSingleRoute,
  parseWallBackup,
  serializeSingleRoute,
  serializeWallBackup,
} from './backup';

describe('backup', () => {
  it('round-trips a full wall backup payload', () => {
    const payload: WallBackupPayload = {
      version: 1,
      exportedAt: '2026-12-14T10:00:00.000Z',
      wall: {
        id: 1,
        name: 'Pannello Casa',
        imageWidth: 1080,
        imageHeight: 1440,
        updatedAt: '2026-12-14T09:00:00.000Z',
        imageBase64: 'ZmFrZQ==',
        imageExtension: '.jpg',
      },
      holds: [
        {
          id: 'h1',
          wallId: 1,
          shapeType: 'circle',
          geometry: { type: 'circle', cx: 0.25, cy: 0.5, r: 0.04 },
          label: 'Svaso',
        },
        {
          id: 'h2',
          wallId: 1,
          shapeType: 'polygon',
          geometry: {
            type: 'polygon',
            points: [
              { x: 0.5, y: 0.1 },
              { x: 0.6, y: 0.1 },
              { x: 0.55, y: 0.2 },
            ],
          },
        },
      ],
      routes: [
        {
          id: 'r1',
          type: 'boulder',
          name: 'Blocco Test',
          gradeFont: '6C',
          footRule: 'obligated',
          setterName: 'Lorenzo',
          notes: 'Tallone su h1',
          createdAt: '2026-12-14T09:30:00.000Z',
          steps: [
            {
              id: 's2',
              routeId: 'r1',
              stepOrder: 2,
              holdId: 'h2',
              freehandPath: null,
              role: 'finish',
              limb: 'any',
              matchRule: 'match',
            },
            {
              id: 's1',
              routeId: 'r1',
              stepOrder: 1,
              holdId: 'h1',
              freehandPath: null,
              role: 'start',
              limb: 'hand_dx',
              matchRule: 'free',
              note: 'Partenza bassa',
            },
          ],
        },
      ],
    };

    const json = serializeWallBackup(payload);
    const parsed = parseWallBackup(json);

    expect(parsed.version).toBe(1);
    expect(parsed.wall?.name).toBe('Pannello Casa');
    expect(parsed.holds).toHaveLength(2);
    expect(parsed.routes[0].setterName).toBe('Lorenzo');
    expect(parsed.routes[0].steps.map((s) => s.stepOrder)).toEqual([1, 2]);
  });

  it('parses an empty seed backup payload', () => {
    const emptyJson = JSON.stringify({
      version: 1,
      wall: null,
      holds: [],
      routes: [],
    });

    const parsed = parseWallBackup(emptyJson);
    expect(parsed).toEqual({
      version: 1,
      wall: null,
      holds: [],
      routes: [],
    });
  });

  it('rejects invalid wall backup payloads', () => {
    expect(() => parseWallBackup('{not json')).toThrow();
    expect(() =>
      parseWallBackup(JSON.stringify({ version: 2, wall: null, holds: [], routes: [] }))
    ).toThrow();
    expect(() =>
      parseWallBackup(
        JSON.stringify({
          version: 1,
          wall: null,
          holds: [
            {
              id: 'h1',
              wallId: 1,
              shapeType: 'circle',
              geometry: { type: 'circle', cx: 0.5, cy: 0.5, r: 0.1 },
            },
          ],
          routes: [],
        })
      )
    ).toThrow();
  });

  it('round-trips a single route payload and validates fields', () => {
    const payload: SingleRoutePayload = {
      version: 1,
      route: {
        id: 'r-giro',
        type: 'giro',
        name: 'Giro Lungo',
        gradeFont: '7A',
        secondaryGradeFont: '7B',
        footRule: 'free',
        createdAt: '2026-12-14T10:00:00.000Z',
        steps: [
          {
            id: 's1',
            routeId: 'r-giro',
            stepOrder: 1,
            holdId: null,
            freehandPath: [
              { x: 0.1, y: 0.8 },
              { x: 0.2, y: 0.7 },
            ],
            role: 'kneebar',
            limb: 'any',
            matchRule: 'free',
          },
          {
            id: 's2',
            routeId: 'r-giro',
            stepOrder: 2,
            holdId: null,
            freehandPath: [
              { x: 0.4, y: 0.2 },
              { x: 0.5, y: 0.2 },
            ],
            role: 'finish',
            topGrade: '7B',
            limb: 'any',
            matchRule: 'free',
          },
        ],
      },
    };

    const json = serializeSingleRoute(payload);
    const parsed = parseSingleRoute(json);

    expect(parsed.route.gradeFont).toBe('7A');
    expect(parsed.route.secondaryGradeFont).toBe('7B');
    expect(parsed.route.steps[0].role).toBe('kneebar');
    expect(parsed.route.steps[0].freehandPath).toHaveLength(2);
    expect(parsed.route.steps[1].topGrade).toBe('7B');

    expect(() =>
      parseSingleRoute(
        JSON.stringify({
          version: 1,
          route: { ...payload.route, gradeFont: 'invalid' },
        })
      )
    ).toThrow();
  });

  it('round-trips isCompleted and isFavorite and stays compatible with legacy backups', () => {
    const fullPayload: WallBackupPayload = {
      version: 1,
      wall: null,
      holds: [],
      routes: [
        {
          id: 'r-flags',
          type: 'boulder',
          name: 'Blocco Chiuso',
          gradeFont: '7A',
          footRule: 'free',
          createdAt: '2026-12-17T10:00:00.000Z',
          isCompleted: true,
          isFavorite: false,
          steps: [],
        },
      ],
    };

    const parsedFull = parseWallBackup(serializeWallBackup(fullPayload));
    expect(parsedFull.routes[0].isCompleted).toBe(true);
    expect(parsedFull.routes[0].isFavorite).toBe(false);

    const singlePayload: SingleRoutePayload = {
      version: 1,
      route: {
        id: 'r-fav',
        type: 'giro',
        name: 'Giro Preferito',
        gradeFont: '6B+',
        footRule: 'obligated',
        createdAt: '2026-12-17T10:30:00.000Z',
        isCompleted: false,
        isFavorite: true,
        steps: [],
      },
    };

    const parsedSingle = parseSingleRoute(serializeSingleRoute(singlePayload));
    expect(parsedSingle.route.isCompleted).toBe(false);
    expect(parsedSingle.route.isFavorite).toBe(true);

    const legacyJson = JSON.stringify({
      version: 1,
      wall: null,
      holds: [],
      routes: [
        {
          id: 'r-legacy',
          type: 'boulder',
          name: 'Blocco Legacy',
          gradeFont: '6A',
          footRule: 'marked_only',
          createdAt: '2025-01-01T00:00:00.000Z',
          steps: [],
        },
      ],
    });

    const parsedLegacy = parseWallBackup(legacyJson);
    expect(parsedLegacy.routes[0].id).toBe('r-legacy');
    expect(parsedLegacy.routes[0].isCompleted).toBeUndefined();
    expect(parsedLegacy.routes[0].isFavorite).toBeUndefined();
  });

  it('validates the bundled wall-seed.json asset', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const seed = require('../../assets/seed/wall-seed.json');
    const parsed = parseWallBackup(JSON.stringify(seed));

    expect(parsed.wall).not.toBeNull();
    expect(parsed.wall?.imageBase64?.length).toBeGreaterThan(1000);
    expect(parsed.secondaryWall).toBeDefined();
    expect(parsed.secondaryWall?.imageBase64?.length).toBeGreaterThan(1000);
    expect(parsed.leftWall).toBeDefined();
    expect(parsed.leftWall?.imageBase64?.length).toBeGreaterThan(1000);
    expect(parsed.holds.length).toBe(662);
    expect(parsed.routes.length).toBe(12);
  });
});
