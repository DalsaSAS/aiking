import type { FontGrade, Route } from '@/types/climbing';

export const FONT_GRADES: readonly FontGrade[] = [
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

export function filterRoutesByGradeAndQuery<
  T extends Pick<Route, 'name' | 'gradeFont'> & { notes?: string },
>(
  routes: readonly T[],
  gradeFilter?: FontGrade | null,
  searchQuery?: string
): T[] {
  const normalizedQuery = searchQuery?.trim().toLowerCase() ?? '';

  return routes.filter((route) => {
    if (gradeFilter && route.gradeFont !== gradeFilter) {
      return false;
    }

    if (!normalizedQuery) {
      return true;
    }

    const nameMatches = route.name.toLowerCase().includes(normalizedQuery);
    const notesMatches = route.notes
      ? route.notes.toLowerCase().includes(normalizedQuery)
      : false;

    return nameMatches || notesMatches;
  });
}
