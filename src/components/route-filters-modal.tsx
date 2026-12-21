import * as Haptics from 'expo-haptics';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GradeRangeWheel } from '@/components/grade-range-wheel';
import { WallCanvas } from '@/components/wall-canvas';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from '@/screens/shared/icons';
import type {
  FontGrade,
  Hold,
  Route,
  RouteStep,
  RouteType,
  Wall,
} from '@/types/climbing';
import {
  applyRouteFilters,
  DEFAULT_ROUTE_FILTERS,
  type HoldFilterMode,
  type RouteFiltersState,
  type RouteSortBy,
} from '@/utils/route-filters';

export interface RouteFiltersModalProps {
  visible: boolean;
  type: RouteType;
  allRoutes: readonly Route[];
  availableSetters: readonly string[];
  wall: Wall | null;
  leftWall?: Wall | null;
  secondaryWall: Wall | null;
  holds: readonly Hold[];
  routeHoldIds: Record<string, readonly string[]>;
  searchQuery: string;
  myDeviceId?: string;
  myDefaultSetterName?: string;
  initialFilters: RouteFiltersState;
  onApply: (nextFilters: RouteFiltersState) => void;
  onClose: () => void;
}

type ActiveSubView = 'main' | 'setters' | 'holds';

const BG_PRIMARY = '#181A22';
const BG_CARD = '#12141A';
const BG_FOOTER = '#13151B';
const BORDER_CARD = '#252936';
const BORDER_DIVIDER = '#222633';
const BORDER_FOOTER = '#232735';
const CRIMSON = '#EC1C3E';
const MUTED_PILL = '#4E5468';
const TEXT_MUTED = '#9CA3AF';

function cloneFilters(filters: RouteFiltersState): RouteFiltersState {
  return {
    ...filters,
    setters: [...filters.setters],
    holdIds: [...filters.holdIds],
  };
}

function normalizeSetterKey(value: string): string {
  return value.trim().toLowerCase();
}

