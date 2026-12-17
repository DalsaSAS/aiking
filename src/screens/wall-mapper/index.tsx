import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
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
import { useThemeColors } from '@/theme';
import type { Hold, NormalizedPoint, Wall } from '@/types/climbing';
import { computeWallHoldScale } from '@/utils/geometry';

let lastRememberedCircleRadius: number | null = null;

function clampRadius(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function WallMapperScreen() {
  const colors = useThemeColors();
  const router = useRouter();

  const [wall, setWall] = useState<Wall | null>(null);
  const [secondaryWall, setSecondaryWall] = useState<Wall | null>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [loading, setLoading] = useState(true);
  const [tool, setTool] = useState<CanvasTool>('circle');
  const [circleRadius, setCircleRadius] = useState<number>(
    lastRememberedCircleRadius ?? 0.015
  );
  const [selectedHoldId, setSelectedHoldId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const holdScale = useMemo(() => computeWallHoldScale(holds), [holds]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [{ primary, secondary }, wallHolds] = await Promise.all([
          getWalls(),
          listHolds(),
        ]);
        if (active) {
          setWall(primary);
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
          style={styles.headerButton}
        >
          <Text style={[styles.headerButtonText, { color: colors.primary }]}>
            Chiudi
          </Text>
        </Pressable>

        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>
            Mappa Prese
          </Text>
          <Text style={[styles.headerSubtitle, { color: colors.mutedText }]}>
            {holds.length} {holds.length === 1 ? 'presa' : 'prese'}
          </Text>
        </View>

        <View style={styles.headerRightSpacer} />
      </View>

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : !wall || !wall.imageUri ? (
        <View style={styles.centerState}>
          <Text style={[styles.emptyText, { color: colors.text }]}>
            Nessuna foto del muro disponibile.
          </Text>
          <Pressable
            onPress={() => router.back()}
            style={[styles.primaryPill, { backgroundColor: colors.primary }]}
          >
            <Text style={styles.primaryPillText}>Torna indietro</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View
            style={[
              styles.hintBar,
              { backgroundColor: colors.surface, borderBottomColor: colors.border },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[styles.hintText, { color: colors.mutedText }]}
            >
              {toolHint}
            </Text>
          </View>

          <View style={styles.canvasWrapper}>
            <WallCanvas
              wall={wall}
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
              { backgroundColor: colors.card, borderTopColor: colors.border },
            ]}
          >
            {selectedHold ? (
              <View
                style={[
                  styles.selectedBar,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.selectedLabel, { color: colors.text }]}>
                  {selectedHold.shapeType === 'circle'
                    ? 'Presa (Cerchio)'
                    : 'Presa (Lasso)'}
                </Text>
                <View style={styles.selectedActions}>
                  <Pressable
                    onPress={handleDeleteSelected}
                    style={({ pressed }) => [
                      styles.deleteButton,
                      {
                        backgroundColor: colors.danger,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text style={styles.deleteButtonText}>Elimina</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setSelectedHoldId(null)}
                    style={({ pressed }) => [
                      styles.deselectButton,
                      {
                        borderColor: colors.border,
                        backgroundColor: colors.card,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.deselectButtonText, { color: colors.text }]}>
                      Deseleziona
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {showRadiusControls ? (
              <View style={styles.radiusRow}>
                <Text style={[styles.radiusLabel, { color: colors.mutedText }]}>
                  Raggio cerchio
                </Text>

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
                        style={[
                          styles.presetChip,
                          {
                            backgroundColor: active ? colors.primary : colors.surface,
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.presetChipText,
                            { color: active ? '#FFFFFF' : colors.text },
                          ]}
                        >
                          {(preset * 100).toFixed(1)}%
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.stepperGroup}>
                  <Pressable
                    onPress={() => {
                      void updateRadiusValue(
                        displayedRadius - holdScale.circleRadiusStep
                      );
                    }}
                    style={[
                      styles.stepperButton,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.stepperText, { color: colors.text }]}>-</Text>
                  </Pressable>
                  <Text style={[styles.radiusValueText, { color: colors.text }]}>
                    {(displayedRadius * 100).toFixed(1)}%
                  </Text>
                  <Pressable
                    onPress={() => {
                      void updateRadiusValue(
                        displayedRadius + holdScale.circleRadiusStep
                      );
                    }}
                    style={[
                      styles.stepperButton,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.stepperText, { color: colors.text }]}>+</Text>
                  </Pressable>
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
                    style={[
                      styles.toolButton,
                      {
                        backgroundColor: active ? colors.primary : colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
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
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  headerButton: {
    minWidth: 64,
    paddingVertical: 4,
  },
  headerButtonText: {
    fontSize: 16,
    fontWeight: '700',
  },
  headerCenter: {
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  headerSubtitle: {
    fontSize: 12,
    fontWeight: '600',
  },
  headerRightSpacer: {
    minWidth: 64,
  },
  hintBar: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  hintText: {
    fontSize: 12,
    textAlign: 'center',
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
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  primaryPill: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  primaryPillText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  bottomDock: {
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  selectedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  selectedLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  selectedActions: {
    flexDirection: 'row',
    gap: 8,
  },
  deleteButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  deleteButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  deselectButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  deselectButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  radiusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  radiusLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  radiusPresets: {
    flexDirection: 'row',
    gap: 4,
  },
  presetChip: {
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  presetChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  stepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepperButton: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperText: {
    fontSize: 17,
    fontWeight: '700',
  },
  radiusValueText: {
    fontSize: 12,
    fontWeight: '700',
    minWidth: 38,
    textAlign: 'center',
  },
  toolSwitchRow: {
    flexDirection: 'row',
    gap: 8,
  },
  toolButton: {
    flex: 1,
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
