import * as Haptics from 'expo-haptics';
import React, { useCallback } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { useThemeColors } from '@/theme';
import type { FontGrade } from '@/types/climbing';
import {
  FONT_GRADES,
  getGradeRangeColor,
  isProjectGrade,
} from '@/utils/font-grades';

export interface GradeFilterBarProps {
  selectedGrade: FontGrade | null;
  onSelectGrade: (grade: FontGrade | null) => void;
}

export const GradeFilterBar = React.memo(function GradeFilterBar({
  selectedGrade,
  onSelectGrade,
}: GradeFilterBarProps) {
  const colors = useThemeColors();

  const handleSelect = useCallback(
    (grade: FontGrade | null) => {
      if (grade === selectedGrade) {
        return;
      }
      void Haptics.selectionAsync();
      onSelectGrade(grade);
    },
    [onSelectGrade, selectedGrade]
  );

  const isAllSelected = selectedGrade === null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.scrollContent}
      style={styles.scrollView}
    >
      <Pressable
        onPress={() => handleSelect(null)}
        hitSlop={{ top: 6, bottom: 6 }}
        accessibilityRole="button"
        accessibilityLabel="Filtra tutti i gradi"
        accessibilityState={{ selected: isAllSelected }}
        style={({ pressed }) => [
          styles.chip,
          {
            backgroundColor: isAllSelected ? colors.accentCta : colors.surface,
            borderColor: isAllSelected ? colors.accentCta : colors.border,
          },
          pressed && styles.chipPressed,
        ]}
      >
        <Text
          style={[
            styles.chipText,
            {
              color: isAllSelected ? '#FFFFFF' : colors.text,
            },
          ]}
        >
          Tutti
        </Text>
      </Pressable>

      {FONT_GRADES.map((grade) => {
        const isSelected = selectedGrade === grade;
        const selectedColor = getGradeRangeColor(grade);
        return (
          <Pressable
            key={grade}
            onPress={() => handleSelect(grade)}
            hitSlop={{ top: 6, bottom: 6 }}
            accessibilityRole="button"
            accessibilityLabel={
              isProjectGrade(grade)
                ? 'Filtra progetti (?)'
                : `Filtra grado ${grade}`
            }
            accessibilityState={{ selected: isSelected }}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: isSelected ? selectedColor : colors.surface,
                borderColor: isSelected ? selectedColor : colors.border,
              },
              pressed && styles.chipPressed,
            ]}
          >
            <Text
              style={[
                styles.chipText,
                {
                  color: isSelected ? '#FFFFFF' : colors.text,
                },
              ]}
            >
              {grade}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  scrollView: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    minHeight: 34,
    minWidth: 44,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.97 }],
  },
  chipText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
