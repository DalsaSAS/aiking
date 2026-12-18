import type { FontGrade, Route } from '@/types/climbing';
import { compareFontGrades, FONT_GRADES } from './font-grades';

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
}

export interface RouteFilterContext {
  searchQuery?: string;
  routeHoldIds?: Record<string, readonly string[]>;
  myDeviceId?: string;
  myDefaultSetterName?: string;
}

export const DEFAULT_ROUTE_FILTERS: RouteFiltersState = {
  minGrade: FONT_GRADES[0], // '4'
  maxGrade: FONT_GRADES[FONT_GRADES.length - 1], // '8C+'
  sortBy: 'recent',
  setters: [],
  holdIds: [],
  holdFilterMode: 'all',
  onlyNotCompleted: false,
  onlyFavorites: false,
  onlyCompleted: false,
  onlyCreatedByMe: false,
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
  const normalizedDefaultSetter =
    context.myDefaultSetterName?.trim().toLowerCase() ?? '';

  const filtered = routes.filter((route) => {
    const primaryInRange = isGradeWithinRange(
      route.gradeFont,
      lowGrade,
      highGrade
    );
    const secondaryInRange = route.secondaryGradeFont
      ? isGradeWithinRange(route.secondaryGradeFont, lowGrade, highGrade)
      : false;

    if (!primaryInRange && !secondaryInRange) {
      return false;
    }

    if (hasSetterFilter && normalizedSetters) {
      const routeSetter = route.setterName?.trim().toLowerCase() ?? '';
      if (!routeSetter || !normalizedSetters.has(routeSetter)) {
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
      const matchesDevice = Boolean(
        context.myDeviceId &&
          route.ownerDeviceId &&
          route.ownerDeviceId === context.myDeviceId
      );
      const matchesLegacySetter = Boolean(
        !route.ownerDeviceId &&
          normalizedDefaultSetter &&
          route.setterName?.trim().toLowerCase() === normalizedDefaultSetter
      );
      if (!matchesDevice && !matchesLegacySetter) {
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
    if (filters.sortBy === 'easiest') {
      const gradeDiff = compareFontGrades(a.gradeFont, b.gradeFont);
      if (gradeDiff !== 0) {
        return gradeDiff;
      }
      return b.createdAt.localeCompare(a.createdAt);
    }

    if (filters.sortBy === 'hardest') {
      const gradeDiff = compareFontGrades(b.gradeFont, a.gradeFont);
      if (gradeDiff !== 0) {
        return gradeDiff;
      }
      return b.createdAt.localeCompare(a.createdAt);
    }

    return b.createdAt.localeCompare(a.createdAt);
  });
}
