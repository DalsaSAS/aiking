import * as Haptics from 'expo-haptics';
import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { STEP_ROLE_LABELS } from '@/constants';
import { HOLD_ROLE_COLORS, useThemeColors } from '@/theme';
import type { FontGrade, MatchRule, StepLimb, StepRole } from '@/types/climbing';
import { FONT_GRADES } from '@/utils/font-grades';

export interface StepRuleFormProps {
  stepOrder: number;
  suggestedOrder?: number;
  role: StepRole;
  topGrade?: FontGrade;
  suggestedTopGrades?: readonly FontGrade[];
  limb: StepLimb;
  matchRule: MatchRule;
  note?: string;
  onChange: (
    patch: Partial<{
      stepOrder: number;
      role: StepRole;
      topGrade: FontGrade | undefined;
      limb: StepLimb;
      matchRule: MatchRule;
      note: string;
    }>
  ) => void;
  onSave: () => void;
  onDelete?: () => void;
  onCancel: () => void;
}

const ROLE_OPTIONS: ReadonlyArray<{ value: StepRole; label: string }> = [
  { value: 'start', label: STEP_ROLE_LABELS.start },
  { value: 'hand', label: STEP_ROLE_LABELS.hand },
  { value: 'finish', label: STEP_ROLE_LABELS.finish },
  { value: 'foot_only', label: STEP_ROLE_LABELS.foot_only },
  { value: 'kneebar', label: STEP_ROLE_LABELS.kneebar },
];

const LIMB_OPTIONS: ReadonlyArray<{ value: StepLimb; label: string }> = [
  { value: 'any', label: 'Libero' },
  { value: 'hand_dx', label: 'Mano DX' },
  { value: 'hand_sx', label: 'Mano SX' },
  { value: 'foot_dx', label: 'Piede DX' },
  { value: 'foot_sx', label: 'Piede SX' },
];

const MATCH_OPTIONS: ReadonlyArray<{ value: MatchRule; label: string }> = [
  { value: 'free', label: 'Libero' },
  { value: 'match', label: 'Accoppio' },
  { value: 'no_match', label: 'No Accoppio' },
];

