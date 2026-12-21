import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
  type AlertButton,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as MediaLibrary from 'expo-media-library';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import { isCloudConfigured } from '@/cloud/config';
import { canManageLists, canModifyRoute } from '@/cloud/permissions';
import { queueAndPushRouteDelete } from '@/cloud/sync-service';
import { AddToListModal } from '@/components/add-to-list-modal';
import { RouteViewerSheet } from '@/components/route-viewer-sheet';
import { WallCanvas } from '@/components/wall-canvas';
import { ExportPoster } from '@/components/wall-canvas/export-poster';
import {
  MATCH_RULE_SYMBOLS,
  STEP_LIMB_TAGS,
  STEP_ROLE_LABELS,
  WALL_LEFT_ID,
  WALL_PRIMARY_ID,
  WALL_SECONDARY_ID,
} from '@/constants';
import {
  deleteRoute,
  exportSingleRouteJson,
  getCloudSettings,
  getRouteWithSteps,
  getWalls,
  listHolds,
  listRoutes,
  toggleRouteCompleted,
  toggleRouteFavorite,
} from '@/db/repository';
import { shareJsonFile } from '@/screens/shared/file-share';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CollapseIcon,
  ExpandIcon,
  MoreDotsIcon,
} from '@/screens/shared/icons';
import { useThemeColors } from '@/theme';
import type {
  CloudSettings,
  FontGrade,
  Hold,
  NormalizedPoint,
  Route,
  RouteStep,
  RouteWithSteps,
  Wall,
} from '@/types/climbing';
import {
  formatRouteGrade,
  getGradeRangeColor,
  isValidFontGrade,
} from '@/utils/font-grades';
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
  const [leftWall, setLeftWall] = useState<Wall | null>(null);
  const [secondaryWall, setSecondaryWall] = useState<Wall | null>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [route, setRoute] = useState<RouteWithSteps | null>(null);
  const [siblingRoutes, setSiblingRoutes] = useState<Route[]>([]);
  const [cloudSettings, setCloudSettings] = useState<CloudSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [dimmingEnabled, setDimmingEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedHoldId, setSelectedHoldId] = useState<string | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [selectedStepOrder, setSelectedStepOrder] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [addToListVisible, setAddToListVisible] = useState(false);

  const isAdmin = canManageLists(
    cloudSettings ?? { role: 'viewer' },
    isCloudConfigured()
  );

  const loadRouteById = useCallback(
    async (targetId: string) => {
      if (!targetId) {
        setLoading(false);
        return;
      }
      try {
        const [{ primary, secondary, left }, loadedRoute, wallHolds, settings] =
          await Promise.all([
            getWalls(),
            getRouteWithSteps(targetId),
            listHolds(),
            getCloudSettings(),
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
        setLeftWall(left);
        setSecondaryWall(secondary);
        setHolds(wallHolds);
        setRoute(loadedRoute);
        setCloudSettings(settings);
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

  useEffect(() => {
    const targetLock = isFullscreen
      ? ScreenOrientation.OrientationLock.DEFAULT
      : ScreenOrientation.OrientationLock.PORTRAIT_UP;
    void ScreenOrientation.lockAsync(targetLock).catch(() => {});
  }, [isFullscreen]);

  useEffect(() => {
    return () => {
      void ScreenOrientation.lockAsync(
        ScreenOrientation.OrientationLock.PORTRAIT_UP
      ).catch(() => {});
    };
  }, []);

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

  const usesLeftWall = useMemo(() => {
    if (!route || !leftWall?.imageUri) {
      return false;
    }
    const holdWallById = new Map(holds.map((h) => [h.id, h.wallId]));
    return route.steps.some((step) => {
      if (step.wallId === WALL_LEFT_ID) {
        return true;
      }
      if (step.holdId && holdWallById.get(step.holdId) === WALL_LEFT_ID) {
        return true;
      }
      return false;
    });
  }, [holds, leftWall?.imageUri, route]);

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

  const visibleLeftWall = usesLeftWall ? leftWall : null;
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

  const gradeColor = route
    ? getGradeRangeColor(route.gradeFont, route.secondaryGradeFont)
    : colors.accentCta;

  const handleToggleCompleted = useCallback(async () => {
    if (!route) {
      return;
    }
    const targetId = route.id;
    const previousValue = Boolean(route.isCompleted);
    const optimisticValue = !previousValue;

    setRoute((prev) =>
      prev && prev.id === targetId
        ? { ...prev, isCompleted: optimisticValue }
        : prev
    );
    setSiblingRoutes((prev) =>
      prev.map((item) =>
        item.id === targetId
          ? { ...item, isCompleted: optimisticValue }
          : item
      )
    );
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    try {
      const persisted = await toggleRouteCompleted(targetId);
      setRoute((prev) =>
        prev && prev.id === targetId
          ? { ...prev, isCompleted: persisted }
          : prev
      );
      setSiblingRoutes((prev) =>
        prev.map((item) =>
          item.id === targetId ? { ...item, isCompleted: persisted } : item
        )
      );
    } catch (error) {
      console.error('Errore aggiornamento stato completato:', error);
      setRoute((prev) =>
        prev && prev.id === targetId
          ? { ...prev, isCompleted: previousValue }
          : prev
      );
      setSiblingRoutes((prev) =>
        prev.map((item) =>
          item.id === targetId
            ? { ...item, isCompleted: previousValue }
            : item
        )
      );
    }
  }, [route]);

  const handleToggleFavorite = useCallback(async () => {
    if (!route) {
      return;
    }
    const targetId = route.id;
    const previousValue = Boolean(route.isFavorite);
    const optimisticValue = !previousValue;

    setRoute((prev) =>
      prev && prev.id === targetId
        ? { ...prev, isFavorite: optimisticValue }
        : prev
    );
    setSiblingRoutes((prev) =>
      prev.map((item) =>
        item.id === targetId
          ? { ...item, isFavorite: optimisticValue }
          : item
      )
    );
    void Haptics.selectionAsync();

    try {
      const persisted = await toggleRouteFavorite(targetId);
      setRoute((prev) =>
        prev && prev.id === targetId
          ? { ...prev, isFavorite: persisted }
          : prev
      );
      setSiblingRoutes((prev) =>
        prev.map((item) =>
          item.id === targetId ? { ...item, isFavorite: persisted } : item
        )
      );
    } catch (error) {
      console.error('Errore aggiornamento stato preferito:', error);
      setRoute((prev) =>
        prev && prev.id === targetId
          ? { ...prev, isFavorite: previousValue }
          : prev
      );
      setSiblingRoutes((prev) =>
        prev.map((item) =>
          item.id === targetId
            ? { ...item, isFavorite: previousValue }
            : item
        )
      );
    }
  }, [route]);

  const handleToggleDimming = useCallback(() => {
    setDimmingEnabled((prev) => !prev);
    void Haptics.selectionAsync();
  }, []);

  const handleEdit = useCallback(() => {
    if (!route) {
      return;
    }
    const settings = cloudSettings ?? { role: 'viewer' as const, deviceId: '' };
    if (!canModifyRoute(route, settings, isCloudConfigured())) {
      Alert.alert(
        'Non autorizzato',
        settings.role === 'viewer'
          ? 'Inserisci il PIN del gruppo in Muro & Backup per modificare i tuoi tracciati.'
          : 'Puoi modificare solo i tracciati creati da questo telefono (o con PIN Admin).'
      );
      return;
    }
    router.push({ pathname: '/route-editor', params: { id: route.id } });
  }, [cloudSettings, route, router]);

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
    if (Platform.OS === 'web') {
      Alert.alert(
        'Esporta immagine su Web',
        'Su browser usa lo screenshot del dispositivo oppure tocca "Condividi JSON" per scaricare il file del tracciato.'
      );
      return;
    }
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

  const handleConfirmDelete = useCallback(() => {
    if (!route) {
      return;
    }
    const settings = cloudSettings ?? { role: 'viewer' as const, deviceId: '' };
    if (!canModifyRoute(route, settings, isCloudConfigured())) {
      Alert.alert(
        'Non autorizzato',
        settings.role === 'viewer'
          ? 'Inserisci il PIN del gruppo in Muro & Backup per eliminare i tuoi tracciati.'
          : 'Puoi eliminare solo i tracciati creati da questo telefono (o con PIN Admin).'
      );
      return;
    }
    const targetRoute = route;
    Alert.alert(
      'Elimina tracciato',
      `Vuoi eliminare definitivamente "${targetRoute.name}"?`,
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await deleteRoute(targetRoute.id);
                void queueAndPushRouteDelete(targetRoute.id);
                await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                router.back();
              } catch (error) {
                const message =
                  error instanceof Error
                    ? error.message
                    : 'Impossibile eliminare il tracciato.';
                Alert.alert('Errore eliminazione', message);
              }
            })();
          },
        },
      ]
    );
  }, [cloudSettings, route, router]);

  const handleOpenMenu = useCallback(() => {
    if (!route) {
      return;
    }
    const buttons: AlertButton[] = [
      {
        text: 'Modifica',
        onPress: handleEdit,
      },
    ];
    if (isAdmin) {
      buttons.push({
        text: 'Aggiungi a lista...',
        onPress: () => setAddToListVisible(true),
      });
    }
    buttons.push(
      {
        text: 'Esporta PNG',
        onPress: () => {
          void handleExportPng();
        },
      },
      {
        text: 'Condividi JSON',
        onPress: () => {
          void handleShareJson();
        },
      },
      {
        text: 'Elimina tracciato',
        style: 'destructive',
        onPress: handleConfirmDelete,
      },
      {
        text: 'Annulla',
        style: 'cancel',
      }
    );
    Alert.alert('Opzioni tracciato', route.name, buttons);
  }, [
    handleConfirmDelete,
    handleEdit,
    handleExportPng,
    handleShareJson,
    isAdmin,
    route,
  ]);

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: isFullscreen ? '#000000' : '#181B22' },
      ]}
    >
      <StatusBar barStyle="light-content" />

      {!isFullscreen ? (
        <View
          style={[
            styles.topBar,
            {
              backgroundColor: gradeColor,
              paddingTop: insets.top,
            },
          ]}
        >
          <View style={styles.topBarInner}>
            <Pressable
              onPress={() => router.back()}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Torna indietro"
              style={({ pressed }) => [
                styles.topBarButton,
                pressed && styles.topBarButtonPressed,
              ]}
            >
              <ChevronLeftIcon size={24} color="#FFFFFF" />
            </Pressable>

            <Text numberOfLines={1} style={styles.topBarTitle}>
              {route?.name ?? ''}
            </Text>

            <Pressable
              disabled={!route}
              onPress={handleOpenMenu}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Opzioni tracciato"
              style={({ pressed }) => [
                styles.topBarButton,
                !route && styles.topBarButtonDisabled,
                pressed && route ? styles.topBarButtonPressed : null,
              ]}
            >
              <MoreDotsIcon size={22} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.accentCta} />
        </View>
      ) : !route ? (
        <View style={styles.centerState}>
          <Text style={styles.emptyText}>Tracciato non trovato.</Text>
          <Pressable
            onPress={() => router.back()}
            style={[styles.backPill, { backgroundColor: colors.accentCta }]}
          >
            <Text style={styles.backPillText}>Torna indietro</Text>
          </Pressable>
        </View>
      ) : !wall || !wall.imageUri ? (
        <View style={styles.centerState}>
          <Text style={styles.emptyText}>
            Foto del muro mancante. Caricala in Muro & Backup per visualizzare il tracciato.
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.canvasWrapper}>
            <WallCanvas
              wall={wall}
              leftWall={visibleLeftWall}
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
              <View
                pointerEvents="box-none"
                style={[
                  styles.fullscreenTitleWrapper,
                  {
                    top: Math.max(14, insets.top + 10),
                    left: Math.max(16, insets.left + 16),
                    right: Math.max(68, insets.right + 68),
                  },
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
              </View>
            ) : null}

            <Pressable
              onPress={() => {
                setIsFullscreen((prev) => !prev);
                void Haptics.selectionAsync();
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={
                isFullscreen ? 'Esci da schermo intero' : 'Schermo intero'
              }
              style={({ pressed }) => [
                styles.canvasCircleButton,
                styles.fullscreenCornerButton,
                {
                  top: isFullscreen ? Math.max(12, insets.top + 8) : 12,
                  right: isFullscreen ? Math.max(12, insets.right + 12) : 12,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              {isFullscreen ? (
                <CollapseIcon size={20} color="#FFFFFF" />
              ) : (
                <ExpandIcon size={20} color="#FFFFFF" />
              )}
            </Pressable>

            {siblingRoutes.length > 1 ? (
              <>
                <Pressable
                  onPress={() => {
                    void Haptics.selectionAsync();
                    handleGoPrev();
                  }}
                  disabled={!hasPrev}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Tracciato precedente"
                  style={({ pressed }) => [
                    styles.canvasCircleButton,
                    styles.sideArrowLeft,
                    { left: isFullscreen ? Math.max(12, insets.left + 12) : 12 },
                    !hasPrev && styles.sideArrowDisabled,
                    pressed && hasPrev && styles.sideArrowPressed,
                  ]}
                >
                  <ChevronLeftIcon size={24} color="#FFFFFF" />
                </Pressable>
                <Pressable
                  onPress={() => {
                    void Haptics.selectionAsync();
                    handleGoNext();
                  }}
                  disabled={!hasNext}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Tracciato successivo"
                  style={({ pressed }) => [
                    styles.canvasCircleButton,
                    styles.sideArrowRight,
                    { right: isFullscreen ? Math.max(12, insets.right + 12) : 12 },
                    !hasNext && styles.sideArrowDisabled,
                    pressed && hasNext && styles.sideArrowPressed,
                  ]}
                >
                  <ChevronRightIcon size={24} color="#FFFFFF" />
                </Pressable>
              </>
            ) : null}

            {inspectedSteps.length > 0 ? (
              <View
                style={[
                  styles.holdTooltip,
                  {
                    bottom: isFullscreen ? Math.max(16, insets.bottom + 12) : 12,
                    left: isFullscreen ? Math.max(16, insets.left + 16) : 16,
                    right: isFullscreen ? Math.max(16, insets.right + 16) : 16,
                  },
                ]}
              >
                <View style={styles.holdTooltipBody}>
                  {inspectedSteps.map((step) => {
                    const limbTag = STEP_LIMB_TAGS[step.limb];
                    const matchSym = MATCH_RULE_SYMBOLS[step.matchRule];
                    return (
                      <Text
                        key={step.id}
                        numberOfLines={2}
                        style={styles.holdTooltipText}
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
                  accessibilityRole="button"
                  accessibilityLabel="Chiudi dettaglio presa"
                >
                  <Text style={styles.holdTooltipClose}>✕</Text>
                </Pressable>
              </View>
            ) : null}
          </View>

          {!isFullscreen ? (
            <RouteViewerSheet
              route={route}
              gradeColor={gradeColor}
              dimmingEnabled={dimmingEnabled}
              exporting={exporting}
              bottomInset={insets.bottom}
              onToggleCompleted={() => {
                void handleToggleCompleted();
              }}
              onToggleFavorite={() => {
                void handleToggleFavorite();
              }}
              onToggleDimming={handleToggleDimming}
              onEdit={handleEdit}
              onExportPng={() => {
                void handleExportPng();
              }}
              onShareJson={() => {
                void handleShareJson();
              }}
            />
          ) : null}

          <View
            collapsable={false}
            pointerEvents="none"
            style={styles.offscreenPosterWrapper}
          >
            <ExportPoster
              ref={posterRef}
              wall={wall}
              leftWall={visibleLeftWall}
              secondaryWall={visibleSecondaryWall}
              holds={holds}
              route={route}
              dimmingEnabled={dimmingEnabled}
            />
          </View>
        </>
      )}

      <AddToListModal
        visible={isAdmin && addToListVisible && Boolean(route)}
        routeId={route?.id ?? null}
        routeName={route?.name}
        onClose={() => setAddToListVisible(false)}
      />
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
  topBarButtonDisabled: {
    opacity: 0.4,
  },
  topBarTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  canvasWrapper: {
    flex: 1,
    backgroundColor: '#000000',
    position: 'relative',
  },
  canvasCircleButton: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.52)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullscreenCornerButton: {
    right: 12,
    zIndex: 20,
  },
  sideArrowLeft: {
    left: 10,
    top: '50%',
    marginTop: -22,
    zIndex: 15,
  },
  sideArrowRight: {
    right: 10,
    top: '50%',
    marginTop: -22,
    zIndex: 15,
  },
  sideArrowDisabled: {
    opacity: 0.25,
  },
  sideArrowPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.94 }],
  },
  fullscreenTitleWrapper: {
    position: 'absolute',
    left: 12,
    right: 68,
    alignItems: 'flex-start',
    zIndex: 15,
  },
  fullscreenTitlePill: {
    flexShrink: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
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
  holdTooltip: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 25,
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
  holdTooltipBody: {
    flex: 1,
    gap: 3,
  },
  holdTooltipText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  holdTooltipClose: {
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
    color: '#F1F5F9',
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
  offscreenPosterWrapper: {
    position: 'absolute',
    left: -10000,
    top: 0,
    width: 720,
  },
});
