import { describe, expect, it } from '@jest/globals';
import type { Route } from '@/types/climbing';
import {
  applyRouteFilters,
  countActiveRouteFilters,
  DEFAULT_ROUTE_FILTERS,
  type RouteFiltersState,
} from './route-filters';

const SAMPLE_ROUTES: Route[] = [
  {
    id: 'r1',
    type: 'boulder',
    name: 'Spigolo Rosso',
    gradeFont: '6A',
    footRule: 'obligated',
    setterName: 'Lorenzo',
    notes: 'Tallone iniziale tecnico',
    createdAt: '2026-01-01T10:00:00.000Z',
    ownerDeviceId: 'dev-me',
    isCompleted: true,
    isFavorite: true,
  },
  {
    id: 'r2',
    type: 'boulder',
    name: 'Placchetta Blu',
    gradeFont: '6B+',
    footRule: 'obligated',
    setterName: 'Marco',
    notes: 'Equilibrio su svasi',
    createdAt: '2026-01-03T10:00:00.000Z',
    ownerDeviceId: 'dev-other',
    isCompleted: false,
    isFavorite: false,
  },
  {
    id: 'r3',
    type: 'giro',
    name: 'Doppio Top',
    gradeFont: '6C',
    secondaryGradeFont: '7B',
    footRule: 'free',
    setterName: '  lorenzo ',
    notes: 'Variante alta molto dura',
    createdAt: '2026-01-02T10:00:00.000Z',
    isCompleted: false,
    isFavorite: true,
  },
  {
    id: 'r4',
    type: 'boulder',
    name: 'Tetto Nero',
    gradeFont: '6A',
    footRule: 'marked_only',
    setterName: 'Anna',
    createdAt: '2026-01-05T10:00:00.000Z',
    ownerDeviceId: 'dev-other',
    isCompleted: true,
    isFavorite: false,
  },
  {
    id: 'r5',
    type: 'boulder',
    name: 'Lancio Finale',
    gradeFont: '7C',
    footRule: 'obligated',
    setterName: 'Lorenzo',
    createdAt: '2026-01-04T10:00:00.000Z',
    ownerDeviceId: 'dev-other',
    isCompleted: false,
    isFavorite: false,
  },
];

const ROUTE_HOLD_IDS: Record<string, readonly string[]> = {
  r1: ['h1', 'h2', 'h3'],
  r2: ['h2', 'h4'],
  r3: ['h1', 'h4', 'h5'],
  r4: ['h6'],
  r5: [],
};

function createFilters(
  overrides: Partial<RouteFiltersState> = {}
): RouteFiltersState {
  return {
    ...DEFAULT_ROUTE_FILTERS,
    ...overrides,
  };
}

