import type { FontGrade, Route } from '@/types/climbing';
import {
  compareFontGrades,
  GRADED_FONT_GRADES,
  isProjectGrade,
  isRouteProject,
} from './font-grades';
import { routeHasSetter, routeMatchesAnySetter } from './setters';

export type RouteSortBy = 'recent' | 'easiest' | 'hardest';
export type HoldFilterMode = 'all' | 'any';

export interface RouteFiltersState {
  minGrade: FontGrade;
  maxGrade: FontGrade;
  sortBy: RouteSortBy;
  setters: string[];
  holdIds: string[];
  holdFilterMode: HoldFilterMode;
  onlyNotCompleted: boolean;
  onlyFavorites: boolean;
  onlyCompleted: boolean;
  onlyCreatedByMe: boolean;
  onlyProjects: boolean;
}

export interface RouteFilterContext {
  searchQuery?: string;
  routeHoldIds?: Record<string, readonly string[]>;
  myDeviceId?: string;
  myDefaultSetterName?: string;
}

export const DEFAULT_ROUTE_FILTERS: RouteFiltersState = {
  minGrade: GRADED_FONT_GRADES[0], // '4'
  maxGrade: GRADED_FONT_GRADES[GRADED_FONT_GRADES.length - 1], // '8C+'
  sortBy: 'recent',
  setters: [],
  holdIds: [],
  holdFilterMode: 'all',
  onlyNotCompleted: false,
  onlyFavorites: false,
  onlyCompleted: false,
  onlyCreatedByMe: false,
  onlyProjects: false,
};

function isGradeWithinRange(
  grade: FontGrade,
  lowGrade: FontGrade,
  highGrade: FontGrade
): boolean {
  return (
    compareFontGrades(grade, lowGrade) >= 0 &&
    compareFontGrades(grade, highGrade) <= 0
  );
}

export function isRouteCreatedBySetter(
  route: Pick<Route, 'setterName'>,
  myDefaultSetterName?: string | null
): boolean {
  return routeHasSetter(route.setterName, myDefaultSetterName);
}

export function countActiveRouteFilters(filters: RouteFiltersState): number {
  let count = 0;

  if (
    filters.minGrade !== DEFAULT_ROUTE_FILTERS.minGrade ||
    filters.maxGrade !== DEFAULT_ROUTE_FILTERS.maxGrade
  ) {
    count += 1;
  }
  if (filters.sortBy !== 'recent') {
    count += 1;
  }
  if (filters.setters.length > 0) {
    count += 1;
  }
  if (filters.holdIds.length > 0) {
    count += 1;
  }
  if (filters.onlyNotCompleted) {
    count += 1;
  }
  if (filters.onlyFavorites) {
    count += 1;
  }
  if (filters.onlyCompleted) {
    count += 1;
  }
  if (filters.onlyCreatedByMe) {
    count += 1;
  }
  if (filters.onlyProjects) {
    count += 1;
  }

  return count;
}

export function applyRouteFilters<T extends Route>(
  routes: readonly T[],
  filters: RouteFiltersState,
  context: RouteFilterContext = {}
): T[] {
  const isReversed = compareFontGrades(filters.minGrade, filters.maxGrade) > 0;
  const lowGrade = isReversed ? filters.maxGrade : filters.minGrade;
  const highGrade = isReversed ? filters.minGrade : filters.maxGrade;
  const isFullNumericRange =
    lowGrade === GRADED_FONT_GRADES[0] &&
    highGrade === GRADED_FONT_GRADES[GRADED_FONT_GRADES.length - 1];

  const hasSetterFilter = filters.setters.length > 0;
  const normalizedSetters = hasSetterFilter
    ? new Set(
        filters.setters
          .map((setter) => setter.trim().toLowerCase())
          .filter((setter) => setter.length > 0)
      )
    : null;

  const hasHoldFilter = filters.holdIds.length > 0;
  const normalizedQuery = context.searchQuery?.trim().toLowerCase() ?? '';

  const filtered = routes.filter((route) => {
    if (filters.onlyProjects) {
      if (!isRouteProject(route)) {
        return false;
      }
    } else if (!isFullNumericRange) {
      const primaryInRange =
        !isProjectGrade(route.gradeFont) &&
        isGradeWithinRange(route.gradeFont, lowGrade, highGrade);
      const secondaryInRange = Boolean(
        route.secondaryGradeFont &&
          !isProjectGrade(route.secondaryGradeFont) &&
          isGradeWithinRange(route.secondaryGradeFont, lowGrade, highGrade)
      );

      if (!primaryInRange && !secondaryInRange) {
        return false;
      }
    }

    if (hasSetterFilter && normalizedSetters) {
      if (!routeMatchesAnySetter(route.setterName, normalizedSetters)) {
        return false;
      }
    }

    if (hasHoldFilter) {
      const usedHolds = new Set(context.routeHoldIds?.[route.id] ?? []);
      const holdsMatch =
        filters.holdFilterMode === 'any'
          ? filters.holdIds.some((id) => usedHolds.has(id))
          : filters.holdIds.every((id) => usedHolds.has(id));
      if (!holdsMatch) {
        return false;
      }
    }

    if (filters.onlyNotCompleted && route.isCompleted) {
      return false;
    }

    if (filters.onlyCompleted && !route.isCompleted) {
      return false;
    }

    if (filters.onlyFavorites && !route.isFavorite) {
      return false;
    }

    if (filters.onlyCreatedByMe) {
      if (!isRouteCreatedBySetter(route, context.myDefaultSetterName)) {
        return false;
      }
    }

    if (normalizedQuery) {
      const nameMatches = route.name.toLowerCase().includes(normalizedQuery);
      const notesMatches = route.notes
        ? route.notes.toLowerCase().includes(normalizedQuery)
        : false;
      const setterMatches = route.setterName
        ? route.setterName.toLowerCase().includes(normalizedQuery)
        : false;
      if (!nameMatches && !notesMatches && !setterMatches) {
        return false;
      }
    }

    return true;
  });

  return filtered.sort((a, b) => {
    if (filters.sortBy === 'easiest' || filters.sortBy === 'hardest') {
      const aIsProject = isProjectGrade(a.gradeFont);
      const bIsProject = isProjectGrade(b.gradeFont);

      if (aIsProject && bIsProject) {
        return b.createdAt.localeCompare(a.createdAt);
      }
      if (aIsProject) {
        return 1;
      }
      if (bIsProject) {
        return -1;
      }

      const gradeDiff =
        filters.sortBy === 'easiest'
          ? compareFontGrades(a.gradeFont, b.gradeFont)
          : compareFontGrades(b.gradeFont, a.gradeFont);
      if (gradeDiff !== 0) {
        return gradeDiff;
      }
      return b.createdAt.localeCompare(a.createdAt);
    }

    return b.createdAt.localeCompare(a.createdAt);
  });
}
