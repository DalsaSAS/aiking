import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as MediaLibrary from 'expo-media-library';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import { WallCanvas } from '@/components/wall-canvas';
import { ExportPoster } from '@/components/wall-canvas/export-poster';
import {
  FOOT_RULE_LABELS,
  MATCH_RULE_LABELS,
  MATCH_RULE_SYMBOLS,
  ROUTE_TYPE_LABELS,
  STEP_LIMB_LABELS,
  STEP_LIMB_TAGS,
  STEP_ROLE_LABELS,
  WALL_PRIMARY_ID,
  WALL_SECONDARY_ID,
} from '@/constants';
import {
  exportSingleRouteJson,
  getRouteWithSteps,
  getWalls,
  listHolds,
  listRoutes,
} from '@/db/repository';
import { shareJsonFile } from '@/screens/shared/file-share';
import { HOLD_ROLE_COLORS, useThemeColors } from '@/theme';
import type {
  FontGrade,
  Hold,
  NormalizedPoint,
  Route,
  RouteStep,
  RouteWithSteps,
  Wall,
} from '@/types/climbing';
import { formatRouteGrade, isValidFontGrade } from '@/utils/font-grades';
import { isPointInPolygon } from '@/utils/geometry';

function isPointNearPath(
  point: NormalizedPoint,
  path: readonly NormalizedPoint[],
  threshold = 0.04
): boolean {
  if (path.length >= 3 && isPointInPolygon(point, { type: 'polygon', points: [...path] })) {
    return true;
  }
  const thresholdSq = threshold * threshold;
  for (const pt of path) {
    const dx = pt.x - point.x;
    const dy = pt.y - point.y;
    if (dx * dx + dy * dy <= thresholdSq) {
      return true;
    }
  }
  return false;
}