describe('route-filters', () => {
  describe('DEFAULT_ROUTE_FILTERS', () => {
    it('uses full Font grade range and neutral defaults', () => {
      expect(DEFAULT_ROUTE_FILTERS).toEqual({
        minGrade: '4',
        maxGrade: '8C+',
        sortBy: 'recent',
        setters: [],
        holdIds: [],
        holdFilterMode: 'all',
        onlyNotCompleted: false,
        onlyFavorites: false,
        onlyCompleted: false,
        onlyCreatedByMe: false,
        onlyProjects: false,
      });
    });
  });

  describe('countActiveRouteFilters', () => {
    it('returns 0 for default filters', () => {
      expect(countActiveRouteFilters(DEFAULT_ROUTE_FILTERS)).toBe(0);
    });

    it('counts grade range change once whether min, max, or both changed', () => {
      expect(countActiveRouteFilters(createFilters({ minGrade: '6A' }))).toBe(1);
      expect(countActiveRouteFilters(createFilters({ maxGrade: '7A' }))).toBe(1);
      expect(
        countActiveRouteFilters(createFilters({ minGrade: '6A', maxGrade: '7A' }))
      ).toBe(1);
    });

    it('counts each active filter category independently', () => {
      expect(countActiveRouteFilters(createFilters({ sortBy: 'easiest' }))).toBe(1);
      expect(countActiveRouteFilters(createFilters({ sortBy: 'hardest' }))).toBe(1);
      expect(countActiveRouteFilters(createFilters({ setters: ['Lorenzo', 'Marco'] }))).toBe(1);
      expect(countActiveRouteFilters(createFilters({ holdIds: ['h1', 'h2'] }))).toBe(1);
      expect(countActiveRouteFilters(createFilters({ holdFilterMode: 'any' }))).toBe(0);
      expect(countActiveRouteFilters(createFilters({ onlyNotCompleted: true }))).toBe(1);
      expect(countActiveRouteFilters(createFilters({ onlyFavorites: true }))).toBe(1);
      expect(countActiveRouteFilters(createFilters({ onlyCompleted: true }))).toBe(1);
      expect(countActiveRouteFilters(createFilters({ onlyCreatedByMe: true }))).toBe(1);
      expect(countActiveRouteFilters(createFilters({ onlyProjects: true }))).toBe(1);

      expect(
        countActiveRouteFilters(
          createFilters({
            minGrade: '6A',
            maxGrade: '7B',
            sortBy: 'hardest',
            setters: ['Lorenzo'],
            holdIds: ['h1'],
            holdFilterMode: 'any',
            onlyNotCompleted: true,
            onlyFavorites: true,
            onlyCompleted: true,
            onlyCreatedByMe: true,
            onlyProjects: true,
          })
        )
      ).toBe(9);
    });
  });

  describe('grade range filtering', () => {
    it('filters by primary grade inclusively', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ minGrade: '6B', maxGrade: '6C+' })
      );
      expect(result.map((r) => r.id)).toEqual(['r2', 'r3']);
    });

    it('matches dual-top routes when either primary or secondary grade is in range', () => {
      const onlySecondaryMatches = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ minGrade: '7A', maxGrade: '7B+' })
      );
      expect(onlySecondaryMatches.map((r) => r.id)).toEqual(['r3']);

      const onlyPrimaryMatches = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ minGrade: '6C', maxGrade: '6C+' })
      );
      expect(onlyPrimaryMatches.map((r) => r.id)).toEqual(['r3']);
    });

    it('normalizes reversed minGrade and maxGrade defensively', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ minGrade: '7B+', maxGrade: '7A' })
      );
      expect(result.map((r) => r.id)).toEqual(['r3']);
    });
  });

  describe('sorting and immutability', () => {
    it('sorts by recent (newest createdAt first) without mutating input', () => {
      const originalOrder = SAMPLE_ROUTES.map((r) => r.id);
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ sortBy: 'recent' })
      );

      expect(result.map((r) => r.id)).toEqual(['r4', 'r5', 'r2', 'r3', 'r1']);
      expect(SAMPLE_ROUTES.map((r) => r.id)).toEqual(originalOrder);
      expect(result).not.toBe(SAMPLE_ROUTES);
    });

    it('sorts by easiest with newest createdAt tie-breaker', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ sortBy: 'easiest' })
      );
      // r4 and r1 are both 6A; r4 is newer (Jan 5 vs Jan 1)
      expect(result.map((r) => r.id)).toEqual(['r4', 'r1', 'r2', 'r3', 'r5']);
    });

    it('sorts by hardest with newest createdAt tie-breaker', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ sortBy: 'hardest' })
      );
      expect(result.map((r) => r.id)).toEqual(['r5', 'r3', 'r2', 'r4', 'r1']);
    });
  });

  describe('setter filtering', () => {
    it('matches multiple setters case-insensitively and ignoring surrounding whitespace', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ setters: ['  LORENZO ', 'anna'] })
      );
      expect(result.map((r) => r.id)).toEqual(['r4', 'r5', 'r3', 'r1']);
    });

    it('excludes routes without setterName when setter filter is active', () => {
      const routesWithUnnamed: Route[] = [
        ...SAMPLE_ROUTES,
        {
          id: 'r6',
          type: 'boulder',
          name: 'Senza Tracciatore',
          gradeFont: '6A',
          footRule: 'obligated',
          createdAt: '2026-01-06T10:00:00.000Z',
        },
      ];

      const result = applyRouteFilters(
        routesWithUnnamed,
        createFilters({ setters: ['Marco'] })
      );
      expect(result.map((r) => r.id)).toEqual(['r2']);
    });
  });

  describe('hold filtering', () => {
    it('requires all selected holds in "all" (AND) mode', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ holdIds: ['h1', 'h4'], holdFilterMode: 'all' }),
        { routeHoldIds: ROUTE_HOLD_IDS }
      );
      expect(result.map((r) => r.id)).toEqual(['r3']);
    });

    it('requires at least one selected hold in "any" (OR) mode', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ holdIds: ['h3', 'h6'], holdFilterMode: 'any' }),
        { routeHoldIds: ROUTE_HOLD_IDS }
      );
      expect(result.map((r) => r.id)).toEqual(['r4', 'r1']);
    });

    it('returns empty when hold filter is active and routeHoldIds is missing', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ holdIds: ['h1'], holdFilterMode: 'any' })
      );
      expect(result).toEqual([]);
    });
  });

  describe('boolean toggle filters', () => {
    it('filters by onlyNotCompleted', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ onlyNotCompleted: true })
      );
      expect(result.map((r) => r.id)).toEqual(['r5', 'r2', 'r3']);
    });

    it('filters by onlyCompleted', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ onlyCompleted: true })
      );
      expect(result.map((r) => r.id)).toEqual(['r4', 'r1']);
    });

    it('returns empty when both onlyCompleted and onlyNotCompleted are active', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ onlyCompleted: true, onlyNotCompleted: true })
      );
      expect(result).toEqual([]);
    });

    it('filters by onlyFavorites', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ onlyFavorites: true })
      );
      expect(result.map((r) => r.id)).toEqual(['r3', 'r1']);
    });

    it('filters by onlyCreatedByMe strictly using logged-in setter tag (case/whitespace insensitive)', () => {
      // r1 ('Lorenzo', dev-me), r3 ('  lorenzo '), and r5 ('Lorenzo', dev-other) all match ' Lorenzo '
      const lorenzoResult = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ onlyCreatedByMe: true }),
        {
          myDeviceId: 'dev-me',
          myDefaultSetterName: ' Lorenzo ',
        }
      );
      expect(lorenzoResult.map((r) => r.id)).toEqual(['r5', 'r3', 'r1']);

      // When logged in as 'Marco' on dev-me, r1 (dev-me, setter Lorenzo) must NOT match; only r2 (setter Marco) matches!
      const marcoResult = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ onlyCreatedByMe: true }),
        {
          myDeviceId: 'dev-me',
          myDefaultSetterName: 'Marco',
        }
      );
      expect(marcoResult.map((r) => r.id)).toEqual(['r2']);
    });

    it('returns empty for onlyCreatedByMe when defaultSetterName is omitted even if myDeviceId matches', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ onlyCreatedByMe: true }),
        { myDeviceId: 'dev-me' }
      );
      expect(result).toEqual([]);
    });

    it('matches all routes with matching setterName when myDeviceId is omitted', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ onlyCreatedByMe: true }),
        { myDefaultSetterName: 'lorenzo' }
      );
      expect(result.map((r) => r.id)).toEqual(['r5', 'r3', 'r1']);
    });

    it('returns empty for onlyCreatedByMe when no identity context is provided', () => {
      const result = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({ onlyCreatedByMe: true })
      );
      expect(result).toEqual([]);
    });

    it('matches multi-setter routes in both setters filter and onlyCreatedByMe', () => {
      const multiRoutes: Route[] = [
        {
          ...SAMPLE_ROUTES[0],
          id: 'multi-1',
          setterName: 'Lorenzo, Marco',
        },
        {
          ...SAMPLE_ROUTES[1],
          id: 'single-1',
          setterName: 'Anna',
        },
      ];

      expect(
        applyRouteFilters(
          multiRoutes,
          createFilters({ setters: ['Marco'] })
        ).map((r) => r.id)
      ).toEqual(['multi-1']);

      expect(
        applyRouteFilters(
          multiRoutes,
          createFilters({ onlyCreatedByMe: true }),
          { myDefaultSetterName: 'marco' }
        ).map((r) => r.id)
      ).toEqual(['multi-1']);
    });
  });

  describe('searchQuery filtering', () => {
    it('matches case-insensitively across name, notes, and setterName', () => {
      expect(
        applyRouteFilters(SAMPLE_ROUTES, DEFAULT_ROUTE_FILTERS, {
          searchQuery: '  placchetta ',
        }).map((r) => r.id)
      ).toEqual(['r2']);

      expect(
        applyRouteFilters(SAMPLE_ROUTES, DEFAULT_ROUTE_FILTERS, {
          searchQuery: 'TALLONE',
        }).map((r) => r.id)
      ).toEqual(['r1']);

      expect(
        applyRouteFilters(SAMPLE_ROUTES, DEFAULT_ROUTE_FILTERS, {
          searchQuery: 'anna',
        }).map((r) => r.id)
      ).toEqual(['r4']);
    });

    it('ignores blank search queries and composes with other filters', () => {
      expect(
        applyRouteFilters(SAMPLE_ROUTES, DEFAULT_ROUTE_FILTERS, {
          searchQuery: '   ',
        })
      ).toHaveLength(5);

      const combined = applyRouteFilters(
        SAMPLE_ROUTES,
        createFilters({
          minGrade: '6A',
          maxGrade: '7B',
          onlyFavorites: true,
          holdIds: ['h1'],
          holdFilterMode: 'all',
          sortBy: 'easiest',
        }),
        {
          routeHoldIds: ROUTE_HOLD_IDS,
          searchQuery: 'lorenzo',
        }
      );
      expect(combined.map((r) => r.id)).toEqual(['r1', 'r3']);
    });
  });

  describe('project ("?") grade filtering and sorting', () => {
    const ROUTES_WITH_PROJECTS: Route[] = [
      ...SAMPLE_ROUTES,
      {
        id: 'p1',
        type: 'boulder',
        name: 'Progetto Vecchio',
        gradeFont: '?',
        footRule: 'obligated',
        setterName: 'Lorenzo',
        createdAt: '2026-01-06T10:00:00.000Z',
      },
      {
        id: 'p2',
        type: 'boulder',
        name: 'Progetto Nuovo',
        gradeFont: '?',
        footRule: 'obligated',
        setterName: 'Marco',
        createdAt: '2026-01-08T10:00:00.000Z',
      },
      {
        id: 'p3',
        type: 'giro',
        name: 'Progetto Doppio 6C-?',
        gradeFont: '6C',
        secondaryGradeFont: '?',
        footRule: 'free',
        setterName: 'Lorenzo',
        createdAt: '2026-01-07T10:00:00.000Z',
      },
      {
        id: 'p4',
        type: 'giro',
        name: 'Progetto Doppio 7A-?',
        gradeFont: '7A',
        secondaryGradeFont: '?',
        footRule: 'free',
        setterName: 'Anna',
        createdAt: '2026-01-09T10:00:00.000Z',
      },
    ];

    it('includes "?" projects when default full range (4..8C+) is active and onlyProjects is false', () => {
      const result = applyRouteFilters(ROUTES_WITH_PROJECTS, DEFAULT_ROUTE_FILTERS);
      expect(result.map((r) => r.id)).toEqual([
        'p4',
        'p2',
        'p3',
        'p1',
        'r4',
        'r5',
        'r2',
        'r3',
        'r1',
      ]);
    });

    it('filters only project routes (including dual-top with "?") when onlyProjects is true, ignoring numeric grade range', () => {
      const result = applyRouteFilters(
        ROUTES_WITH_PROJECTS,
        createFilters({
          minGrade: '6A',
          maxGrade: '6B',
          onlyProjects: true,
        })
      );
      expect(result.map((r) => r.id)).toEqual(['p4', 'p2', 'p3', 'p1']);
    });

    it('excludes pure "?" routes on a narrowed numeric range while keeping graded-plus-"?" routes whose graded top is in range', () => {
      const result = applyRouteFilters(
        ROUTES_WITH_PROJECTS,
        createFilters({
          minGrade: '6A',
          maxGrade: '7A',
          onlyProjects: false,
        })
      );
      expect(result.map((r) => r.id)).toEqual([
        'p4',
        'p3',
        'r4',
        'r2',
        'r3',
        'r1',
      ]);
      expect(result.map((r) => r.id)).not.toContain('p1');
      expect(result.map((r) => r.id)).not.toContain('p2');
    });

    it('sorts pure "?" routes at the very bottom for both easiest and hardest, tie-breaking by newest createdAt', () => {
      const easiest = applyRouteFilters(
        ROUTES_WITH_PROJECTS,
        createFilters({ sortBy: 'easiest' })
      );
      expect(easiest.map((r) => r.id)).toEqual([
        'r4',
        'r1',
        'r2',
        'p3',
        'r3',
        'p4',
        'r5',
        'p2',
        'p1',
      ]);

      const hardest = applyRouteFilters(
        ROUTES_WITH_PROJECTS,
        createFilters({ sortBy: 'hardest' })
      );
      expect(hardest.map((r) => r.id)).toEqual([
        'r5',
        'p4',
        'p3',
        'r3',
        'r2',
        'r4',
        'r1',
        'p2',
        'p1',
      ]);
    });
  });
});
