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
import { SafeAreaView } from 'react-native-safe-area-context';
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
} from '@/constants';
import {
  exportSingleRouteJson,
  getRouteWithSteps,
  getWall,
  listHolds,
} from '@/db/repository';
import { shareJsonFile } from '@/screens/shared/file-share';
import { HOLD_ROLE_COLORS, useThemeColors } from '@/theme';
import type {
  Hold,
  NormalizedPoint,
  RouteStep,
  RouteWithSteps,
  Wall,
} from '@/types/climbing';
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
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const routeId = typeof params.id === 'string' ? params.id : '';

  const posterRef = useRef<React.ComponentRef<typeof View>>(null);

  const [wall, setWall] = useState<Wall | null>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [route, setRoute] = useState<RouteWithSteps | null>(null);
  const [loading, setLoading] = useState(true);
  const [dimmingEnabled, setDimmingEnabled] = useState(true);
  const [selectedHoldId, setSelectedHoldId] = useState<string | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [selectedStepOrder, setSelectedStepOrder] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);

  const loadRoute = useCallback(async () => {
    if (!routeId) {
      setLoading(false);
      return;
    }
    try {
      const [currentWall, loadedRoute] = await Promise.all([
        getWall(),
        getRouteWithSteps(routeId),
      ]);
      const wallHolds = currentWall ? await listHolds(currentWall.id) : [];
      setWall(currentWall);
      setHolds(wallHolds);
      setRoute(loadedRoute);
    } catch (error) {
      console.error('Errore caricamento tracciato:', error);
    } finally {
      setLoading(false);
    }
  }, [routeId]);

  useFocusEffect(
    useCallback(() => {
      void loadRoute();
    }, [loadRoute])
  );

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

  const handleTapHold = useCallback((hold: Hold) => {
    setSelectedHoldId(hold.id);
    setSelectedStepId(null);
    setSelectedStepOrder(null);
    void Haptics.selectionAsync();
  }, []);

  const handleTapPoint = useCallback(
    (point: NormalizedPoint) => {
      if (!route) {
        return;
      }
      const freehandMatch = route.steps.find(
        (step) => step.freehandPath && isPointNearPath(point, step.freehandPath)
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
      edges={['top', 'bottom']}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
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
                <Text style={styles.gradeBadgeText}>{route.gradeFont}</Text>
              </View>
            </View>
            <Text
              numberOfLines={1}
              style={[styles.routeSubtitle, { color: colors.mutedText }]}
            >
              {ROUTE_TYPE_LABELS[route.type]} · {FOOT_RULE_LABELS[route.footRule]}
            </Text>
          </View>
        ) : (
          <View style={styles.titleBlock} />
        )}
      </View>

      {route ? (
        <View
          style={[
            styles.actionBar,
            { backgroundColor: colors.card, borderBottomColor: colors.border },
          ]}
        >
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
              holds={holds}
              steps={route.steps}
              mode="view"
              tool="navigate"
              dimmingEnabled={dimmingEnabled}
              selectedHoldId={selectedHoldId}
              selectedStepOrder={selectedStepOrder}
              onTapHold={handleTapHold}
              onTapPoint={handleTapPoint}
            />
          </View>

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
                              {step.stepOrder > 0 ? step.stepOrder : '•'}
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
                          {step.stepOrder > 0 ? `#${step.stepOrder}` : '•'}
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

          <View
            collapsable={false}
            pointerEvents="none"
            style={styles.offscreenPosterWrapper}
          >
            <ExportPoster
              ref={posterRef}
              wall={wall}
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
