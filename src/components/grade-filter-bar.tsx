import * as Haptics from 'expo-haptics';
import React, { useCallback } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { useThemeColors } from '@/theme';
import type { FontGrade } from '@/types/climbing';
import { FONT_GRADES } from '@/utils/font-grades';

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
        hitSlop={{ top: 4, bottom: 4 }}
        accessibilityRole="button"
        accessibilityLabel="Filtra tutti i gradi"
        accessibilityState={{ selected: isAllSelected }}
        style={({ pressed }) => [
          styles.chip,
          {
            backgroundColor: isAllSelected ? colors.primary : colors.surface,
            borderColor: isAllSelected ? colors.primary : colors.border,
          },
          pressed && styles.chipPressed,
        ]}
      >
        <Text
          style={[
            styles.chipText,
            {
              color: isAllSelected
                ? colors.scheme === 'dark'
                  ? '#0B0F17'
                  : '#FFFFFF'
                : colors.text,
            },
          ]}
        >
          Tutti
        </Text>
      </Pressable>

      {FONT_GRADES.map((grade) => {
        const isSelected = selectedGrade === grade;
        return (
          <Pressable
            key={grade}
            onPress={() => handleSelect(grade)}
            hitSlop={{ top: 4, bottom: 4 }}
            accessibilityRole="button"
            accessibilityLabel={`Filtra grado ${grade}`}
            accessibilityState={{ selected: isSelected }}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: isSelected ? colors.primary : colors.surface,
                borderColor: isSelected ? colors.primary : colors.border,
              },
              pressed && styles.chipPressed,
            ]}
          >
            <Text
              style={[
                styles.chipText,
                {
                  color: isSelected
                    ? colors.scheme === 'dark'
                      ? '#0B0F17'
                      : '#FFFFFF'
                    : colors.text,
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
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    minHeight: 36,
    minWidth: 44,
    paddingHorizontal: 14,
    paddingVertical: 7,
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