export function RouteFiltersModal({
  visible,
  type,
  allRoutes,
  availableSetters,
  wall,
  leftWall = null,
  secondaryWall,
  holds,
  routeHoldIds,
  searchQuery,
  myDeviceId,
  myDefaultSetterName,
  initialFilters,
  onApply,
  onClose,
}: RouteFiltersModalProps) {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<RouteFiltersState>(() =>
    cloneFilters(initialFilters)
  );
  const [activeSubView, setActiveSubView] = useState<ActiveSubView>('main');
  const [openCycle, setOpenCycle] = useState(0);

  useEffect(() => {
    if (visible) {
      setDraft(cloneFilters(initialFilters));
      setActiveSubView('main');
      setOpenCycle((prev) => prev + 1);
    }
  }, [visible, initialFilters]);

  const liveMatchCount = useMemo(
    () =>
      applyRouteFilters(allRoutes, draft, {
        searchQuery,
        routeHoldIds,
        myDeviceId,
        myDefaultSetterName,
      }).length,
    [
      allRoutes,
      draft,
      searchQuery,
      routeHoldIds,
      myDeviceId,
      myDefaultSetterName,
    ]
  );

  const mutableHolds = useMemo(() => [...holds], [holds]);

  const syntheticSteps = useMemo<RouteStep[]>(() => {
    if (draft.holdIds.length === 0) {
      return [];
    }
    const holdWallById = new Map<string, number>();
    for (const hold of holds) {
      holdWallById.set(hold.id, hold.wallId);
    }
    return draft.holdIds.map((holdId) => ({
      id: `filter-hold-${holdId}`,
      routeId: 'filter-preview',
      wallId: holdWallById.get(holdId),
      stepOrder: 0,
      holdId,
      freehandPath: null,
      role: 'hand',
      limb: 'any',
      matchRule: 'free',
    }));
  }, [draft.holdIds, holds]);

  const selectedSetterKeys = useMemo(
    () => new Set(draft.setters.map(normalizeSetterKey)),
    [draft.setters]
  );

  const handleHardwareBack = useCallback(() => {
    if (activeSubView !== 'main') {
      setActiveSubView('main');
      return;
    }
    onClose();
  }, [activeSubView, onClose]);

  const handleResetAll = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setDraft(cloneFilters(DEFAULT_ROUTE_FILTERS));
  }, []);

  const handleChangeGradeRange = useCallback(
    (minGrade: FontGrade, maxGrade: FontGrade) => {
      setDraft((prev) => ({
        ...prev,
        minGrade,
        maxGrade,
      }));
    },
    []
  );

  const handleToggleSort = useCallback((target: Exclude<RouteSortBy, 'recent'>) => {
    void Haptics.selectionAsync();
    setDraft((prev) => ({
      ...prev,
      sortBy: prev.sortBy === target ? 'recent' : target,
    }));
  }, []);

  const handleToggleNotCompleted = useCallback((nextValue: boolean) => {
    void Haptics.selectionAsync();
    setDraft((prev) => ({
      ...prev,
      onlyNotCompleted: nextValue,
      onlyCompleted: nextValue ? false : prev.onlyCompleted,
    }));
  }, []);

  const handleToggleFavorites = useCallback((nextValue: boolean) => {
    void Haptics.selectionAsync();
    setDraft((prev) => ({
      ...prev,
      onlyFavorites: nextValue,
    }));
  }, []);

  const handleToggleCompleted = useCallback((nextValue: boolean) => {
    void Haptics.selectionAsync();
    setDraft((prev) => ({
      ...prev,
      onlyCompleted: nextValue,
      onlyNotCompleted: nextValue ? false : prev.onlyNotCompleted,
    }));
  }, []);

  const handleToggleCreatedByMe = useCallback((nextValue: boolean) => {
    void Haptics.selectionAsync();
    setDraft((prev) => ({
      ...prev,
      onlyCreatedByMe: nextValue,
    }));
  }, []);

  const handleToggleOnlyProjects = useCallback((nextValue: boolean) => {
    void Haptics.selectionAsync();
    setDraft((prev) => ({
      ...prev,
      onlyProjects: nextValue,
    }));
  }, []);

  const handleToggleSetter = useCallback((setterName: string) => {
    void Haptics.selectionAsync();
    const key = normalizeSetterKey(setterName);
    setDraft((prev) => {
      const exists = prev.setters.some((item) => normalizeSetterKey(item) === key);
      const nextSetters = exists
        ? prev.setters.filter((item) => normalizeSetterKey(item) !== key)
        : [...prev.setters, setterName];
      return {
        ...prev,
        setters: nextSetters,
      };
    });
  }, []);

  const handleClearSetters = useCallback(() => {
    void Haptics.selectionAsync();
    setDraft((prev) => ({
      ...prev,
      setters: [],
    }));
  }, []);

  const handleToggleHold = useCallback((hold: Hold) => {
    void Haptics.selectionAsync();
    setDraft((prev) => {
      const exists = prev.holdIds.includes(hold.id);
      const nextHoldIds = exists
        ? prev.holdIds.filter((id) => id !== hold.id)
        : [...prev.holdIds, hold.id];
      return {
        ...prev,
        holdIds: nextHoldIds,
      };
    });
  }, []);

  const handleClearHolds = useCallback(() => {
    void Haptics.selectionAsync();
    setDraft((prev) => ({
      ...prev,
      holdIds: [],
    }));
  }, []);

  const handleSetHoldMode = useCallback((mode: HoldFilterMode) => {
    void Haptics.selectionAsync();
    setDraft((prev) => ({
      ...prev,
      holdFilterMode: mode,
    }));
  }, []);

  const handleApplyPress = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onApply(cloneFilters(draft));
  }, [draft, onApply]);

  const settersSummary = useMemo(() => {
    if (draft.setters.length === 0) {
      return '';
    }
    if (draft.setters.length === 1) {
      return draft.setters[0];
    }
    return `${draft.setters.length} selezionati`;
  }, [draft.setters]);

  const holdsSummary = useMemo(() => {
    if (draft.holdIds.length === 0) {
      return '';
    }
    return `${draft.holdIds.length} ${draft.holdIds.length === 1 ? 'presa' : 'prese'}`;
  }, [draft.holdIds.length]);

  const entityPluralLabel = type === 'boulder' ? 'Boulder' : 'Giri';
  const mainHeaderTitle = `${liveMatchCount} ${entityPluralLabel}`;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleHardwareBack}
    >
      <GestureHandlerRootView style={styles.root}>
        <StatusBar style="light" />

        {activeSubView === 'main' ? (
          <View style={styles.screen}>
            <View style={[styles.headerBar, { paddingTop: insets.top }]}>
              <View style={styles.headerRow}>
                <Pressable
                  onPress={onClose}
                  style={({ pressed }) => [
                    styles.headerLeftAction,
                    pressed && styles.pressedOpacity,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Annulla filtri"
                >
                  <Text style={styles.cancelText}>Annulla</Text>
                </Pressable>

                <Text
                  style={styles.headerTitle}
                  numberOfLines={1}
                  accessibilityRole="header"
                >
                  {mainHeaderTitle}
                </Text>

                <Pressable
                  onPress={handleResetAll}
                  style={({ pressed }) => [
                    styles.headerRightAction,
                    pressed && styles.pressedOpacity,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancella tutti i filtri"
                >
                  <Text style={styles.clearAllText}>Cancella tutto</Text>
                </Pressable>
              </View>
            </View>

            <ScrollView
              style={styles.scroll}
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollContent}
            >
              <Text
                style={[
                  styles.gradeSectionLabel,
                  draft.onlyProjects && styles.gradeSectionLabelDisabled,
                ]}
              >
                {draft.onlyProjects
                  ? 'Filtra per grado (disattivato per Solo progetti)'
                  : 'Filtra per grado'}
              </Text>

              <View
                pointerEvents={draft.onlyProjects ? 'none' : 'auto'}
                style={draft.onlyProjects ? styles.gradeWheelDisabled : undefined}
                accessibilityElementsHidden={draft.onlyProjects}
                importantForAccessibility={
                  draft.onlyProjects ? 'no-hide-descendants' : 'auto'
                }
              >
                <GradeRangeWheel
                  key={openCycle}
                  minGrade={draft.minGrade}
                  maxGrade={draft.maxGrade}
                  onChangeRange={handleChangeGradeRange}
                />
              </View>

              <View style={styles.sortCard}>
                <Text style={styles.sortTitle}>Ordina per</Text>
                <View style={styles.sortRow}>
                  <Pressable
                    onPress={() => handleToggleSort('easiest')}
                    style={({ pressed }) => [
                      styles.sortPill,
                      draft.sortBy === 'easiest'
                        ? styles.sortPillActive
                        : styles.sortPillInactive,
                      pressed && styles.pressedOpacity,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: draft.sortBy === 'easiest' }}
                  >
                    <Text style={styles.sortPillText} numberOfLines={1}>
                      Dal più facile
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => handleToggleSort('hardest')}
                    style={({ pressed }) => [
                      styles.sortPill,
                      draft.sortBy === 'hardest'
                        ? styles.sortPillActive
                        : styles.sortPillInactive,
                      pressed && styles.pressedOpacity,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: draft.sortBy === 'hardest' }}
                  >
                    <Text style={styles.sortPillText} numberOfLines={1}>
                      Dal più difficile
                    </Text>
                  </Pressable>
                </View>
              </View>

              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync();
                  setActiveSubView('setters');
                }}
                style={({ pressed }) => [
                  styles.navRowCard,
                  pressed && styles.pressedCard,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Tracciatori"
              >
                <Text style={styles.rowTitle}>Tracciatori</Text>
                <View style={styles.rowRight}>
                  {settersSummary ? (
                    <Text style={styles.rowSummary} numberOfLines={1}>
                      {settersSummary}
                    </Text>
                  ) : null}
                  <ChevronRightIcon size={18} color={TEXT_MUTED} />
                </View>
              </Pressable>

              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync();
                  setActiveSubView('holds');
                }}
                style={({ pressed }) => [
                  styles.navRowCard,
                  pressed && styles.pressedCard,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Filtra per prese"
              >
                <Text style={styles.rowTitle}>Filtra per prese</Text>
                <View style={styles.rowRight}>
                  {holdsSummary ? (
                    <Text style={styles.rowSummary} numberOfLines={1}>
                      {holdsSummary}
                    </Text>
                  ) : null}
                  <ChevronRightIcon size={18} color={TEXT_MUTED} />
                </View>
              </Pressable>

              <View style={styles.switchCard}>
                <View style={[styles.switchRow, styles.switchRowBorder]}>
                  <Pressable
                    onPress={() => handleToggleNotCompleted(!draft.onlyNotCompleted)}
                    style={styles.switchLabelPressable}
                  >
                    <Text style={styles.switchLabel}>Non chiusi</Text>
                  </Pressable>
                  <Switch
                    value={draft.onlyNotCompleted}
                    onValueChange={handleToggleNotCompleted}
                    trackColor={{ false: MUTED_PILL, true: CRIMSON }}
                    thumbColor="#FFFFFF"
                    ios_backgroundColor={MUTED_PILL}
                    accessibilityLabel="Non chiusi"
                  />
                </View>

                <View style={[styles.switchRow, styles.switchRowBorder]}>
                  <Pressable
                    onPress={() => handleToggleFavorites(!draft.onlyFavorites)}
                    style={styles.switchLabelPressable}
                  >
                    <Text style={styles.switchLabel}>Preferiti</Text>
                  </Pressable>
                  <Switch
                    value={draft.onlyFavorites}
                    onValueChange={handleToggleFavorites}
                    trackColor={{ false: MUTED_PILL, true: CRIMSON }}
                    thumbColor="#FFFFFF"
                    ios_backgroundColor={MUTED_PILL}
                    accessibilityLabel="Preferiti"
                  />
                </View>

                <View style={[styles.switchRow, styles.switchRowBorder]}>
                  <Pressable
                    onPress={() => handleToggleCompleted(!draft.onlyCompleted)}
                    style={styles.switchLabelPressable}
                  >
                    <Text style={styles.switchLabel}>Chiusi</Text>
                  </Pressable>
                  <Switch
                    value={draft.onlyCompleted}
                    onValueChange={handleToggleCompleted}
                    trackColor={{ false: MUTED_PILL, true: CRIMSON }}
                    thumbColor="#FFFFFF"
                    ios_backgroundColor={MUTED_PILL}
                    accessibilityLabel="Chiusi"
                  />
                </View>

                <View style={[styles.switchRow, styles.switchRowBorder]}>
                  <Pressable
                    onPress={() => handleToggleCreatedByMe(!draft.onlyCreatedByMe)}
                    style={styles.switchLabelPressable}
                  >
                    <Text style={styles.switchLabel}>Creati da me</Text>
                  </Pressable>
                  <Switch
                    value={draft.onlyCreatedByMe}
                    onValueChange={handleToggleCreatedByMe}
                    trackColor={{ false: MUTED_PILL, true: CRIMSON }}
                    thumbColor="#FFFFFF"
                    ios_backgroundColor={MUTED_PILL}
                    accessibilityLabel="Creati da me"
                  />
                </View>

                <View style={styles.switchRow}>
                  <Pressable
                    onPress={() => handleToggleOnlyProjects(!draft.onlyProjects)}
                    style={styles.switchLabelPressable}
                  >
                    <Text style={styles.switchLabel}>Solo progetti (?)</Text>
                  </Pressable>
                  <Switch
                    value={draft.onlyProjects}
                    onValueChange={handleToggleOnlyProjects}
                    trackColor={{ false: MUTED_PILL, true: CRIMSON }}
                    thumbColor="#FFFFFF"
                    ios_backgroundColor={MUTED_PILL}
                    accessibilityLabel="Solo progetti (?)"
                  />
                </View>
              </View>
            </ScrollView>

            <View
              style={[
                styles.footer,
                { paddingBottom: Math.max(18, insets.bottom + 8) },
              ]}
            >
              <Pressable
                onPress={handleApplyPress}
                style={({ pressed }) => [
                  styles.applyPill,
                  pressed && styles.pressedOpacity,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Applica filtri"
              >
                <Text style={styles.applyPillText}>Applica</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {activeSubView === 'setters' ? (
          <View style={styles.screen}>
            <View
              style={[
                styles.headerBar,
                styles.subHeaderBar,
                { paddingTop: insets.top },
              ]}
            >
              <View style={styles.headerRow}>
                <Pressable
                  onPress={() => setActiveSubView('main')}
                  style={({ pressed }) => [
                    styles.backButton,
                    pressed && styles.pressedOpacity,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Torna ai filtri"
                >
                  <ChevronLeftIcon size={20} color={TEXT_MUTED} />
                  <Text style={styles.backText}>Indietro</Text>
                </Pressable>

                <Text
                  style={styles.headerTitle}
                  numberOfLines={1}
                  accessibilityRole="header"
                >
                  Tracciatori
                </Text>

                <Pressable
                  onPress={handleClearSetters}
                  style={({ pressed }) => [
                    styles.headerRightAction,
                    pressed && styles.pressedOpacity,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Azzera tracciatori"
                >
                  <Text style={styles.clearAllText}>Azzera</Text>
                </Pressable>
              </View>
            </View>

            {availableSetters.length === 0 ? (
              <View style={styles.emptyStateContainer}>
                <Text style={styles.emptyStateTitle}>
                  Nessun tracciatore disponibile
                </Text>
                <Text style={styles.emptyStateSubtitle}>
                  Quando salvi un percorso con il nome del tracciatore apparirà
                  qui per il filtro.
                </Text>
              </View>
            ) : (
              <ScrollView
                style={styles.scroll}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.settersScrollContent}
              >
                <View style={styles.settersCard}>
                  {availableSetters.map((setterName, index) => {
                    const isSelected = selectedSetterKeys.has(
                      normalizeSetterKey(setterName)
                    );
                    const isLast = index === availableSetters.length - 1;
                    return (
                      <Pressable
                        key={setterName}
                        onPress={() => handleToggleSetter(setterName)}
                        style={({ pressed }) => [
                          styles.setterRow,
                          !isLast && styles.switchRowBorder,
                          pressed && styles.pressedCard,
                        ]}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: isSelected }}
                        accessibilityLabel={setterName}
                      >
                        <Text style={styles.setterName} numberOfLines={1}>
                          {setterName}
                        </Text>
                        <View
                          style={[
                            styles.checkCircle,
                            isSelected
                              ? styles.checkCircleSelected
                              : styles.checkCircleUnselected,
                          ]}
                        >
                          {isSelected ? (
                            <CheckIcon size={14} color="#FFFFFF" />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
            )}

            <View
              style={[
                styles.footer,
                { paddingBottom: Math.max(18, insets.bottom + 8) },
              ]}
            >
              <Pressable
                onPress={() => setActiveSubView('main')}
                style={({ pressed }) => [
                  styles.applyPill,
                  pressed && styles.pressedOpacity,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Conferma tracciatori"
              >
                <Text style={styles.applyPillText}>Conferma</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {activeSubView === 'holds' ? (
          <View style={styles.screen}>
            <View
              style={[
                styles.headerBar,
                styles.subHeaderBar,
                { paddingTop: insets.top },
              ]}
            >
              <View style={styles.headerRow}>
                <Pressable
                  onPress={() => setActiveSubView('main')}
                  style={({ pressed }) => [
                    styles.backButton,
                    pressed && styles.pressedOpacity,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Torna ai filtri"
                >
                  <ChevronLeftIcon size={20} color={TEXT_MUTED} />
                  <Text style={styles.backText}>Indietro</Text>
                </Pressable>

                <Text
                  style={styles.headerTitle}
                  numberOfLines={1}
                  accessibilityRole="header"
                >
                  {`Filtra per prese (${draft.holdIds.length})`}
                </Text>

                <Pressable
                  onPress={handleClearHolds}
                  style={({ pressed }) => [
                    styles.headerRightAction,
                    pressed && styles.pressedOpacity,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Azzera prese selezionate"
                >
                  <Text style={styles.clearAllText}>Azzera</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.holdsCanvasContainer}>
              {wall?.imageUri ? (
                <>
                  <WallCanvas
                    wall={wall}
                    leftWall={leftWall}
                    secondaryWall={secondaryWall}
                    holds={mutableHolds}
                    steps={syntheticSteps}
                    mode="edit_route"
                    tool="tap_hold"
                    onTapHold={handleToggleHold}
                  />
                  {holds.length === 0 ? (
                    <View
                      pointerEvents="none"
                      style={styles.holdsOverlayBanner}
                    >
                      <Text style={styles.holdsOverlayBannerText}>
                        Nessuna presa mappata sul muro
                      </Text>
                    </View>
                  ) : null}
                </>
              ) : (
                <View style={styles.emptyStateContainer}>
                  <Text style={styles.emptyStateTitle}>
                    Foto del muro non configurata
                  </Text>
                  <Text style={styles.emptyStateSubtitle}>
                    Aggiungi la foto del muro e mappa le prese dalla scheda Muro
                    per filtrare i percorsi per presa.
                  </Text>
                </View>
              )}
            </View>

            <View
              style={[
                styles.holdsFooter,
                { paddingBottom: Math.max(14, insets.bottom + 8) },
              ]}
            >
              <View style={styles.holdModeSegmented}>
                <Pressable
                  onPress={() => handleSetHoldMode('all')}
                  style={({ pressed }) => [
                    styles.holdModeOption,
                    draft.holdFilterMode === 'all' &&
                      styles.holdModeOptionActive,
                    pressed && styles.pressedOpacity,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: draft.holdFilterMode === 'all' }}
                >
                  <Text
                    style={[
                      styles.holdModeOptionText,
                      draft.holdFilterMode === 'all' &&
                        styles.holdModeOptionTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    Tutte (AND)
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => handleSetHoldMode('any')}
                  style={({ pressed }) => [
                    styles.holdModeOption,
                    draft.holdFilterMode === 'any' &&
                      styles.holdModeOptionActive,
                    pressed && styles.pressedOpacity,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: draft.holdFilterMode === 'any' }}
                >
                  <Text
                    style={[
                      styles.holdModeOptionText,
                      draft.holdFilterMode === 'any' &&
                        styles.holdModeOptionTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    Almeno una (OR)
                  </Text>
                </Pressable>
              </View>

              <Pressable
                onPress={() => setActiveSubView('main')}
                style={({ pressed }) => [
                  styles.applyPill,
                  pressed && styles.pressedOpacity,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Conferma selezione prese"
              >
                <Text style={styles.applyPillText}>Fatto</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: BG_PRIMARY,
  },
  screen: {
    flex: 1,
    backgroundColor: BG_PRIMARY,
  },
  headerBar: {
    backgroundColor: BG_PRIMARY,
  },
  subHeaderBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: BORDER_FOOTER,
  },
  headerRow: {
    minHeight: 52,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerLeftAction: {
    minHeight: 44,
    minWidth: 76,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  headerRightAction: {
    minHeight: 44,
    minWidth: 76,
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingHorizontal: 4,
  },
  backButton: {
    minHeight: 44,
    minWidth: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingRight: 6,
  },
  cancelText: {
    color: TEXT_MUTED,
    fontSize: 16,
    fontWeight: '500',
  },
  backText: {
    color: TEXT_MUTED,
    fontSize: 15,
    fontWeight: '600',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  clearAllText: {
    color: CRIMSON,
    fontSize: 15,
    fontWeight: '600',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 24,
  },
  gradeSectionLabel: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
    color: TEXT_MUTED,
    fontSize: 14,
    fontWeight: '600',
  },
  gradeSectionLabelDisabled: {
    color: '#6B7280',
  },
  gradeWheelDisabled: {
    opacity: 0.36,
  },
  sortCard: {
    marginHorizontal: 14,
    marginTop: 14,
    backgroundColor: BG_CARD,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: BORDER_CARD,
    padding: 14,
    gap: 12,
  },
  sortTitle: {
    color: TEXT_MUTED,
    fontSize: 14,
    fontWeight: '600',
  },
  sortRow: {
    flexDirection: 'row',
    gap: 10,
  },
  sortPill: {
    flex: 1,
    minHeight: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  sortPillInactive: {
    backgroundColor: MUTED_PILL,
  },
  sortPillActive: {
    backgroundColor: CRIMSON,
  },
  sortPillText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  navRowCard: {
    marginHorizontal: 14,
    marginTop: 12,
    backgroundColor: BG_CARD,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: BORDER_CARD,
    minHeight: 54,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  rowSummary: {
    color: CRIMSON,
    fontSize: 14,
    fontWeight: '600',
    maxWidth: 150,
  },
  switchCard: {
    marginHorizontal: 14,
    marginTop: 12,
    backgroundColor: BG_CARD,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: BORDER_CARD,
    paddingHorizontal: 16,
  },
  switchRow: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: BORDER_DIVIDER,
  },
  switchLabelPressable: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
  },
  switchLabel: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '500',
  },
  footer: {
    backgroundColor: BG_FOOTER,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: BORDER_FOOTER,
    paddingTop: 12,
    paddingHorizontal: 32,
  },
  applyPill: {
    minHeight: 48,
    borderRadius: 24,
    backgroundColor: CRIMSON,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  applyPillText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  settersScrollContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 24,
  },
  settersCard: {
    backgroundColor: BG_CARD,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: BORDER_CARD,
    overflow: 'hidden',
  },
  setterRow: {
    minHeight: 54,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  setterName: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  checkCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircleSelected: {
    backgroundColor: CRIMSON,
  },
  checkCircleUnselected: {
    borderWidth: 1.5,
    borderColor: MUTED_PILL,
    backgroundColor: 'transparent',
  },
  emptyStateContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 8,
  },
  emptyStateTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyStateSubtitle: {
    color: TEXT_MUTED,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  holdsCanvasContainer: {
    flex: 1,
    backgroundColor: '#0B0F17',
    position: 'relative',
  },
  holdsOverlayBanner: {
    position: 'absolute',
    top: 14,
    alignSelf: 'center',
    backgroundColor: 'rgba(18, 20, 26, 0.88)',
    borderWidth: 1,
    borderColor: BORDER_CARD,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  holdsOverlayBannerText: {
    color: TEXT_MUTED,
    fontSize: 13,
    fontWeight: '600',
  },
  holdsFooter: {
    backgroundColor: BG_FOOTER,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: BORDER_FOOTER,
    paddingTop: 12,
    paddingHorizontal: 16,
    gap: 10,
  },
  holdModeSegmented: {
    flexDirection: 'row',
    backgroundColor: '#1E222E',
    borderRadius: 12,
    padding: 3,
    gap: 4,
  },
  holdModeOption: {
    flex: 1,
    minHeight: 44,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  holdModeOptionActive: {
    backgroundColor: '#343B4F',
  },
  holdModeOptionText: {
    color: TEXT_MUTED,
    fontSize: 14,
    fontWeight: '600',
  },
  holdModeOptionTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  pressedOpacity: {
    opacity: 0.78,
  },
  pressedCard: {
    backgroundColor: '#1A1D26',
  },
});
