import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { queueAndPushHoldsReplace } from '@/cloud/sync-service';
import {
  WallCanvas,
  type CanvasTool,
} from '@/components/wall-canvas';
import {
  deleteHold,
  getWalls,
  listHolds,
  saveHold,
  updateHold,
} from '@/db/repository';
import { ChevronLeftIcon } from '@/screens/shared/icons';
import { useThemeColors } from '@/theme';
import type { Hold, NormalizedPoint, Wall } from '@/types/climbing';
import { computeWallHoldScale } from '@/utils/geometry';

let lastRememberedCircleRadius: number | null = null;

function clampRadius(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function WallMapperScreen() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [wall, setWall] = useState<Wall | null>(null);
  const [leftWall, setLeftWall] = useState<Wall | null>(null);
  const [secondaryWall, setSecondaryWall] = useState<Wall | null>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [loading, setLoading] = useState(true);
  const [tool, setTool] = useState<CanvasTool>('circle');
  const [circleRadius, setCircleRadius] = useState<number>(
    lastRememberedCircleRadius ?? 0.015
  );
  const [selectedHoldId, setSelectedHoldId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const holdsDirtyRef = useRef(false);

  useEffect(() => {
    return () => {
      if (holdsDirtyRef.current) {
        void queueAndPushHoldsReplace();
      }
    };
  }, []);

  const holdScale = useMemo(() => computeWallHoldScale(holds), [holds]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [{ primary, secondary, left }, wallHolds] = await Promise.all([
          getWalls(),
          listHolds(),
        ]);
        if (active) {
          setWall(primary);
          setLeftWall(left);
          setSecondaryWall(secondary);
          setHolds(wallHolds);
          const initialScale = computeWallHoldScale(wallHolds);
          const nextInitialRadius =
            lastRememberedCircleRadius !== null
              ? clampRadius(
                  lastRememberedCircleRadius,
                  initialScale.minCircleRadius,
                  initialScale.maxCircleRadius
                )
              : initialScale.defaultCircleRadius;
          lastRememberedCircleRadius = nextInitialRadius;
          setCircleRadius(nextInitialRadius);
        }
      } catch (error) {
        console.error('Errore caricamento mappatura prese:', error);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const selectedHold = useMemo(
    () => holds.find((h) => h.id === selectedHoldId) ?? null,
    [holds, selectedHoldId]
  );

  const updateRadiusValue = useCallback(
    async (nextRadius: number) => {
      const clamped = Number(
        clampRadius(
          nextRadius,
          holdScale.minCircleRadius,
          holdScale.maxCircleRadius
        ).toFixed(4)
      );
      lastRememberedCircleRadius = clamped;
      setCircleRadius(clamped);
      await Haptics.selectionAsync();

      if (selectedHold && selectedHold.geometry.type === 'circle') {
        const updated: Hold = {
          ...selectedHold,
          geometry: {
            ...selectedHold.geometry,
            r: clamped,
          },
        };
        setHolds((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
        try {
          await updateHold(updated);
          holdsDirtyRef.current = true;
        } catch (error) {
          console.error('Errore aggiornamento raggio presa:', error);
        }
      }
    },
    [holdScale.maxCircleRadius, holdScale.minCircleRadius, selectedHold]
  );

  const handleTapPoint = useCallback(
    async (point: NormalizedPoint, targetWallId: number) => {
      if (!wall || saving) {
        return;
      }

      if (tool === 'navigate') {
        setSelectedHoldId(null);
        return;
      }

      if (tool !== 'circle') {
        return;
      }

      setSaving(true);
      try {
        const created = await saveHold({
          wallId: targetWallId,
          shapeType: 'circle',
          geometry: {
            type: 'circle',
            cx: point.x,
            cy: point.y,
            r: circleRadius,
          },
        });
        setHolds((prev) => [...prev, created]);
        setSelectedHoldId(created.id);
        holdsDirtyRef.current = true;
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Impossibile salvare la presa.';
        Alert.alert('Errore', message);
      } finally {
        setSaving(false);
      }
    },
    [circleRadius, saving, tool, wall]
  );

  const handleTapHold = useCallback(
    (hold: Hold) => {
      setSelectedHoldId(hold.id);
      if (hold.geometry.type === 'circle') {
        const r = clampRadius(
          hold.geometry.r,
          holdScale.minCircleRadius,
          holdScale.maxCircleRadius
        );
        lastRememberedCircleRadius = r;
        setCircleRadius(r);
      }
      void Haptics.selectionAsync();
    },
    [holdScale.maxCircleRadius, holdScale.minCircleRadius]
  );

  const handleCompleteLasso = useCallback(
    async (points: NormalizedPoint[], targetWallId: number) => {
      if (!wall || saving || points.length < 3) {
        return;
      }
      setSaving(true);
      try {
        const created = await saveHold({
          wallId: targetWallId,
          shapeType: 'polygon',
          geometry: {
            type: 'polygon',
            points,
          },
        });
        setHolds((prev) => [...prev, created]);
        setSelectedHoldId(created.id);
        holdsDirtyRef.current = true;
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Impossibile salvare il contorno.';
        Alert.alert('Errore', message);
      } finally {
        setSaving(false);
      }
    },
    [saving, wall]
  );

  const handleDeleteSelected = useCallback(() => {
    if (!selectedHold) {
      return;
    }
    const targetId = selectedHold.id;
    Alert.alert(
      'Elimina presa',
      'Vuoi rimuovere questa presa dalla mappa del muro?',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await deleteHold(targetId);
                holdsDirtyRef.current = true;
                setHolds((prev) => prev.filter((item) => item.id !== targetId));
                setSelectedHoldId(null);
                await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              } catch (error) {
                const message =
                  error instanceof Error
                    ? error.message
                    : 'Impossibile eliminare la presa.';
                Alert.alert('Errore', message);
              }
            })();
          },
        },
      ]
    );
  }, [selectedHold]);

  const toolHint = useMemo(() => {
    if (tool === 'circle') {
      return 'Tocca su una presa per segnare un cerchio · Pizzica per zoom';
    }
    if (tool === 'lasso') {
      return 'Trascina con un dito per scontornare la presa · Pizzica per zoom';
    }
    return 'Pizzica e trascina per muoverti · Tocca una presa per modificarla';
  }, [tool]);

  const showRadiusControls =
    tool === 'circle' || selectedHold?.geometry.type === 'circle';
  const displayedRadius =
    selectedHold?.geometry.type === 'circle'
      ? selectedHold.geometry.r
      : circleRadius;

  return (
    <View style={[styles.container, { backgroundColor: '#181B22' }]}>
      <StatusBar barStyle="light-content" />

      <View
        style={[
          styles.topBar,
          {
            backgroundColor: colors.accentCta,
            paddingTop: insets.top,
          },
        ]}
      >
        <View style={styles.topBarInner}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Chiudi"
            style={({ pressed }) => [
              styles.topBarButton,
              pressed && styles.topBarButtonPressed,
            ]}
          >
            <ChevronLeftIcon size={24} color="#FFFFFF" />
          </Pressable>

          <View style={styles.topBarCenter}>
            <Text numberOfLines={1} style={styles.topBarTitle}>
              Mappa Prese
            </Text>
            <Text numberOfLines={1} style={styles.topBarSubtitle}>
              {holds.length} {holds.length === 1 ? 'presa' : 'prese'}
            </Text>
          </View>

          <View style={styles.topBarRightSpacer} />
        </View>
      </View>

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.accentCta} />
        </View>
      ) : !wall || !wall.imageUri ? (
        <View style={styles.centerState}>
          <Text style={styles.emptyText}>
            Nessuna foto del muro disponibile.
          </Text>
          <Pressable
            onPress={() => router.back()}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Torna indietro"
            style={({ pressed }) => [
              styles.primaryPill,
              {
                backgroundColor: colors.accentCta,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={styles.primaryPillText}>Torna indietro</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.hintBar}>
            <Text numberOfLines={1} style={styles.hintText}>
              {toolHint}
            </Text>
          </View>

          <View style={styles.canvasWrapper}>
            <WallCanvas
              wall={wall}
              leftWall={leftWall}
              secondaryWall={secondaryWall}
              holds={holds}
              mode="map_holds"
              tool={tool}
              selectedHoldId={selectedHoldId}
              onTapPoint={(pt, targetWallId) => {
                void handleTapPoint(pt, targetWallId);
              }}
              onTapHold={handleTapHold}
              onCompleteLasso={(pts, targetWallId) => {
                void handleCompleteLasso(pts, targetWallId);
              }}
            />
          </View>

          <View
            style={[
              styles.bottomDock,
              { paddingBottom: Math.max(14, insets.bottom + 6) },
            ]}
          >
            {selectedHold ? (
              <View style={styles.selectedBar}>
                <View style={styles.selectedInfo}>
                  <Text numberOfLines={1} style={styles.selectedLabel}>
                    Selezionata
                  </Text>
                  <Text numberOfLines={1} style={styles.selectedShape}>
                    {selectedHold.shapeType === 'circle' ? 'Cerchio' : 'Lasso'}
                  </Text>
                </View>
                <View style={styles.selectedActions}>
                  <Pressable
                    onPress={handleDeleteSelected}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Elimina presa"
                    style={({ pressed }) => [
                      styles.deleteButton,
                      { opacity: pressed ? 0.82 : 1 },
                    ]}
                  >
                    <Text style={styles.deleteButtonText}>Elimina presa</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setSelectedHoldId(null)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Deseleziona"
                    style={({ pressed }) => [
                      styles.deselectButton,
                      { opacity: pressed ? 0.8 : 1 },
                    ]}
                  >
                    <Text style={styles.deselectButtonText}>Deseleziona</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {showRadiusControls ? (
              <View style={styles.radiusCard}>
                <View style={styles.radiusTopRow}>
                  <Text style={styles.radiusLabel}>Raggio cerchio</Text>

                  <View style={styles.stepperGroup}>
                    <Pressable
                      onPress={() => {
                        void updateRadiusValue(
                          displayedRadius - holdScale.circleRadiusStep
                        );
                      }}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel="Riduci raggio cerchio"
                      style={({ pressed }) => [
                        styles.stepperButton,
                        { opacity: pressed ? 0.78 : 1 },
                      ]}
                    >
                      <Text style={styles.stepperText}>-</Text>
                    </Pressable>
                    <Text style={styles.radiusValueText}>
                      {(displayedRadius * 100).toFixed(1)}%
                    </Text>
                    <Pressable
                      onPress={() => {
                        void updateRadiusValue(
                          displayedRadius + holdScale.circleRadiusStep
                        );
                      }}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel="Aumenta raggio cerchio"
                      style={({ pressed }) => [
                        styles.stepperButton,
                        { opacity: pressed ? 0.78 : 1 },
                      ]}
                    >
                      <Text style={styles.stepperText}>+</Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.radiusPresets}>
                  {holdScale.radiusPresets.map((preset) => {
                    const active =
                      Math.abs(displayedRadius - preset) <
                      holdScale.circleRadiusStep * 0.75;
                    return (
                      <Pressable
                        key={preset}
                        onPress={() => {
                          void updateRadiusValue(preset);
                        }}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        style={({ pressed }) => [
                          styles.presetChip,
                          {
                            backgroundColor: active
                              ? colors.accentCta
                              : '#181B22',
                            borderColor: active ? colors.accentCta : '#384052',
                            opacity: pressed ? 0.82 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.presetChipText,
                            { color: active ? '#FFFFFF' : '#CBD5E1' },
                          ]}
                        >
                          {(preset * 100).toFixed(1)}%
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            <View style={styles.toolSwitchRow}>
              {(
                [
                  { id: 'navigate', label: 'Naviga' },
                  { id: 'circle', label: 'Cerchio' },
                  { id: 'lasso', label: 'Lasso' },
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
                    hitSlop={4}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.toolButton,
                      {
                        backgroundColor: active ? colors.accentCta : '#242934',
                        borderColor: active ? colors.accentCta : '#384052',
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.toolButtonText,
                        { color: active ? '#FFFFFF' : '#CBD5E1' },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topBar: {
    width: '100%',
  },
  topBarInner: {
    height: 52,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  topBarButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarButtonPressed: {
    opacity: 0.72,
  },
  topBarCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  topBarSubtitle: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.86)',
  },
  topBarRightSpacer: {
    width: 44,
  },
  hintBar: {
    backgroundColor: '#1E222B',
    borderBottomColor: '#2C3240',
    borderBottomWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  hintText: {
    color: '#9CA3AF',
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
  },
  canvasWrapper: {
    flex: 1,
    backgroundColor: '#000000',
  },
  centerState: {
    flex: 1,
    backgroundColor: '#181B22',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 16,
  },
  emptyText: {
    color: '#F1F5F9',
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  primaryPill: {
    minHeight: 44,
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryPillText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  bottomDock: {
    backgroundColor: '#181B22',
    borderTopColor: '#2C3240',
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingTop: 10,
    gap: 10,
  },
  selectedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#242934',
    borderColor: '#384052',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  selectedInfo: {
    flexShrink: 1,
    gap: 1,
  },
  selectedLabel: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  selectedShape: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '600',
  },
  selectedActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  deleteButton: {
    backgroundColor: '#EF4444',
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  deselectButton: {
    backgroundColor: '#181B22',
    borderColor: '#384052',
    borderWidth: 1,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deselectButtonText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '600',
  },
  radiusCard: {
    backgroundColor: '#242934',
    borderColor: '#384052',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  radiusTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  radiusLabel: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  radiusPresets: {
    flexDirection: 'row',
    gap: 6,
  },
  presetChip: {
    flex: 1,
    minHeight: 34,
    paddingHorizontal: 6,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  stepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#181B22',
    borderColor: '#384052',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  radiusValueText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    minWidth: 42,
    textAlign: 'center',
  },
  toolSwitchRow: {
    flexDirection: 'row',
    gap: 8,
  },
  toolButton: {
    flex: 1,
    minHeight: 42,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
