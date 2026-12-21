import type { FontGrade, Route } from '@/types/climbing';
import { routeHasSetter } from './setters';

export const PROJECT_GRADE: FontGrade = '?';

export const GRADED_FONT_GRADES: readonly FontGrade[] = [
  '4',
  '4+',
  '5',
  '5+',
  '6A',
  '6A+',
  '6B',
  '6B+',
  '6C',
  '6C+',
  '7A',
  '7A+',
  '7B',
  '7B+',
  '7C',
  '7C+',
  '8A',
  '8A+',
  '8B',
  '8B+',
  '8C',
  '8C+',
] as const;

export const FONT_GRADES: readonly FontGrade[] = [
  PROJECT_GRADE,
  ...GRADED_FONT_GRADES,
] as const;

export function isProjectGrade(grade?: FontGrade | string | null): boolean {
  return grade === PROJECT_GRADE;
}

export function isRouteProject(
  route: Pick<Route, 'gradeFont' | 'secondaryGradeFont'>
): boolean {
  return (
    route.gradeFont === PROJECT_GRADE ||
    route.secondaryGradeFont === PROJECT_GRADE
  );
}

const FONT_GRADE_INDEX = new Map<FontGrade, number>(
  FONT_GRADES.map((grade, index) => [grade, index])
);

export function isValidFontGrade(value: string): value is FontGrade {
  return FONT_GRADE_INDEX.has(value as FontGrade);
}

export function compareFontGrades(a: FontGrade, b: FontGrade): number {
  const indexA = FONT_GRADE_INDEX.get(a) ?? -1;
  const indexB = FONT_GRADE_INDEX.get(b) ?? -1;
  return indexA - indexB;
}

export function formatRouteGrade(
  gradeFont: FontGrade,
  secondaryGradeFont?: FontGrade
): string {
  if (secondaryGradeFont && secondaryGradeFont !== gradeFont) {
    return `${gradeFont}-${secondaryGradeFont}`;
  }
  return gradeFont;
}

const GRADE_RANGE_COLORS = {
  '?': '#64748B',
  '4': '#10B981',
  '5': '#0EA5E9',
  '6': '#F97316',
  '7': '#EC1C3E',
  '8': '#7C3AED',
} as const;

export function getGradeRangeColor(
  gradeFont: FontGrade,
  _secondaryGradeFont?: FontGrade
): string {
  if (gradeFont === PROJECT_GRADE) {
    return GRADE_RANGE_COLORS['?'];
  }
  const band = gradeFont.charAt(0);
  if (band === '4') {
    return GRADE_RANGE_COLORS['4'];
  }
  if (band === '5') {
    return GRADE_RANGE_COLORS['5'];
  }
  if (band === '6') {
    return GRADE_RANGE_COLORS['6'];
  }
  if (band === '7') {
    return GRADE_RANGE_COLORS['7'];
  }
  return GRADE_RANGE_COLORS['8'];
}

export function filterRoutesByGradeAndQuery<
  T extends Pick<Route, 'name' | 'gradeFont'> & {
    secondaryGradeFont?: FontGrade;
    notes?: string;
    setterName?: string;
  },
>(
  routes: readonly T[],
  gradeFilter?: FontGrade | null,
  searchQuery?: string,
  setterFilter?: string | null
): T[] {
  const normalizedQuery = searchQuery?.trim().toLowerCase() ?? '';
  const normalizedSetter = setterFilter?.trim().toLowerCase() ?? '';

  return routes.filter((route) => {
    if (
      gradeFilter &&
      route.gradeFont !== gradeFilter &&
      route.secondaryGradeFont !== gradeFilter
    ) {
      return false;
    }

    if (normalizedSetter && !routeHasSetter(route.setterName, normalizedSetter)) {
      return false;
    }

    if (!normalizedQuery) {
      return true;
    }

    const nameMatches = route.name.toLowerCase().includes(normalizedQuery);
    const notesMatches = route.notes
      ? route.notes.toLowerCase().includes(normalizedQuery)
      : false;
    const setterMatches = route.setterName
      ? route.setterName.toLowerCase().includes(normalizedQuery)
      : false;

    return nameMatches || notesMatches || setterMatches;
  });
}
