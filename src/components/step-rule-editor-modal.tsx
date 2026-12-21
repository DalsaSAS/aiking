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
import { HOLD_ROLE_COLORS } from '@/theme';
import type { FontGrade, MatchRule, StepLimb, StepRole } from '@/types/climbing';
import {
  FONT_GRADES,
  getGradeRangeColor,
  isProjectGrade,
} from '@/utils/font-grades';

const EDITOR_ACCENT = '#EC1C3E';
const EDITOR_DANGER = '#EF4444';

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
  const [showAllTopGrades, setShowAllTopGrades] = React.useState(false);
  const hasOrder = stepOrder > 0;
  const uniqueSuggestedGrades = React.useMemo(
    () => Array.from(new Set(suggestedTopGrades)),
    [suggestedTopGrades]
  );

  const hasCustomTopGrade = Boolean(
    topGrade && !uniqueSuggestedGrades.includes(topGrade)
  );
  const customTopGradeColor =
    hasCustomTopGrade && topGrade
      ? getGradeRangeColor(topGrade)
      : EDITOR_ACCENT;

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
      style={styles.scroll}
      contentContainerStyle={styles.container}
    >
      <View style={styles.section}>
        <Text style={styles.label}>Numero mossa</Text>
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
                hitSlop={4}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.chip,
                  isSelected ? styles.chipActiveAccent : styles.chipIdle,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    isSelected ? styles.chipTextActive : styles.chipTextIdle,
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
                stepOrder <= 1 && styles.disabledButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.stepperButtonText}>−</Text>
            </Pressable>

            <View style={styles.orderValueBox}>
              <Text style={styles.orderValueText}>{stepOrder}</Text>
            </View>

            <Pressable
              onPress={handleIncrementOrder}
              accessibilityRole="button"
              accessibilityLabel="Aumenta ordine"
              style={({ pressed }) => [
                styles.stepperButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.stepperButtonText}>+</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>Ruolo</Text>
        <View style={styles.chipsWrap}>
          {ROLE_OPTIONS.map((option) => {
            const isSelected = role === option.value;
            const roleColor = HOLD_ROLE_COLORS[option.value];
            const selectedTextColor =
              option.value === 'finish' || option.value === 'foot_only'
                ? '#FFFFFF'
                : '#0B0F17';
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
                hitSlop={4}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.chip,
                  isSelected
                    ? {
                        backgroundColor: roleColor,
                        borderColor: roleColor,
                      }
                    : styles.chipIdle,
                  pressed && styles.pressed,
                ]}
              >
                <View
                  style={[
                    styles.roleDot,
                    {
                      backgroundColor: isSelected
                        ? selectedTextColor
                        : roleColor,
                    },
                  ]}
                />
                <Text
                  style={[
                    styles.chipText,
                    { color: isSelected ? selectedTextColor : '#FFFFFF' },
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
          <Text style={styles.label}>Etichetta Top (al posto del numero)</Text>
          <View style={styles.chipsWrap}>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync();
                setShowAllTopGrades(false);
                onChange({ topGrade: undefined });
              }}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityState={{ selected: !topGrade }}
              style={({ pressed }) => [
                styles.chip,
                !topGrade ? styles.chipActiveAccent : styles.chipIdle,
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  !topGrade ? styles.chipTextActive : styles.chipTextIdle,
                ]}
              >
                Usa numero
              </Text>
            </Pressable>

            {uniqueSuggestedGrades.map((grade) => {
              const isSelected = topGrade === grade;
              const gradeColor = getGradeRangeColor(grade);
              return (
                <Pressable
                  key={`top-sug-${grade}`}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setShowAllTopGrades(false);
                    onChange({ topGrade: grade });
                  }}
                  hitSlop={4}
                  accessibilityRole="button"
                  accessibilityLabel={
                    isProjectGrade(grade)
                      ? 'Etichetta Top progetto (?)'
                      : `Etichetta Top ${grade}`
                  }
                  accessibilityState={{ selected: isSelected }}
                  style={({ pressed }) => [
                    styles.chip,
                    styles.gradeChip,
                    isSelected
                      ? {
                          backgroundColor: gradeColor,
                          borderColor: gradeColor,
                        }
                      : {
                          backgroundColor: '#242934',
                          borderColor: `${gradeColor}66`,
                        },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      isSelected ? styles.chipTextActive : styles.chipTextIdle,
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
              hitSlop={4}
              accessibilityRole="button"
              accessibilityState={{
                selected: showAllTopGrades || hasCustomTopGrade,
              }}
              style={({ pressed }) => [
                styles.chip,
                showAllTopGrades || hasCustomTopGrade
                  ? {
                      backgroundColor: customTopGradeColor,
                      borderColor: customTopGradeColor,
                    }
                  : styles.chipIdle,
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  showAllTopGrades || hasCustomTopGrade
                    ? styles.chipTextActive
                    : styles.chipTextIdle,
                ]}
              >
                {hasCustomTopGrade && topGrade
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
                const gradeColor = getGradeRangeColor(grade);
                return (
                  <Pressable
                    key={`top-all-${grade}`}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      onChange({ topGrade: grade });
                      setShowAllTopGrades(false);
                    }}
                    hitSlop={4}
                    accessibilityRole="button"
                    accessibilityLabel={
                      isProjectGrade(grade)
                        ? 'Etichetta Top progetto (?)'
                        : `Etichetta Top ${grade}`
                    }
                    accessibilityState={{ selected: isSelected }}
                    style={({ pressed }) => [
                      styles.chip,
                      styles.gradeChip,
                      isSelected
                        ? {
                            backgroundColor: gradeColor,
                            borderColor: gradeColor,
                          }
                        : {
                            backgroundColor: '#242934',
                            borderColor: `${gradeColor}66`,
                          },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        isSelected ? styles.chipTextActive : styles.chipTextIdle,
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
        <Text style={styles.label}>Arto / Lato</Text>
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
                hitSlop={4}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.chip,
                  isSelected ? styles.chipActiveAccent : styles.chipIdle,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    isSelected ? styles.chipTextActive : styles.chipTextIdle,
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
        <Text style={styles.label}>Accoppiamento</Text>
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
                hitSlop={4}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.chip,
                  isSelected ? styles.chipActiveAccent : styles.chipIdle,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    isSelected ? styles.chipTextActive : styles.chipTextIdle,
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
        <Text style={styles.label}>Nota</Text>
        <TextInput
          value={note}
          onChangeText={(text) => onChange({ note: text })}
          placeholder="Es. tallonaggio, spallata, dinamico..."
          placeholderTextColor="#8E95A9"
          maxLength={140}
          returnKeyType="done"
          style={styles.noteInput}
        />
      </View>

      <View style={styles.actionsRow}>
        <Pressable
          onPress={onCancel}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.actionButton,
            styles.cancelButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.cancelButtonText}>Annulla</Text>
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
              styles.deleteButton,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.deleteButtonText}>Elimina</Text>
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
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.saveButtonText}>Salva</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    backgroundColor: '#181B22',
  },
  container: {
    gap: 16,
    paddingBottom: 6,
  },
  section: {
    gap: 8,
  },
  label: {
    color: '#9CA3AF',
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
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
    backgroundColor: '#242934',
    borderColor: '#384052',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperButtonText: {
    color: '#FFFFFF',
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
    backgroundColor: '#242934',
    borderColor: '#384052',
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderValueText: {
    color: '#FFFFFF',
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
  gradeChip: {
    minWidth: 44,
    justifyContent: 'center',
  },
  chipIdle: {
    backgroundColor: '#242934',
    borderColor: '#384052',
  },
  chipActiveAccent: {
    backgroundColor: EDITOR_ACCENT,
    borderColor: EDITOR_ACCENT,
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
  chipTextActive: {
    color: '#FFFFFF',
  },
  chipTextIdle: {
    color: '#E5E7EB',
  },
  noteInput: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: '#242934',
    borderColor: '#384052',
    color: '#FFFFFF',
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
  cancelButton: {
    backgroundColor: '#242934',
    borderColor: '#384052',
  },
  cancelButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  deleteButton: {
    backgroundColor: '#242934',
    borderColor: EDITOR_DANGER,
  },
  deleteButtonText: {
    color: EDITOR_DANGER,
    fontSize: 15,
    fontWeight: '700',
  },
  saveButton: {
    flex: 1.2,
    backgroundColor: EDITOR_ACCENT,
    borderColor: EDITOR_ACCENT,
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.97 }],
  },
});