export function StepRuleForm({
  stepOrder,
  suggestedOrder = 1,
  role,
  topGrade,
  suggestedTopGrades = [],
  limb,
  matchRule,
  note = '',
  onChange,
  onSave,
  onDelete,
  onCancel,
}: StepRuleFormProps) {
  const colors = useThemeColors();
  const [showAllTopGrades, setShowAllTopGrades] = React.useState(false);
  const activeTextOnPrimary =
    colors.scheme === 'dark' ? '#0B0F17' : '#FFFFFF';
  const hasOrder = stepOrder > 0;
  const uniqueSuggestedGrades = React.useMemo(
    () => Array.from(new Set(suggestedTopGrades)),
    [suggestedTopGrades]
  );

  const handleToggleNumbered = (numbered: boolean) => {
    if (numbered === hasOrder) return;
    void Haptics.selectionAsync();
    onChange({ stepOrder: numbered ? Math.max(1, suggestedOrder) : 0 });
  };

  const handleDecrementOrder = () => {
    if (stepOrder <= 1) return;
    void Haptics.selectionAsync();
    onChange({ stepOrder: stepOrder - 1 });
  };

  const handleIncrementOrder = () => {
    void Haptics.selectionAsync();
    onChange({ stepOrder: stepOrder + 1 });
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.container}
    >
      <View style={styles.section}>
        <Text style={[styles.label, { color: colors.mutedText }]}>
          Numero mossa
        </Text>
        <View style={styles.chipsWrap}>
          {(
            [
              { numbered: true, label: 'Con numero' },
              { numbered: false, label: 'Senza numero' },
            ] as const
          ).map((option) => {
            const isSelected = hasOrder === option.numbered;
            return (
              <Pressable
                key={option.label}
                onPress={() => handleToggleNumbered(option.numbered)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.chip,
                  {
                    backgroundColor: isSelected
                      ? colors.primary
                      : colors.surface,
                    borderColor: isSelected ? colors.primary : colors.border,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    {
                      color: isSelected ? activeTextOnPrimary : colors.text,
                    },
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {hasOrder ? (
          <View style={styles.stepperRow}>
            <Pressable
              onPress={handleDecrementOrder}
              disabled={stepOrder <= 1}
              accessibilityRole="button"
              accessibilityLabel="Diminuisci ordine"
              style={({ pressed }) => [
                styles.stepperButton,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
                stepOrder <= 1 && styles.disabledButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.stepperButtonText, { color: colors.text }]}>
                −
              </Text>
            </Pressable>

            <View
              style={[
                styles.orderValueBox,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.orderValueText, { color: colors.text }]}>
                {stepOrder}
              </Text>
            </View>

            <Pressable
              onPress={handleIncrementOrder}
              accessibilityRole="button"
              accessibilityLabel="Aumenta ordine"
              style={({ pressed }) => [
                styles.stepperButton,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.stepperButtonText, { color: colors.text }]}>
                +
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      <View style={styles.section}>
        <Text style={[styles.label, { color: colors.mutedText }]}>Ruolo</Text>
        <View style={styles.chipsWrap}>
          {ROLE_OPTIONS.map((option) => {
            const isSelected = role === option.value;
            const roleColor = HOLD_ROLE_COLORS[option.value];
            return (
              <Pressable
                key={option.value}
                onPress={() => {
                  if (isSelected) return;
                  void Haptics.selectionAsync();
                  onChange({
                    role: option.value,
                    ...(option.value !== 'finish' ? { topGrade: undefined } : {}),
                  });
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.chip,
                  {
                    backgroundColor: isSelected ? roleColor : colors.surface,
                    borderColor: isSelected ? roleColor : colors.border,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <View
                  style={[
                    styles.roleDot,
                    {
                      backgroundColor: isSelected ? '#FFFFFF' : roleColor,
                    },
                  ]}
                />
                <Text
                  style={[
                    styles.chipText,
                    { color: isSelected ? '#0B0F17' : colors.text },
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {role === 'finish' ? (
        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.mutedText }]}>
            Etichetta Top (al posto del numero)
          </Text>
          <View style={styles.chipsWrap}>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync();
                setShowAllTopGrades(false);
                onChange({ topGrade: undefined });
              }}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor: !topGrade ? colors.primary : colors.surface,
                  borderColor: !topGrade ? colors.primary : colors.border,
                },
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: !topGrade ? activeTextOnPrimary : colors.text },
                ]}
              >
                Usa numero
              </Text>
            </Pressable>

            {uniqueSuggestedGrades.map((grade) => {
              const isSelected = topGrade === grade;
              return (
                <Pressable
                  key={`top-sug-${grade}`}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setShowAllTopGrades(false);
                    onChange({ topGrade: grade });
                  }}
                  style={({ pressed }) => [
                    styles.chip,
                    {
                      backgroundColor: isSelected ? colors.primary : colors.surface,
                      borderColor: isSelected ? colors.primary : colors.border,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: isSelected ? activeTextOnPrimary : colors.text },
                    ]}
                  >
                    {grade}
                  </Text>
                </Pressable>
              );
            })}

            <Pressable
              onPress={() => {
                void Haptics.selectionAsync();
                setShowAllTopGrades((prev) => !prev);
              }}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor:
                    showAllTopGrades ||
                    (topGrade && !uniqueSuggestedGrades.includes(topGrade))
                      ? colors.primary
                      : colors.surface,
                  borderColor:
                    showAllTopGrades ||
                    (topGrade && !uniqueSuggestedGrades.includes(topGrade))
                      ? colors.primary
                      : colors.border,
                },
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  {
                    color:
                      showAllTopGrades ||
                      (topGrade && !uniqueSuggestedGrades.includes(topGrade))
                        ? activeTextOnPrimary
                        : colors.text,
                  },
                ]}
              >
                {topGrade && !uniqueSuggestedGrades.includes(topGrade)
                  ? `Grado: ${topGrade}`
                  : 'Scegli grado...'}
              </Text>
            </Pressable>
          </View>

          {showAllTopGrades ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.topGradeScroll}
            >
              {FONT_GRADES.map((grade) => {
                const isSelected = topGrade === grade;
                return (
                  <Pressable
                    key={`top-all-${grade}`}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      onChange({ topGrade: grade });
                      setShowAllTopGrades(false);
                    }}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: isSelected
                          ? colors.primary
                          : colors.surface,
                        borderColor: isSelected ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: isSelected ? activeTextOnPrimary : colors.text },
                      ]}
                    >
                      {grade}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </View>
      ) : null}

      <View style={styles.section}>
        <Text style={[styles.label, { color: colors.mutedText }]}>
          Arto / Lato
        </Text>
        <View style={styles.chipsWrap}>
          {LIMB_OPTIONS.map((option) => {
            const isSelected = limb === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => {
                  if (isSelected) return;
                  void Haptics.selectionAsync();
                  onChange({ limb: option.value });
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.chip,
                  {
                    backgroundColor: isSelected
                      ? colors.primary
                      : colors.surface,
                    borderColor: isSelected ? colors.primary : colors.border,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    {
                      color: isSelected ? activeTextOnPrimary : colors.text,
                    },
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[styles.label, { color: colors.mutedText }]}>
          Accoppiamento
        </Text>
        <View style={styles.chipsWrap}>
          {MATCH_OPTIONS.map((option) => {
            const isSelected = matchRule === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => {
                  if (isSelected) return;
                  void Haptics.selectionAsync();
                  onChange({ matchRule: option.value });
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.chip,
                  {
                    backgroundColor: isSelected
                      ? colors.primary
                      : colors.surface,
                    borderColor: isSelected ? colors.primary : colors.border,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    {
                      color: isSelected ? activeTextOnPrimary : colors.text,
                    },
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[styles.label, { color: colors.mutedText }]}>Nota</Text>
        <TextInput
          value={note}
          onChangeText={(text) => onChange({ note: text })}
          placeholder="Es. tallonaggio, spallata, dinamico..."
          placeholderTextColor={colors.mutedText}
          maxLength={140}
          returnKeyType="done"
          style={[
            styles.noteInput,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />
      </View>

      <View style={styles.actionsRow}>
        <Pressable
          onPress={onCancel}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.actionButton,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.actionText, { color: colors.text }]}>
            Annulla
          </Text>
        </Pressable>

        {onDelete ? (
          <Pressable
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              onDelete();
            }}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.actionButton,
              {
                backgroundColor: colors.surface,
                borderColor: colors.danger,
              },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.actionText, { color: colors.danger }]}>
              Elimina
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onSave();
          }}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.actionButton,
            styles.saveButton,
            {
              backgroundColor: colors.primary,
              borderColor: colors.primary,
            },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.actionText, { color: activeTextOnPrimary }]}>
            Salva
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 16,
    paddingBottom: 12,
  },
  section: {
    gap: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  stepperButton: {
    width: 48,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperButtonText: {
    fontSize: 22,
    fontWeight: '700',
  },
  disabledButton: {
    opacity: 0.4,
  },
  orderValueBox: {
    minWidth: 64,
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderValueText: {
    fontSize: 18,
    fontWeight: '800',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  topGradeScroll: {
    flexDirection: 'row',
    gap: 6,
    paddingTop: 4,
  },
  chip: {
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  roleDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  noteInput: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 6,
  },
  actionButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  saveButton: {
    flex: 1.2,
  },
  actionText: {
    fontSize: 15,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.97 }],
  },
});