export function RouteViewerScreen() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{
    id?: string;
    grade?: string;
    setter?: string;
    q?: string;
  }>();
  const initialRouteId = typeof params.id === 'string' ? params.id : '';
  const filterGrade: FontGrade | null =
    typeof params.grade === 'string' && isValidFontGrade(params.grade)
      ? params.grade
      : null;
  const filterSetter =
    typeof params.setter === 'string' && params.setter.trim().length > 0
      ? params.setter
      : null;
  const filterQuery = typeof params.q === 'string' ? params.q : '';

  const posterRef = useRef<React.ComponentRef<typeof View>>(null);

  const [activeRouteId, setActiveRouteId] = useState(initialRouteId);
  const [wall, setWall] = useState<Wall | null>(null);
  const [secondaryWall, setSecondaryWall] = useState<Wall | null>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [route, setRoute] = useState<RouteWithSteps | null>(null);
  const [siblingRoutes, setSiblingRoutes] = useState<Route[]>([]);
  const [loading, setLoading] = useState(true);
  const [dimmingEnabled, setDimmingEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedHoldId, setSelectedHoldId] = useState<string | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [selectedStepOrder, setSelectedStepOrder] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);

  const loadRouteById = useCallback(
    async (targetId: string) => {
      if (!targetId) {
        setLoading(false);
        return;
      }
      try {
        const [{ primary, secondary }, loadedRoute, wallHolds] =
          await Promise.all([
            getWalls(),
            getRouteWithSteps(targetId),
            listHolds(),
          ]);
        const siblings = loadedRoute
          ? await listRoutes(
              loadedRoute.type,
              filterGrade,
              filterQuery,
              filterSetter
            )
          : [];
        setWall(primary);
        setSecondaryWall(secondary);
        setHolds(wallHolds);
        setRoute(loadedRoute);
        if (loadedRoute && !siblings.some((r) => r.id === loadedRoute.id)) {
          setSiblingRoutes([loadedRoute, ...siblings]);
        } else {
          setSiblingRoutes(siblings);
        }
      } catch (error) {
        console.error('Errore caricamento tracciato:', error);
      } finally {
        setLoading(false);
      }
    },
    [filterGrade, filterQuery, filterSetter]
  );

  useFocusEffect(
    useCallback(() => {
      void loadRouteById(activeRouteId);
    }, [activeRouteId, loadRouteById])
  );

  const currentIndex = useMemo(
    () => siblingRoutes.findIndex((r) => r.id === activeRouteId),
    [activeRouteId, siblingRoutes]
  );
  const hasPrev = currentIndex > 0;
  const hasNext =
    currentIndex >= 0 && currentIndex < siblingRoutes.length - 1;

  const switchToRoute = useCallback(
    (targetId: string) => {
      setSelectedHoldId(null);
      setSelectedStepId(null);
      setSelectedStepOrder(null);
      setActiveRouteId(targetId);
      void loadRouteById(targetId);
    },
    [loadRouteById]
  );

  const handleGoPrev = useCallback(() => {
    if (!hasPrev) return;
    switchToRoute(siblingRoutes[currentIndex - 1].id);
  }, [currentIndex, hasPrev, siblingRoutes, switchToRoute]);

  const handleGoNext = useCallback(() => {
    if (!hasNext) return;
    switchToRoute(siblingRoutes[currentIndex + 1].id);
  }, [currentIndex, hasNext, siblingRoutes, switchToRoute]);

  const inspectedSteps = useMemo<RouteStep[]>(() => {
    if (!route) {
      return [];
    }
    if (selectedHoldId) {
      return route.steps
        .filter((s) => s.holdId === selectedHoldId)
        .sort((a, b) => {
          if (a.stepOrder === 0 && b.stepOrder === 0) return 0;
          if (a.stepOrder === 0) return 1;
          if (b.stepOrder === 0) return -1;
          return a.stepOrder - b.stepOrder;
        });
    }
    if (selectedStepId) {
      return route.steps.filter((s) => s.id === selectedStepId);
    }
    if (selectedStepOrder !== null && selectedStepOrder > 0) {
      return route.steps.filter((s) => s.stepOrder === selectedStepOrder);
    }
    return [];
  }, [route, selectedHoldId, selectedStepId, selectedStepOrder]);

  const usesSecondaryWall = useMemo(() => {
    if (!route || !secondaryWall?.imageUri) {
      return false;
    }
    const holdWallById = new Map(holds.map((h) => [h.id, h.wallId]));
    return route.steps.some((step) => {
      if (step.wallId === WALL_SECONDARY_ID) {
        return true;
      }
      if (
        step.holdId &&
        holdWallById.get(step.holdId) === WALL_SECONDARY_ID
      ) {
        return true;
      }
      return false;
    });
  }, [holds, route, secondaryWall?.imageUri]);

  const visibleSecondaryWall = usesSecondaryWall ? secondaryWall : null;

  const handleTapHold = useCallback((hold: Hold) => {
    setSelectedHoldId(hold.id);
    setSelectedStepId(null);
    setSelectedStepOrder(null);
    void Haptics.selectionAsync();
  }, []);

  const handleTapPoint = useCallback(
    (point: NormalizedPoint, wallId: number = WALL_PRIMARY_ID) => {
      if (!route) {
        return;
      }
      const freehandMatch = route.steps.find(
        (step) =>
          (step.wallId ?? WALL_PRIMARY_ID) === wallId &&
          step.freehandPath &&
          isPointNearPath(point, step.freehandPath)
      );
      if (freehandMatch) {
        setSelectedHoldId(null);
        setSelectedStepId(freehandMatch.id);
        setSelectedStepOrder(
          freehandMatch.stepOrder > 0 ? freehandMatch.stepOrder : null
        );
        void Haptics.selectionAsync();
        return;
      }
      setSelectedHoldId(null);
      setSelectedStepId(null);
      setSelectedStepOrder(null);
    },
    [route]
  );

  const handleSelectStepChip = useCallback((step: RouteStep) => {
    if (step.holdId) {
      setSelectedHoldId(step.holdId);
      setSelectedStepId(step.id);
      setSelectedStepOrder(step.stepOrder > 0 ? step.stepOrder : null);
    } else {
      setSelectedHoldId(null);
      setSelectedStepId(step.id);
      setSelectedStepOrder(step.stepOrder > 0 ? step.stepOrder : null);
    }
    void Haptics.selectionAsync();
  }, []);

  const handleEdit = useCallback(() => {
    if (!route) {
      return;
    }
    router.push({ pathname: '/route-editor', params: { id: route.id } });
  }, [route, router]);

  const handleShareJson = useCallback(async () => {
    if (!route || exporting) {
      return;
    }
    setExporting(true);
    try {
      const json = await exportSingleRouteJson(route.id);
      await shareJsonFile(route.name, json, 'Condividi tracciato JSON');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Impossibile condividere JSON.';
      Alert.alert('Errore condivisione', message);
    } finally {
      setExporting(false);
    }
  }, [exporting, route]);

  const savePngToGallery = useCallback(async (uri: string) => {
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(true, ['photo']);
      if (!perm.granted) {
        Alert.alert(
          'Permesso richiesto',
          'Consenti l’accesso alle foto per salvare l’immagine in galleria.'
        );
        return;
      }
      await MediaLibrary.Asset.create(uri);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Salvato', 'Immagine PNG salvata nella galleria.');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Impossibile salvare in galleria.';
      Alert.alert('Errore salvataggio', message);
    }
  }, []);

  const sharePngFile = useCallback(async (uri: string) => {
    try {
      const available = await Sharing.isAvailableAsync();
      if (!available) {
        Alert.alert(
          'Non disponibile',
          'La condivisione non è disponibile su questo dispositivo.'
        );
        return;
      }
      await Sharing.shareAsync(uri, {
        mimeType: 'image/png',
        dialogTitle: 'Condividi immagine tracciato',
        UTI: 'public.png',
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Impossibile condividere PNG.';
      Alert.alert('Errore condivisione', message);
    }
  }, []);

  const handleExportPng = useCallback(async () => {
    if (!route || !wall || exporting || !posterRef.current) {
      return;
    }
    setExporting(true);
    try {
      const uri = await captureRef(
        posterRef as unknown as Parameters<typeof captureRef>[0],
        {
          format: 'png',
          quality: 1,
          result: 'tmpfile',
        }
      );
      Alert.alert(
        'Immagine PNG pronta',
        'Vuoi salvare la scheda in galleria o condividerla?',
        [
          { text: 'Annulla', style: 'cancel' },
          {
            text: 'Salva in Galleria',
            onPress: () => {
              void savePngToGallery(uri);
            },
          },
          {
            text: 'Condividi PNG',
            onPress: () => {
              void sharePngFile(uri);
            },
          },
        ]
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Errore durante la cattura PNG.';
      Alert.alert('Errore esportazione PNG', message);
    } finally {
      setExporting(false);
    }
  }, [exporting, route, savePngToGallery, sharePngFile, wall]);

  return (
    <SafeAreaView
      edges={isFullscreen ? [] : ['top', 'bottom']}
      style={[
        styles.container,
        { backgroundColor: isFullscreen ? '#000000' : colors.background },
      ]}
    >
      {!isFullscreen ? (
        <View
          style={[
            styles.header,
            { backgroundColor: colors.card, borderBottomColor: colors.border },
          ]}
        >
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            style={styles.closeButton}
          >
            <Text style={[styles.closeButtonText, { color: colors.primary }]}>
              Chiudi
            </Text>
          </Pressable>

          {route ? (
            <View style={styles.titleBlock}>
              <View style={styles.titleRow}>
                <Text
                  numberOfLines={1}
                  style={[styles.routeTitle, { color: colors.text }]}
                >
                  {route.name}
                </Text>
                <View
                  style={[styles.gradeBadge, { backgroundColor: colors.primary }]}
                >
                  <Text style={styles.gradeBadgeText}>
                    {formatRouteGrade(route.gradeFont, route.secondaryGradeFont)}
                  </Text>
                </View>
              </View>
              <Text
                numberOfLines={1}
                style={[styles.routeSubtitle, { color: colors.mutedText }]}
              >
                {ROUTE_TYPE_LABELS[route.type]} · {FOOT_RULE_LABELS[route.footRule]}
                {route.setterName ? ` · ${route.setterName}` : ''}
              </Text>
            </View>
          ) : (
            <View style={styles.titleBlock} />
          )}

          {siblingRoutes.length > 1 ? (
            <View style={styles.navArrowsRow}>
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync();
                  handleGoPrev();
                }}
                disabled={!hasPrev}
                hitSlop={6}
                accessibilityLabel="Tracciato precedente"
                style={[
                  styles.navArrowButton,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    opacity: hasPrev ? 1 : 0.35,
                  },
                ]}
              >
                <Text style={[styles.navArrowText, { color: colors.text }]}>‹</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync();
                  handleGoNext();
                }}
                disabled={!hasNext}
                hitSlop={6}
                accessibilityLabel="Tracciato successivo"
                style={[
                  styles.navArrowButton,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    opacity: hasNext ? 1 : 0.35,
                  },
                ]}
              >
                <Text style={[styles.navArrowText, { color: colors.text }]}>›</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {route && !isFullscreen ? (
        <View
          style={[
            styles.actionBar,
            { backgroundColor: colors.card, borderBottomColor: colors.border },
          ]}
        >
          <Pressable
            onPress={() => {
              setIsFullscreen(true);
              void Haptics.selectionAsync();
            }}
            style={[
              styles.actionChip,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.actionChipText, { color: colors.text }]}>
              Schermo intero
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              setDimmingEnabled((prev) => !prev);
              void Haptics.selectionAsync();
            }}
            style={[
              styles.actionChip,
              {
                backgroundColor: dimmingEnabled ? colors.primary : colors.surface,
                borderColor: dimmingEnabled ? colors.primary : colors.border,
              },
            ]}
          >
            <Text
              style={[
                styles.actionChipText,
                { color: dimmingEnabled ? '#FFFFFF' : colors.text },
              ]}
            >
              Oscuramento
            </Text>
          </Pressable>

          <Pressable
            onPress={handleEdit}
            style={[
              styles.actionChip,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.actionChipText, { color: colors.text }]}>
              Modifica
            </Text>
          </Pressable>

          <Pressable
            disabled={exporting}
            onPress={() => {
              void handleShareJson();
            }}
            style={[
              styles.actionChip,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                opacity: exporting ? 0.5 : 1,
              },
            ]}
          >
            <Text style={[styles.actionChipText, { color: colors.text }]}>
              Condividi JSON
            </Text>
          </Pressable>

          <Pressable
            disabled={exporting}
            onPress={() => {
              void handleExportPng();
            }}
            style={[
              styles.actionChip,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                opacity: exporting ? 0.5 : 1,
              },
            ]}
          >
            <Text style={[styles.actionChipText, { color: colors.text }]}>
              {exporting ? 'Esporto...' : 'Esporta PNG'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : !route ? (
        <View style={styles.centerState}>
          <Text style={[styles.emptyText, { color: colors.text }]}>
            Tracciato non trovato.
          </Text>
          <Pressable
            onPress={() => router.back()}
            style={[styles.backPill, { backgroundColor: colors.primary }]}
          >
            <Text style={styles.backPillText}>Torna indietro</Text>
          </Pressable>
        </View>
      ) : !wall || !wall.imageUri ? (
        <View style={styles.centerState}>
          <Text style={[styles.emptyText, { color: colors.text }]}>
            Foto del muro mancante. Caricala in Muro & Backup per visualizzare il tracciato.
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.canvasWrapper}>
            <WallCanvas
              wall={wall}
              secondaryWall={visibleSecondaryWall}
              holds={holds}
              steps={route.steps}
              mode="view"
              tool="navigate"
              dimmingEnabled={dimmingEnabled}
              selectedHoldId={selectedHoldId}
              selectedStepOrder={selectedStepOrder}
              onTapHold={handleTapHold}
              onTapPoint={handleTapPoint}
              onSwipeNext={hasNext ? handleGoNext : undefined}
              onSwipePrev={hasPrev ? handleGoPrev : undefined}
            />

            {isFullscreen ? (
              <>
                <View
                  pointerEvents="box-none"
                  style={[
                    styles.fullscreenTopBar,
                    { top: Math.max(12, insets.top + 8) },
                  ]}
                >
                  <View style={styles.fullscreenTitlePill}>
                    <Text
                      numberOfLines={1}
                      style={styles.fullscreenTitleText}
                    >
                      {route.name} ·{' '}
                      {formatRouteGrade(
                        route.gradeFont,
                        route.secondaryGradeFont
                      )}
                      {route.setterName ? ` (${route.setterName})` : ''}
                    </Text>
                  </View>

                  <View style={styles.fullscreenControlsRight}>
                    {siblingRoutes.length > 1 ? (
                      <>
                        <Pressable
                          onPress={() => {
                            void Haptics.selectionAsync();
                            handleGoPrev();
                          }}
                          disabled={!hasPrev}
                          hitSlop={6}
                          style={[
                            styles.fullscreenIconButton,
                            !hasPrev && styles.fullscreenDisabled,
                          ]}
                        >
                          <Text style={styles.fullscreenButtonText}>‹</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => {
                            void Haptics.selectionAsync();
                            handleGoNext();
                          }}
                          disabled={!hasNext}
                          hitSlop={6}
                          style={[
                            styles.fullscreenIconButton,
                            !hasNext && styles.fullscreenDisabled,
                          ]}
                        >
                          <Text style={styles.fullscreenButtonText}>›</Text>
                        </Pressable>
                      </>
                    ) : null}

                    <Pressable
                      onPress={() => {
                        setIsFullscreen(false);
                        void Haptics.selectionAsync();
                      }}
                      hitSlop={8}
                      style={styles.fullscreenExitButton}
                    >
                      <Text style={styles.fullscreenButtonText}>Esci</Text>
                    </Pressable>
                  </View>
                </View>

                {inspectedSteps.length > 0 ? (
                  <View
                    style={[
                      styles.fullscreenTooltip,
                      { bottom: Math.max(16, insets.bottom + 12) },
                    ]}
                  >
                    <View style={styles.fullscreenTooltipBody}>
                      {inspectedSteps.map((step) => {
                        const limbTag = STEP_LIMB_TAGS[step.limb];
                        const matchSym = MATCH_RULE_SYMBOLS[step.matchRule];
                        return (
                          <Text
                            key={step.id}
                            numberOfLines={1}
                            style={styles.fullscreenTooltipText}
                          >
                            {step.role === 'finish' && step.topGrade
                              ? `${step.topGrade} · `
                              : step.stepOrder > 0
                                ? `#${step.stepOrder} · `
                                : ''}
                            {STEP_ROLE_LABELS[step.role]}
                            {limbTag ? ` · ${limbTag}` : ''}
                            {matchSym ? ` · ${matchSym}` : ''}
                            {step.note ? ` — ${step.note}` : ''}
                          </Text>
                        );
                      })}
                    </View>
                    <Pressable
                      onPress={() => {
                        setSelectedHoldId(null);
                        setSelectedStepId(null);
                        setSelectedStepOrder(null);
                      }}
                      hitSlop={10}
                    >
                      <Text style={styles.fullscreenTooltipClose}>✕</Text>
                    </Pressable>
                  </View>
                ) : null}
              </>
            ) : null}
          </View>

          {!isFullscreen ? (
            <View
              style={[
                styles.summaryBar,
                { backgroundColor: colors.card, borderTopColor: colors.border },
              ]}
            >
            {inspectedSteps.length > 0 ? (
              <View style={styles.inspectedContainer}>
                <View style={styles.inspectedHeader}>
                  <Text style={[styles.inspectedTitle, { color: colors.text }]}>
                    {inspectedSteps.length === 1
                      ? inspectedSteps[0].stepOrder > 0
                        ? `Dettaglio passaggio #${inspectedSteps[0].stepOrder}`
                        : 'Dettaglio passaggio (senza numero)'
                      : `${inspectedSteps.length} passaggi su questa presa`}
                  </Text>
                  <Pressable
                    onPress={() => {
                      setSelectedHoldId(null);
                      setSelectedStepId(null);
                      setSelectedStepOrder(null);
                    }}
                    hitSlop={8}
                  >
                    <Text style={[styles.clearSelection, { color: colors.primary }]}>
                      Chiudi dettaglio
                    </Text>
                  </Pressable>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.inspectedCardsRow}
                >
                  {inspectedSteps.map((step) => {
                    const roleColor = HOLD_ROLE_COLORS[step.role];
                    const matchSymbol = MATCH_RULE_SYMBOLS[step.matchRule];
                    return (
                      <View
                        key={step.id}
                        style={[
                          styles.inspectedCard,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <View style={styles.inspectedCardTop}>
                          <View
                            style={[
                              styles.stepCircle,
                              { backgroundColor: roleColor },
                            ]}
                          >
                            <Text style={styles.stepCircleText}>
                              {step.role === 'finish' && step.topGrade
                                ? step.topGrade
                                : step.stepOrder > 0
                                  ? step.stepOrder
                                  : '•'}
                            </Text>
                          </View>
                          <Text style={[styles.inspectedRole, { color: colors.text }]}>
                            {STEP_ROLE_LABELS[step.role]}
                          </Text>
                          {matchSymbol ? (
                            <Text
                              style={[
                                styles.matchTag,
                                { color: colors.primary },
                              ]}
                            >
                              {matchSymbol} {MATCH_RULE_LABELS[step.matchRule]}
                            </Text>
                          ) : null}
                        </View>

                        <Text style={[styles.inspectedLimb, { color: colors.mutedText }]}>
                          Arto: {STEP_LIMB_LABELS[step.limb]}
                          {STEP_LIMB_TAGS[step.limb]
                            ? ` (${STEP_LIMB_TAGS[step.limb]})`
                            : ''}
                        </Text>

                        {step.note ? (
                          <Text style={[styles.inspectedNote, { color: colors.text }]}>
                            “{step.note}”
                          </Text>
                        ) : null}
                      </View>
                    );
                  })}
                </ScrollView>
              </View>
            ) : (
              <View style={styles.defaultSummary}>
                <View style={styles.defaultSummaryTop}>
                  <Text style={[styles.summaryHint, { color: colors.mutedText }]}>
                    {route.steps.length} passaggi · Tocca una presa per i dettagli
                  </Text>
                </View>

                {route.notes ? (
                  <Text
                    numberOfLines={2}
                    style={[styles.routeNotesText, { color: colors.text }]}
                  >
                    {route.notes}
                  </Text>
                ) : null}

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.stepChipsRow}
                >
                  {route.steps.map((step) => {
                    const roleColor = HOLD_ROLE_COLORS[step.role];
                    const limbTag = STEP_LIMB_TAGS[step.limb];
                    const matchSymbol = MATCH_RULE_SYMBOLS[step.matchRule];
                    return (
                      <Pressable
                        key={step.id}
                        onPress={() => handleSelectStepChip(step)}
                        style={[
                          styles.stepPill,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <View
                          style={[styles.stepDot, { backgroundColor: roleColor }]}
                        />
                        <Text style={[styles.stepPillText, { color: colors.text }]}>
                          {step.role === 'finish' && step.topGrade
                            ? step.topGrade
                            : step.stepOrder > 0
                              ? `#${step.stepOrder}`
                              : '•'}
                          {limbTag ? ` ${limbTag}` : ''}
                          {matchSymbol ? ` ${matchSymbol}` : ''}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}
            </View>
          ) : null}

          <View
            collapsable={false}
            pointerEvents="none"
            style={styles.offscreenPosterWrapper}
          >
            <ExportPoster
              ref={posterRef}
              wall={wall}
              secondaryWall={visibleSecondaryWall}
              holds={holds}
              route={route}
              dimmingEnabled={dimmingEnabled}
            />
          </View>
        </>
      )}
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
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 12,
  },
  closeButton: {
    paddingVertical: 4,
  },
  closeButtonText: {
    fontSize: 16,
    fontWeight: '700',
  },
  titleBlock: {
    flex: 1,
    gap: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  routeTitle: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: '800',
  },
  gradeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  gradeBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  routeSubtitle: {
    fontSize: 12,
    fontWeight: '600',
  },
  actionBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 8,
  },
  actionChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
  },
  actionChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  canvasWrapper: {
    flex: 1,
    backgroundColor: '#000000',
    position: 'relative',
  },
  navArrowsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  navArrowButton: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navArrowText: {
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 20,
  },
  fullscreenTopBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  fullscreenTitlePill: {
    flexShrink: 1,
    backgroundColor: 'rgba(11, 15, 23, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  fullscreenTitleText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  fullscreenControlsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  fullscreenIconButton: {
    width: 34,
    height: 34,
    borderRadius: 999,
    backgroundColor: 'rgba(11, 15, 23, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullscreenExitButton: {
    backgroundColor: 'rgba(11, 15, 23, 0.86)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  fullscreenDisabled: {
    opacity: 0.35,
  },
  fullscreenButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  fullscreenTooltip: {
    position: 'absolute',
    left: 14,
    right: 14,
    backgroundColor: 'rgba(11, 15, 23, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  fullscreenTooltipBody: {
    flex: 1,
    gap: 3,
  },
  fullscreenTooltipText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  fullscreenTooltipClose: {
    color: '#CBD5E1',
    fontSize: 15,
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
  backPill: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  backPillText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  summaryBar: {
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  defaultSummary: {
    gap: 8,
  },
  defaultSummaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryHint: {
    fontSize: 12,
    fontWeight: '600',
  },
  routeNotesText: {
    fontSize: 13,
    lineHeight: 18,
  },
  stepChipsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  stepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  stepDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  stepPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  inspectedContainer: {
    gap: 8,
  },
  inspectedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  inspectedTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  clearSelection: {
    fontSize: 12,
    fontWeight: '700',
  },
  inspectedCardsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  inspectedCard: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 190,
    maxWidth: 260,
    gap: 4,
  },
  inspectedCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCircleText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  inspectedRole: {
    fontSize: 13,
    fontWeight: '700',
  },
  matchTag: {
    fontSize: 11,
    fontWeight: '800',
  },
  inspectedLimb: {
    fontSize: 12,
    fontWeight: '500',
  },
  inspectedNote: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  offscreenPosterWrapper: {
    position: 'absolute',
    left: -10000,
    top: 0,
    width: 720,
  },
});
