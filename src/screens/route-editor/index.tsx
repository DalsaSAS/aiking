import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StepRuleForm } from '@/components/step-rule-editor-modal';
import { WallCanvas, type CanvasTool } from '@/components/wall-canvas';
import {
  FOOT_RULE_LABELS,
  MATCH_RULE_SYMBOLS,
  ROUTE_TYPE_LABELS,
  STEP_LIMB_TAGS,
  STEP_ROLE_LABELS,
  WALL_PRIMARY_ID,
  getDefaultFootRule,
} from '@/constants';
import {
  getRouteWithSteps,
  getWalls,
  listHolds,
  saveRouteWithSteps,
} from '@/db/repository';
import { HOLD_ROLE_COLORS, useThemeColors } from '@/theme';
import type {
  FontGrade,
  FootRule,
  Hold,
  MatchRule,
  NormalizedPoint,
  RouteStep,
  RouteType,
  StepLimb,
  StepRole,
  Wall,
} from '@/types/climbing';
import { FONT_GRADES } from '@/utils/font-grades';

interface StepDraft {
  isNew: boolean;
  id: string;
  wallId: number;
  holdId: string | null;
  freehandPath: NormalizedPoint[] | null;
  stepOrder: number;
  role: StepRole;
  topGrade?: FontGrade;
  limb: StepLimb;
  matchRule: MatchRule;
  note: string;
}

