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
  const activeTextColor = colors.scheme === 'dark' ? '#0B0F17' : '#FFFFFF';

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
        accessibilityLabel="Tutti i tracciatori"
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
            { color: isAllSelected ? activeTextColor : colors.text },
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
            hitSlop={{ top: 4, bottom: 4 }}
            accessibilityRole="button"
            accessibilityLabel={`Filtra tracciatore ${setter}`}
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
                { color: isSelected ? activeTextColor : colors.text },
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
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 8,
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.97 }],
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
