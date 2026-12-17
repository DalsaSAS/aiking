import * as Haptics from 'expo-haptics';
import React, { useCallback } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { useThemeColors } from '@/theme';

export interface SetterFilterBarProps {
  setters: readonly string[];
  selectedSetter: string | null;
  onSelectSetter: (setter: string | null) => void;
}

export const SetterFilterBar = React.memo(function SetterFilterBar({
  setters,
  selectedSetter,
  onSelectSetter,
}: SetterFilterBarProps) {
  const colors = useThemeColors();

  const handleSelect = useCallback(
    (setter: string | null) => {
      if (setter === selectedSetter) {
        return;
      }
      void Haptics.selectionAsync();
      onSelectSetter(setter);
    },
    [onSelectSetter, selectedSetter]
  );

  if (setters.length === 0) {
    return null;
  }

  const isAllSelected = selectedSetter === null;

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
        accessibilityLabel="Tutti i tracciatori"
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
            { color: isAllSelected ? '#FFFFFF' : colors.text },
          ]}
        >
          Tutti i tracciatori
        </Text>
      </Pressable>

      {setters.map((setter) => {
        const isSelected =
          selectedSetter !== null &&
          selectedSetter.trim().toLowerCase() === setter.trim().toLowerCase();
        return (
          <Pressable
            key={setter}
            onPress={() => handleSelect(setter)}
            hitSlop={{ top: 6, bottom: 6 }}
            accessibilityRole="button"
            accessibilityLabel={`Filtra tracciatore ${setter}`}
            accessibilityState={{ selected: isSelected }}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: isSelected ? colors.accentCta : colors.surface,
                borderColor: isSelected ? colors.accentCta : colors.border,
              },
              pressed && styles.chipPressed,
            ]}
          >
            <Text
              style={[
                styles.chipText,
                { color: isSelected ? '#FFFFFF' : colors.text },
              ]}
            >
              {setter}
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