function makeTempStepId(): string {
  return `step-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function sortSteps(list: readonly RouteStep[]): RouteStep[] {
  return [...list].sort((a, b) => {
    if (a.stepOrder === 0 && b.stepOrder === 0) return 0;
    if (a.stepOrder === 0) return 1;
    if (b.stepOrder === 0) return -1;
    return a.stepOrder - b.stepOrder;
  });
}

export function RouteEditorScreen() {
  const colors = useThemeColors();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; type?: string }>();

  const routeIdParam = typeof params.id === 'string' ? params.id : undefined;
  const initialType: RouteType = params.type === 'giro' ? 'giro' : 'boulder';

  const [wall, setWall] = useState<Wall | null>(null);
  const [secondaryWall, setSecondaryWall] = useState<Wall | null>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [existingId, setExistingId] = useState<string | undefined>(routeIdParam);
  const [existingCreatedAt, setExistingCreatedAt] = useState<string | undefined>(
    undefined
  );

  const [routeType, setRouteType] = useState<RouteType>(initialType);
  const [name, setName] = useState('');
  const [gradeFont, setGradeFont] = useState<FontGrade>('6A');
  const [secondaryGradeFont, setSecondaryGradeFont] = useState<
    FontGrade | undefined
  >(undefined);
  const [gradeModalTarget, setGradeModalTarget] = useState<
    'primary' | 'secondary'
  >('primary');
  const [footRule, setFootRule] = useState<FootRule>(
    getDefaultFootRule(initialType)
  );
  const [footRuleTouched, setFootRuleTouched] = useState(Boolean(routeIdParam));
  const [setterName, setSetterName] = useState('');
  const [notes, setNotes] = useState('');
  const [steps, setSteps] = useState<RouteStep[]>([]);

  const [tool, setTool] = useState<CanvasTool>('tap_hold');
  const [metadataExpanded, setMetadataExpanded] = useState(true);
  const [stepsExpanded, setStepsExpanded] = useState(false);
  const [gradeModalVisible, setGradeModalVisible] = useState(false);
  const [selectedHoldId, setSelectedHoldId] = useState<string | null>(null);
  const [selectedStepOrder, setSelectedStepOrder] = useState<number | null>(null);

  const [reuseHoldChoice, setReuseHoldChoice] = useState<{
    hold: Hold;
    existingSteps: RouteStep[];
  } | null>(null);
  const [draftStep, setDraftStep] = useState<StepDraft | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [{ primary, secondary }, wallHolds, existingRoute] =
          await Promise.all([
            getWalls(),
            listHolds(),
            routeIdParam ? getRouteWithSteps(routeIdParam) : Promise.resolve(null),
          ]);

        if (!active) {
          return;
        }

        setWall(primary);
        setSecondaryWall(secondary);
        setHolds(wallHolds);

        if (existingRoute) {
          setExistingId(existingRoute.id);
          setExistingCreatedAt(existingRoute.createdAt);
          setRouteType(existingRoute.type);
          setName(existingRoute.name);
          setGradeFont(existingRoute.gradeFont);
          setSecondaryGradeFont(existingRoute.secondaryGradeFont);
          setFootRule(existingRoute.footRule);
          setFootRuleTouched(true);
          setSetterName(existingRoute.setterName ?? '');
          setNotes(existingRoute.notes ?? '');
          setSteps(sortSteps(existingRoute.steps));
          setMetadataExpanded(false);
        }

        if (wallHolds.length === 0) {
          setTool('lasso');
        }
      } catch (error) {
        console.error('Errore caricamento editor tracciato:', error);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [routeIdParam]);

  const nextStepOrder = useMemo(() => {
    const numbered = steps
      .map((s) => s.stepOrder)
      .filter((order) => order > 0);
    if (numbered.length === 0) {
      return 1;
    }
    return Math.max(...numbered) + 1;
  }, [steps]);

  const handleChangeType = useCallback(
    (nextType: RouteType) => {
      setRouteType(nextType);
      if (nextType !== 'giro') {
        setSecondaryGradeFont(undefined);
      }
      if (!footRuleTouched) {
        setFootRule(getDefaultFootRule(nextType));
      }
      void Haptics.selectionAsync();
    },
    [footRuleTouched]
  );

  const openNewDraftForHold = useCallback(
    (hold: Hold) => {
      setSelectedHoldId(hold.id);
      setSelectedStepOrder(nextStepOrder);
      setDraftStep({
        isNew: true,
        id: makeTempStepId(),
        wallId: hold.wallId,
        holdId: hold.id,
        freehandPath: null,
        stepOrder: nextStepOrder,
        role: steps.length === 0 ? 'start' : 'hand',
        limb: 'any',
        matchRule: 'free',
        note: '',
      });
    },
    [nextStepOrder, steps.length]
  );

  const openEditDraftForStep = useCallback((step: RouteStep) => {
    setSelectedHoldId(step.holdId);
    setSelectedStepOrder(step.stepOrder > 0 ? step.stepOrder : null);
    setDraftStep({
      isNew: false,
      id: step.id,
      wallId: step.wallId ?? WALL_PRIMARY_ID,
      holdId: step.holdId,
      freehandPath: step.freehandPath,
      stepOrder: step.stepOrder,
      role: step.role,
      topGrade: step.topGrade,
      limb: step.limb,
      matchRule: step.matchRule,
      note: step.note ?? '',
    });
  }, []);

  const handleTapHold = useCallback(
    (hold: Hold) => {
      setSelectedHoldId(hold.id);
      if (tool === 'navigate') {
        const firstStep = steps.find((s) => s.holdId === hold.id);
        setSelectedStepOrder(firstStep?.stepOrder ?? null);
        return;
      }

      if (tool !== 'tap_hold') {
        return;
      }

      const existingOnHold = sortSteps(
        steps.filter((step) => step.holdId === hold.id)
      );
      if (existingOnHold.length === 0) {
        openNewDraftForHold(hold);
      } else {
        setReuseHoldChoice({ hold, existingSteps: existingOnHold });
      }
      void Haptics.selectionAsync();
    },
    [openNewDraftForHold, steps, tool]
  );

  const handleTapPoint = useCallback(
    (point: NormalizedPoint) => {
      if (tool === 'navigate') {
        setSelectedHoldId(null);
        setSelectedStepOrder(null);
        return;
      }

      if (tool === 'tap_hold' && holds.length === 0) {
        Alert.alert(
          'Nessuna presa mappata',
          'Usa "Disegno Libero" oppure mappa prima le prese del muro in Muro & Backup.',
          [{ text: 'OK' }]
        );
      }
      void point;
    },
    [holds.length, tool]
  );

  const handleCompleteLasso = useCallback(
    (points: NormalizedPoint[], targetWallId: number) => {
      if (points.length < 3) {
        return;
      }
      setSelectedHoldId(null);
      setSelectedStepOrder(nextStepOrder);
      setDraftStep({
        isNew: true,
        id: makeTempStepId(),
        wallId: targetWallId,
        holdId: null,
        freehandPath: points,
        stepOrder: nextStepOrder,
        role: steps.length === 0 ? 'start' : 'hand',
        limb: 'any',
        matchRule: 'free',
        note: '',
      });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
    [nextStepOrder, steps.length]
  );

  const handleDraftPatch = useCallback(
    (
      patch: Partial<{
        stepOrder: number;
        role: StepRole;
        topGrade: FontGrade | undefined;
        limb: StepLimb;
        matchRule: MatchRule;
        note: string;
      }>
    ) => {
      setDraftStep((prev) => (prev ? { ...prev, ...patch } : prev));
    },
    []
  );

  const handleSaveDraft = useCallback(() => {
    if (!draftStep) {
      return;
    }

    const sanitizedOrder =
      draftStep.stepOrder > 0 ? Math.max(1, Math.round(draftStep.stepOrder)) : 0;
    const trimmedNote = draftStep.note.trim();
    const nextStep: RouteStep = {
      id: draftStep.id,
      routeId: existingId ?? 'draft',
      wallId: draftStep.wallId,
      stepOrder: sanitizedOrder,
      holdId: draftStep.holdId,
      freehandPath: draftStep.freehandPath,
      role: draftStep.role,
      ...(draftStep.role === 'finish' && draftStep.topGrade
        ? { topGrade: draftStep.topGrade }
        : {}),
      limb: draftStep.limb,
      matchRule: draftStep.matchRule,
      ...(trimmedNote.length > 0 ? { note: trimmedNote } : {}),
    };

    setSteps((prev) => {
      const filtered = prev.filter((item) => item.id !== nextStep.id);
      return sortSteps([...filtered, nextStep]);
    });
    setSelectedHoldId(nextStep.holdId);
    setSelectedStepOrder(nextStep.stepOrder);
    setDraftStep(null);
    void Haptics.selectionAsync();
  }, [draftStep, existingId]);

  const handleDeleteDraft = useCallback(() => {
    if (!draftStep) {
      return;
    }
    const targetId = draftStep.id;
    setSteps((prev) => prev.filter((item) => item.id !== targetId));
    setDraftStep(null);
    setSelectedStepOrder(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, [draftStep]);

  const handleSaveRoute = useCallback(async () => {
    if (saving) {
      return;
    }

    const trimmedName = name.trim();
    if (!trimmedName) {
      setMetadataExpanded(true);
      Alert.alert('Nome mancante', 'Inserisci un nome per questo tracciato.');
      return;
    }

    if (steps.length === 0) {
      Alert.alert(
        'Nessun passaggio',
        'Aggiungi almeno una presa o un disegno libero prima di salvare.'
      );
      return;
    }

    setSaving(true);
    try {
      const trimmedSetter = setterName.trim();
      const trimmedNotes = notes.trim();
      await saveRouteWithSteps(
        {
          ...(existingId ? { id: existingId } : {}),
          ...(existingCreatedAt ? { createdAt: existingCreatedAt } : {}),
          type: routeType,
          name: trimmedName,
          gradeFont,
          ...(routeType === 'giro' &&
          secondaryGradeFont &&
          secondaryGradeFont !== gradeFont
            ? { secondaryGradeFont }
            : {}),
          footRule,
          ...(trimmedSetter.length > 0 ? { setterName: trimmedSetter } : {}),
          ...(trimmedNotes.length > 0 ? { notes: trimmedNotes } : {}),
        },
        steps.map((step) => ({
          id: step.id,
          wallId: step.wallId ?? WALL_PRIMARY_ID,
          stepOrder: step.stepOrder,
          holdId: step.holdId,
          freehandPath: step.freehandPath,
          role: step.role,
          ...(step.role === 'finish' && step.topGrade
            ? { topGrade: step.topGrade }
            : {}),
          limb: step.limb,
          matchRule: step.matchRule,
          ...(step.note !== undefined ? { note: step.note } : {}),
        }))
      );
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Impossibile salvare il tracciato.';
      Alert.alert('Errore salvataggio', message);
    } finally {
      setSaving(false);
    }
  }, [
    existingCreatedAt,
    existingId,
    footRule,
    gradeFont,
    name,
    notes,
    routeType,
    router,
    saving,
    secondaryGradeFont,
    setterName,
    steps,
  ]);

  const handleCancel = useCallback(() => {
    if (steps.length > 0 || name.trim().length > 0) {
      Alert.alert(
        'Annulla modifiche',
        'Le modifiche non salvate andranno perse. Vuoi uscire?',
        [
          { text: 'Continua a modificare', style: 'cancel' },
          { text: 'Esci', style: 'destructive', onPress: () => router.back() },
        ]
      );
      return;
    }
    router.back();
  }, [name, router, steps.length]);

  const titleText = existingId
    ? 'Modifica Tracciato'
    : routeType === 'giro'
      ? 'Nuovo Giro'
      : 'Nuovo Boulder';

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <View
        style={[
          styles.header,
          { backgroundColor: colors.card, borderBottomColor: colors.border },
        ]}
      >
        <Pressable onPress={handleCancel} hitSlop={8} style={styles.headerAction}>
          <Text style={[styles.cancelText, { color: colors.mutedText }]}>
            Annulla
          </Text>
        </Pressable>

        <Text numberOfLines={1} style={[styles.headerTitle, { color: colors.text }]}>
          {titleText}
        </Text>

        <Pressable
          disabled={saving || loading}
          onPress={() => {
            void handleSaveRoute();
          }}
          hitSlop={8}
          style={[
            styles.savePill,
            {
              backgroundColor: colors.primary,
              opacity: saving || loading ? 0.5 : 1,
            },
          ]}
        >
          <Text style={styles.savePillText}>
            {saving ? 'Salvo...' : 'Salva'}
          </Text>
        </Pressable>
      </View>

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : !wall || !wall.imageUri ? (
        <View style={styles.centerState}>
          <Text style={[styles.emptyText, { color: colors.text }]}>
            Carica prima una foto del muro in Muro & Backup.
          </Text>
          <Pressable
            onPress={() => router.back()}
            style={[styles.savePill, { backgroundColor: colors.primary }]}
          >
            <Text style={styles.savePillText}>Indietro</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View
            style={[
              styles.metaCard,
              { backgroundColor: colors.card, borderBottomColor: colors.border },
            ]}
          >
            <View style={styles.metaTopRow}>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Nome tracciato (es. Strapiombo 1)"
                placeholderTextColor={colors.mutedText}
                style={[
                  styles.nameInput,
                  {
                    color: colors.text,
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              />

              <Pressable
                onPress={() => {
                  setGradeModalTarget('primary');
                  setGradeModalVisible(true);
                }}
                style={[
                  styles.gradeSelector,
                  { backgroundColor: colors.primary },
                ]}
              >
                <Text style={styles.gradeSelectorText}>{gradeFont} ▾</Text>
              </Pressable>

              {routeType === 'giro' ? (
                <Pressable
                  onPress={() => {
                    setGradeModalTarget('secondary');
                    setGradeModalVisible(true);
                  }}
                  style={[
                    styles.gradeSelector,
                    {
                      backgroundColor: secondaryGradeFont
                        ? colors.primary
                        : colors.surface,
                      borderWidth: secondaryGradeFont ? 0 : 1,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.gradeSelectorText,
                      {
                        color: secondaryGradeFont ? '#FFFFFF' : colors.text,
                      },
                    ]}
                  >
                    {secondaryGradeFont ? `${secondaryGradeFont} ▾` : '+2°'}
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                onPress={() => setMetadataExpanded((prev) => !prev)}
                style={[
                  styles.collapseButton,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.collapseButtonText, { color: colors.text }]}>
                  {metadataExpanded ? '▲' : '▼'}
                </Text>
              </Pressable>
            </View>

            {metadataExpanded ? (
              <View style={styles.metaDetails}>
                <View style={styles.metaRow}>
                  <Text style={[styles.metaLabel, { color: colors.mutedText }]}>
                    Tipo
                  </Text>
                  <View style={styles.pillRow}>
                    {(['boulder', 'giro'] as const).map((t) => {
                      const active = routeType === t;
                      return (
                        <Pressable
                          key={t}
                          onPress={() => handleChangeType(t)}
                          style={[
                            styles.smallChip,
                            {
                              backgroundColor: active
                                ? colors.primary
                                : colors.surface,
                              borderColor: active
                                ? colors.primary
                                : colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              { color: active ? '#FFFFFF' : colors.text },
                            ]}
                          >
                            {ROUTE_TYPE_LABELS[t]}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.metaRow}>
                  <Text style={[styles.metaLabel, { color: colors.mutedText }]}>
                    Piedi
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.pillRow}
                  >
                    {(['obligated', 'free', 'marked_only'] as const).map((rule) => {
                      const active = footRule === rule;
                      return (
                        <Pressable
                          key={rule}
                          onPress={() => {
                            setFootRule(rule);
                            setFootRuleTouched(true);
                            void Haptics.selectionAsync();
                          }}
                          style={[
                            styles.smallChip,
                            {
                              backgroundColor: active
                                ? colors.primary
                                : colors.surface,
                              borderColor: active
                                ? colors.primary
                                : colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              { color: active ? '#FFFFFF' : colors.text },
                            ]}
                          >
                            {FOOT_RULE_LABELS[rule]}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>

                <TextInput
                  value={setterName}
                  onChangeText={setSetterName}
                  placeholder="Tracciatore (opzionale, es. Lorenzo)"
                  placeholderTextColor={colors.mutedText}
                  maxLength={60}
                  style={[
                    styles.notesInput,
                    {
                      color: colors.text,
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                />

                <View style={styles.commentsField}>
                  <Text
                    style={[styles.commentsLabel, { color: colors.mutedText }]}
                  >
                    Commenti / Note
                  </Text>
                  <TextInput
                    value={notes}
                    onChangeText={setNotes}
                    placeholder="Commenti / Note (opzionale, es. partenza seduto, beta...)"
                    placeholderTextColor={colors.mutedText}
                    multiline
                    numberOfLines={3}
                    textAlignVertical="top"
                    maxLength={500}
                    style={[
                      styles.commentsTextarea,
                      {
                        color: colors.text,
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  />
                </View>
              </View>
            ) : null}
          </View>

          <View style={styles.canvasWrapper}>
            <WallCanvas
              wall={wall}
              secondaryWall={secondaryWall}
              holds={holds}
              steps={steps}
              mode="edit_route"
              tool={tool}
              selectedHoldId={selectedHoldId}
              selectedStepOrder={selectedStepOrder}
              onTapPoint={(pt) => handleTapPoint(pt)}
              onTapHold={handleTapHold}
              onCompleteLasso={handleCompleteLasso}
            />
          </View>

          <View
            style={[
              styles.bottomPanel,
              { backgroundColor: colors.card, borderTopColor: colors.border },
            ]}
          >
            <View style={styles.toolSwitchRow}>
              {(
                [
                  { id: 'navigate', label: 'Naviga' },
                  { id: 'tap_hold', label: 'Tocca Presa' },
                  { id: 'lasso', label: 'Disegno Libero' },
                ] as const
              ).map((item) => {
                const active = tool === item.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => {
                      setTool(item.id);
                      void Haptics.selectionAsync();
                    }}
                    style={[
                      styles.toolButton,
                      {
                        backgroundColor: active ? colors.primary : colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.toolButtonText,
                        { color: active ? '#FFFFFF' : colors.text },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.stepsHeaderRow}>
              <Text style={[styles.stepsTitle, { color: colors.text }]}>
                Sequenza passaggi ({steps.length})
              </Text>
              {steps.length > 0 ? (
                <Pressable onPress={() => setStepsExpanded((prev) => !prev)}>
                  <Text style={[styles.stepsToggle, { color: colors.primary }]}>
                    {stepsExpanded ? 'Riduci' : 'Espandi'}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {steps.length === 0 ? (
              <Text style={[styles.noStepsText, { color: colors.mutedText }]}>
                {holds.length > 0
                  ? 'Tocca una presa mappata o disegna a mano libera per aggiungere il passo #1.'
                  : 'Usa Disegno Libero per tracciare il primo passaggio sulla foto.'}
              </Text>
            ) : (
              <ScrollView
                style={stepsExpanded ? styles.stepsListExpanded : styles.stepsListCompact}
                contentContainerStyle={styles.stepsListContent}
              >
                {steps.map((step) => {
                  const roleColor = HOLD_ROLE_COLORS[step.role];
                  const limbTag = STEP_LIMB_TAGS[step.limb];
                  const matchSymbol = MATCH_RULE_SYMBOLS[step.matchRule];
                  const isSelected =
                    step.stepOrder > 0 && selectedStepOrder === step.stepOrder;

                  return (
                    <Pressable
                      key={step.id}
                      onPress={() => openEditDraftForStep(step)}
                      style={[
                        styles.stepRow,
                        {
                          backgroundColor: isSelected
                            ? colors.surface
                            : colors.background,
                          borderColor: isSelected ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.stepOrderBadge,
                          { backgroundColor: roleColor },
                        ]}
                      >
                        <Text style={styles.stepOrderText}>
                          {step.role === 'finish' && step.topGrade
                            ? step.topGrade
                            : step.stepOrder > 0
                              ? step.stepOrder
                              : '•'}
                        </Text>
                      </View>

                      <View style={styles.stepInfo}>
                        <Text
                          numberOfLines={1}
                          style={[styles.stepPrimaryText, { color: colors.text }]}
                        >
                          {STEP_ROLE_LABELS[step.role]}
                          {limbTag ? ` · ${limbTag}` : ''}
                          {matchSymbol ? ` · ${matchSymbol}` : ''}
                          {step.freehandPath ? ' · Disegno libero' : ''}
                        </Text>
                        {step.note ? (
                          <Text
                            numberOfLines={1}
                            style={[styles.stepNoteText, { color: colors.mutedText }]}
                          >
                            {step.note}
                          </Text>
                        ) : null}
                      </View>

                      <Text style={[styles.editLinkText, { color: colors.primary }]}>
                        Modifica
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </>
      )}

      <Modal
        visible={gradeModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setGradeModalVisible(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setGradeModalVisible(false)}
        >
          <Pressable
            style={[
              styles.gradeModalCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              {gradeModalTarget === 'secondary'
                ? 'Seleziona 2° Grado Font'
                : 'Seleziona Grado Font'}
            </Text>
            {gradeModalTarget === 'secondary' && secondaryGradeFont ? (
              <Pressable
                onPress={() => {
                  setSecondaryGradeFont(undefined);
                  setGradeModalVisible(false);
                  void Haptics.selectionAsync();
                }}
                style={[
                  styles.choiceSecondaryButton,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    marginBottom: 8,
                  },
                ]}
              >
                <Text style={[styles.choiceSecondaryText, { color: colors.danger }]}>
                  Rimuovi 2° grado
                </Text>
              </Pressable>
            ) : null}
            <View style={styles.gradeGrid}>
              {FONT_GRADES.map((grade) => {
                const active =
                  gradeModalTarget === 'secondary'
                    ? secondaryGradeFont === grade
                    : gradeFont === grade;
                return (
                  <Pressable
                    key={grade}
                    onPress={() => {
                      if (gradeModalTarget === 'secondary') {
                        setSecondaryGradeFont(
                          grade === gradeFont ? undefined : grade
                        );
                      } else {
                        setGradeFont(grade);
                      }
                      setGradeModalVisible(false);
                      void Haptics.selectionAsync();
                    }}
                    style={[
                      styles.gradeGridItem,
                      {
                        backgroundColor: active ? colors.primary : colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.gradeGridText,
                        { color: active ? '#FFFFFF' : colors.text },
                      ]}
                    >
                      {grade}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={reuseHoldChoice !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setReuseHoldChoice(null)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setReuseHoldChoice(null)}
        >
          <Pressable
            style={[
              styles.choiceModalCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              Presa già assegnata
            </Text>
            <Text style={[styles.modalSubtitle, { color: colors.mutedText }]}>
              Puoi aggiungere un nuovo passaggio su questa presa oppure modificarne uno esistente.
            </Text>

            <Pressable
              onPress={() => {
                const hold = reuseHoldChoice?.hold;
                setReuseHoldChoice(null);
                if (hold) {
                  openNewDraftForHold(hold);
                }
              }}
              style={[
                styles.choicePrimaryButton,
                { backgroundColor: colors.primary },
              ]}
            >
              <Text style={styles.choicePrimaryButtonText}>
                + Aggiungi passaggio (#{nextStepOrder})
              </Text>
            </Pressable>

            {reuseHoldChoice?.existingSteps.map((step) => (
              <Pressable
                key={step.id}
                onPress={() => {
                  setReuseHoldChoice(null);
                  openEditDraftForStep(step);
                }}
                style={[
                  styles.choiceSecondaryButton,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.choiceSecondaryText, { color: colors.text }]}>
                  {step.stepOrder > 0
                    ? `Modifica passaggio #${step.stepOrder} (${STEP_ROLE_LABELS[step.role]})`
                    : `Modifica passaggio senza numero (${STEP_ROLE_LABELS[step.role]})`}
                </Text>
              </Pressable>
            ))}

            <Pressable
              onPress={() => setReuseHoldChoice(null)}
              style={styles.choiceCancelButton}
            >
              <Text style={[styles.choiceCancelText, { color: colors.mutedText }]}>
                Annulla
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={draftStep !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setDraftStep(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <ScrollView
            contentContainerStyle={styles.stepModalScroll}
            keyboardShouldPersistTaps="handled"
          >
            {draftStep ? (
              <View
                style={[
                  styles.stepFormCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <StepRuleForm
                  stepOrder={draftStep.stepOrder}
                  suggestedOrder={nextStepOrder}
                  role={draftStep.role}
                  topGrade={draftStep.topGrade}
                  suggestedTopGrades={
                    secondaryGradeFont && secondaryGradeFont !== gradeFont
                      ? [gradeFont, secondaryGradeFont]
                      : [gradeFont]
                  }
                  limb={draftStep.limb}
                  matchRule={draftStep.matchRule}
                  note={draftStep.note}
                  onChange={handleDraftPatch}
                  onSave={handleSaveDraft}
                  onDelete={draftStep.isNew ? undefined : handleDeleteDraft}
                  onCancel={() => setDraftStep(null)}
                />
              </View>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  headerAction: {
    minWidth: 68,
    paddingVertical: 4,
  },
  cancelText: {
    fontSize: 15,
    fontWeight: '600',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '800',
  },
  savePill: {
    minWidth: 68,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
    alignItems: 'center',
  },
  savePillText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 14,
  },
  emptyText: {
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  metaCard: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  metaTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nameInput: {
    flex: 1,
    minHeight: 40,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    fontSize: 14,
    fontWeight: '600',
  },
  gradeSelector: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradeSelectorText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  collapseButton: {
    width: 36,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  collapseButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  metaDetails: {
    gap: 8,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  metaLabel: {
    fontSize: 12,
    fontWeight: '700',
    width: 36,
  },
  pillRow: {
    flexDirection: 'row',
    gap: 6,
  },
  smallChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  smallChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  notesInput: {
    minHeight: 38,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    fontSize: 13,
  },
  commentsField: {
    gap: 4,
  },
  commentsLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  commentsTextarea: {
    minHeight: 74,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    fontSize: 13,
  },
  canvasWrapper: {
    flex: 1,
    backgroundColor: '#000000',
  },
  bottomPanel: {
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 8,
  },
  toolSwitchRow: {
    flexDirection: 'row',
    gap: 8,
  },
  toolButton: {
    flex: 1,
    minHeight: 38,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  toolButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  stepsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepsTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  stepsToggle: {
    fontSize: 13,
    fontWeight: '700',
  },
  noStepsText: {
    fontSize: 12,
    paddingBottom: 4,
  },
  stepsListCompact: {
    maxHeight: 112,
  },
  stepsListExpanded: {
    maxHeight: 220,
  },
  stepsListContent: {
    gap: 6,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 10,
  },
  stepOrderBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepOrderText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  stepInfo: {
    flex: 1,
    gap: 1,
  },
  stepPrimaryText: {
    fontSize: 13,
    fontWeight: '700',
  },
  stepNoteText: {
    fontSize: 11,
  },
  editLinkText: {
    fontSize: 12,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    padding: 20,
  },
  gradeModalCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
  modalSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  gradeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'center',
  },
  gradeGridItem: {
    width: 58,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradeGridText: {
    fontSize: 14,
    fontWeight: '700',
  },
  choiceModalCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  choicePrimaryButton: {
    minHeight: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  choicePrimaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  choiceSecondaryButton: {
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  choiceSecondaryText: {
    fontSize: 14,
    fontWeight: '600',
  },
  choiceCancelButton: {
    paddingVertical: 8,
    alignItems: 'center',
  },
  choiceCancelText: {
    fontSize: 14,
    fontWeight: '600',
  },
  stepModalScroll: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  stepFormCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
});
