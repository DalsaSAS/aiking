import { describe, expect, it } from '@jest/globals';
import type { Route } from '@/types/climbing';
import {
  FONT_GRADES,
  GRADED_FONT_GRADES,
  PROJECT_GRADE,
  compareFontGrades,
  filterRoutesByGradeAndQuery,
  formatRouteGrade,
  getGradeRangeColor,
  isProjectGrade,
  isRouteProject,
  isValidFontGrade,
} from './font-grades';

describe('font-grades', () => {
  it('defines PROJECT_GRADE, 22 GRADED_FONT_GRADES, and 23 FONT_GRADES in ascending order', () => {
    expect(PROJECT_GRADE).toBe('?');

    expect(GRADED_FONT_GRADES).toHaveLength(22);
    expect(GRADED_FONT_GRADES).not.toContain('?');
    expect(GRADED_FONT_GRADES[0]).toBe('4');
    expect(GRADED_FONT_GRADES[GRADED_FONT_GRADES.length - 1]).toBe('8C+');

    expect(FONT_GRADES).toHaveLength(23);
    expect(FONT_GRADES[0]).toBe('?');
    expect(FONT_GRADES[1]).toBe('4');
    expect(FONT_GRADES[FONT_GRADES.length - 1]).toBe('8C+');

    for (let i = 1; i < FONT_GRADES.length; i += 1) {
      expect(compareFontGrades(FONT_GRADES[i - 1], FONT_GRADES[i])).toBeLessThan(0);
    }
  });

  it('compares grades accurately', () => {
    expect(compareFontGrades('6A', '6A+')).toBeLessThan(0);
    expect(compareFontGrades('7B', '7B')).toBe(0);
    expect(compareFontGrades('8A+', '6C')).toBeGreaterThan(0);
  });

  it('validates font grades including project grade', () => {
    expect(isValidFontGrade('?')).toBe(true);
    expect(isValidFontGrade('6B+')).toBe(true);
    expect(isValidFontGrade('9A')).toBe(false);
    expect(isValidFontGrade('')).toBe(false);
  });

  it('identifies project grades and project routes', () => {
    expect(isProjectGrade('?')).toBe(true);
    expect(isProjectGrade('6A')).toBe(false);
    expect(isProjectGrade(undefined)).toBe(false);
    expect(isProjectGrade(null)).toBe(false);
    expect(isProjectGrade('')).toBe(false);

    expect(isRouteProject({ gradeFont: '?' })).toBe(true);
    expect(isRouteProject({ gradeFont: '7A', secondaryGradeFont: '?' })).toBe(true);
    expect(isRouteProject({ gradeFont: '?', secondaryGradeFont: '7B' })).toBe(true);
    expect(isRouteProject({ gradeFont: '7A', secondaryGradeFont: '7B' })).toBe(false);
    expect(isRouteProject({ gradeFont: '6B' })).toBe(false);
  });

  it('filters routes by grade and case-insensitive search query', () => {
    const routes: Route[] = [
      {
        id: '1',
        type: 'boulder',
        name: 'Spigolo Rosso',
        gradeFont: '6B',
        footRule: 'obligated',
        setterName: 'Lorenzo',
        notes: 'Tallone iniziale',
        createdAt: '2026-01-01T10:00:00.000Z',
      },
      {
        id: '2',
        type: 'boulder',
        name: 'Placchetta Tecnica',
        gradeFont: '6B+',
        footRule: 'obligated',
        setterName: 'Marco',
        createdAt: '2026-01-02T10:00:00.000Z',
      },
      {
        id: '3',
        type: 'giro',
        name: 'Resistenza Blu',
        gradeFont: '6B',
        footRule: 'free',
        setterName: 'Lorenzo',
        notes: 'Molto continuo',
        createdAt: '2026-01-03T10:00:00.000Z',
      },
    ];

    expect(filterRoutesByGradeAndQuery(routes)).toHaveLength(3);
    expect(filterRoutesByGradeAndQuery(routes, '6B').map((r) => r.id)).toEqual(['1', '3']);
    expect(filterRoutesByGradeAndQuery(routes, null, '  placchetta ').map((r) => r.id)).toEqual([
      '2',
    ]);
    expect(filterRoutesByGradeAndQuery(routes, '6B', 'tallone').map((r) => r.id)).toEqual(['1']);
    expect(filterRoutesByGradeAndQuery(routes, '6B', null as unknown as string, 'lorenzo').map((r) => r.id)).toEqual(['1', '3']);
    expect(filterRoutesByGradeAndQuery(routes, '6B+', undefined, 'marco').map((r) => r.id)).toEqual(['2']);
    expect(filterRoutesByGradeAndQuery(routes, '6B', undefined, 'marco')).toEqual([]);
    expect(filterRoutesByGradeAndQuery(routes, '7A', 'rosso')).toEqual([]);
  });

  it('formats dual grades and filters by secondaryGradeFont', () => {
    expect(formatRouteGrade('?')).toBe('?');
    expect(formatRouteGrade('?', '?')).toBe('?');
    expect(formatRouteGrade('7A', '?')).toBe('7A-?');
    expect(formatRouteGrade('?', '7B')).toBe('?-7B');
    expect(formatRouteGrade('7A')).toBe('7A');
    expect(formatRouteGrade('7A', '7A')).toBe('7A');
    expect(formatRouteGrade('7A', '7B')).toBe('7A-7B');

    const routes: Route[] = [
      {
        id: 'g1',
        type: 'giro',
        name: 'Doppio Top',
        gradeFont: '7A',
        secondaryGradeFont: '7B',
        footRule: 'free',
        createdAt: '2026-01-01T10:00:00.000Z',
      },
    ];

    expect(filterRoutesByGradeAndQuery(routes, '7A').map((r) => r.id)).toEqual(['g1']);
    expect(filterRoutesByGradeAndQuery(routes, '7B').map((r) => r.id)).toEqual(['g1']);
    expect(filterRoutesByGradeAndQuery(routes, '7C')).toEqual([]);
  });

  it('maps each Fontainebleau grade band to its color', () => {
    expect(getGradeRangeColor('?')).toBe('#64748B');
    expect(getGradeRangeColor('?', '7B')).toBe('#64748B');

    expect(getGradeRangeColor('4')).toBe('#10B981');
    expect(getGradeRangeColor('4+')).toBe('#10B981');

    expect(getGradeRangeColor('5')).toBe('#0EA5E9');
    expect(getGradeRangeColor('5+')).toBe('#0EA5E9');

    expect(getGradeRangeColor('6A')).toBe('#F97316');
    expect(getGradeRangeColor('6B+')).toBe('#F97316');
    expect(getGradeRangeColor('6C+')).toBe('#F97316');
    expect(getGradeRangeColor('6C+', '7A')).toBe('#F97316');

    expect(getGradeRangeColor('7A')).toBe('#EC1C3E');
    expect(getGradeRangeColor('7B')).toBe('#EC1C3E');
    expect(getGradeRangeColor('7C+')).toBe('#EC1C3E');
    expect(getGradeRangeColor('7A', '7B')).toBe('#EC1C3E');

    expect(getGradeRangeColor('8A')).toBe('#7C3AED');
    expect(getGradeRangeColor('8B+')).toBe('#7C3AED');
    expect(getGradeRangeColor('8C+')).toBe('#7C3AED');
  });
});
