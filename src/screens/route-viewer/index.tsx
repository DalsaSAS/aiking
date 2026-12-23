import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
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
import {
  canGradeProject,
  canManageLists,
  canModifyRoute,
} from '@/cloud/permissions';
import {
  queueAndPushRouteDelete,
  queueAndPushRouteProjectGrade,
  queueAndPushRouteState,
} from '@/cloud/sync-service';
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
  updateRouteProjectGrade,
} from '@/db/repository';
import { shareJsonFile } from '@/screens/shared/file-share';
import { exportRoutePosterWeb } from '@/screens/shared/web-poster-export';
import {
  CheckIcon,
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
  GRADED_FONT_GRADES,
  isProjectGrade,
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
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isLandscape = windowWidth > windowHeight;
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
  const posterImagesResolveRef = useRef<(() => void) | null>(null);
  const [posterMounted, setPosterMounted] = useState(false);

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
  const [gradeModalVisible, setGradeModalVisible] = useState(false);
  const [savingProjectGrade, setSavingProjectGrade] = useState(false);
  const [dualGradeMode, setDualGradeMode] = useState(false);
  const [draftPrimaryGrade, setDraftPrimaryGrade] = useState<FontGrade | null>(
    null
  );
  const [draftSecondaryGrade, setDraftSecondaryGrade] =
    useState<FontGrade | null>(null);
  const [activeDraftSlot, setActiveDraftSlot] = useState<
    'primary' | 'secondary'
  >('primary');

  const isAdmin = canManageLists(
    cloudSettings ?? { role: 'viewer' },
    isCloudConfigured()
  );

  const canGrade = Boolean(
    route &&
      canGradeProject(
        route,
        cloudSettings ?? { role: 'viewer' },
        isCloudConfigured()
      )
  );

  const projectGradeMode = useMemo<
    'single' | 'secondary_only' | 'primary_only' | 'giro_pure'
  >(() => {
    if (!route || route.type !== 'giro') {
      return 'single';
    }
    const primaryIsProject = isProjectGrade(route.gradeFont);
    const secondaryIsProject = isProjectGrade(route.secondaryGradeFont);
    if (!primaryIsProject && secondaryIsProject) {
      return 'secondary_only';
    }
    if (
      primaryIsProject &&
      route.secondaryGradeFont &&
      !secondaryIsProject
    ) {
      return 'primary_only';
    }
    if (primaryIsProject) {
      return 'giro_pure';
    }
    return 'single';
  }, [route]);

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
      setGradeModalVisible(false);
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
      void queueAndPushRouteState(targetId);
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
      void queueAndPushRouteState(targetId);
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

  const handleOpenGradeModal = useCallback(() => {
    if (!canGrade) {
      return;
    }
    setDualGradeMode(false);
    setDraftPrimaryGrade(null);
    setDraftSecondaryGrade(null);
    setActiveDraftSlot('primary');
    setGradeModalVisible(true);
    void Haptics.selectionAsync();
  }, [canGrade]);

  const handleCloseGradeModal = useCallback(() => {
    if (savingProjectGrade) {
      return;
    }
    setGradeModalVisible(false);
    setDualGradeMode(false);
    setDraftPrimaryGrade(null);
    setDraftSecondaryGrade(null);
    setActiveDraftSlot('primary');
  }, [savingProjectGrade]);

  const handleSaveProjectGrade = useCallback(
    async (nextGrade: FontGrade, nextSecondary?: FontGrade) => {
      if (!route || savingProjectGrade) {
        return;
      }
      const targetId = route.id;
      const resolvedSecondary =
        route.type === 'giro' && nextSecondary && nextSecondary !== nextGrade
          ? nextSecondary
          : undefined;

      setSavingProjectGrade(true);
      try {
        const updated = await updateRouteProjectGrade(
          targetId,
          nextGrade,
          resolvedSecondary
        );
        setRoute((prev) => (prev && prev.id === targetId ? updated : prev));
        setSiblingRoutes((prev) =>
          prev.map((item) => {
            if (item.id !== targetId) {
              return item;
            }
            const nextItem: Route = {
              ...item,
              gradeFont: updated.gradeFont,
              ...(updated.updatedAt ? { updatedAt: updated.updatedAt } : {}),
            };
            if (updated.secondaryGradeFont) {
              nextItem.secondaryGradeFont = updated.secondaryGradeFont;
            } else {
              delete nextItem.secondaryGradeFont;
            }
            return nextItem;
          })
        );
        setGradeModalVisible(false);
        setDualGradeMode(false);
        setDraftPrimaryGrade(null);
        setDraftSecondaryGrade(null);
        setActiveDraftSlot('primary');
        void queueAndPushRouteProjectGrade(
          targetId,
          updated.gradeFont,
          updated.secondaryGradeFont
        )
          .then(async (result) => {
            if (!result.synced || !result.error) {
              return;
            }
            const canonical = await getRouteWithSteps(targetId);
            if (!canonical) {
              return;
            }
            setRoute((prev) =>
              prev && prev.id === targetId ? canonical : prev
            );
            setSiblingRoutes((prev) =>
              prev.map((item) => {
                if (item.id !== targetId) {
                  return item;
                }
                const nextItem: Route = {
                  ...item,
                  gradeFont: canonical.gradeFont,
                  ...(canonical.updatedAt
                    ? { updatedAt: canonical.updatedAt }
                    : {}),
                };
                if (canonical.secondaryGradeFont) {
                  nextItem.secondaryGradeFont = canonical.secondaryGradeFont;
                } else {
                  delete nextItem.secondaryGradeFont;
                }
                return nextItem;
              })
            );
          })
          .catch(() => {});
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        );
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Impossibile salvare il grado del progetto.';
        Alert.alert('Errore salvataggio grado', message);
      } finally {
        setSavingProjectGrade(false);
      }
    },
    [route, savingProjectGrade]
  );

  const handleToggleDualGradeMode = useCallback(() => {
    void Haptics.selectionAsync();
    setDualGradeMode((prev) => {
      const next = !prev;
      if (!next) {
        setDraftPrimaryGrade(null);
        setDraftSecondaryGrade(null);
        setActiveDraftSlot('primary');
      } else {
        setActiveDraftSlot('primary');
      }
      return next;
    });
  }, []);

  const handlePressProjectGradeTile = useCallback(
    (pickedGrade: FontGrade) => {
      if (!route || savingProjectGrade) {
        return;
      }
      if (projectGradeMode === 'secondary_only') {
        void handleSaveProjectGrade(
          route.gradeFont,
          pickedGrade === route.gradeFont ? undefined : pickedGrade
        );
        return;
      }
      if (projectGradeMode === 'primary_only') {
        void handleSaveProjectGrade(
          pickedGrade,
          pickedGrade === route.secondaryGradeFont
            ? undefined
            : route.secondaryGradeFont
        );
        return;
      }
      if (projectGradeMode === 'giro_pure' && dualGradeMode) {
        void Haptics.selectionAsync();
        if (activeDraftSlot === 'primary') {
          setDraftPrimaryGrade(pickedGrade);
          if (draftSecondaryGrade === pickedGrade) {
            setDraftSecondaryGrade(null);
          }
          setActiveDraftSlot('secondary');
        } else {
          if (pickedGrade === draftPrimaryGrade) {
            setDraftSecondaryGrade(null);
          } else {
            setDraftSecondaryGrade(pickedGrade);
          }
        }
        return;
      }
      void handleSaveProjectGrade(pickedGrade, undefined);
    },
    [
      activeDraftSlot,
      draftPrimaryGrade,
      draftSecondaryGrade,
      dualGradeMode,
      handleSaveProjectGrade,
      projectGradeMode,
      route,
      savingProjectGrade,
    ]
  );

  const handleConfirmDualGrade = useCallback(() => {
    if (!draftPrimaryGrade || savingProjectGrade) {
      return;
    }
    const nextSecondary =
      draftSecondaryGrade && draftSecondaryGrade !== draftPrimaryGrade
        ? draftSecondaryGrade
        : undefined;
    void handleSaveProjectGrade(draftPrimaryGrade, nextSecondary);
  }, [
    draftPrimaryGrade,
    draftSecondaryGrade,
    handleSaveProjectGrade,
    savingProjectGrade,
  ]);

  const handleEdit = useCallback(() => {
    if (!route) {
      return;
    }
    const settings = cloudSettings ?? {
      role: 'viewer' as const,
      deviceId: '',
      userId: null,
    };
    if (!canModifyRoute(route, settings, isCloudConfigured())) {
      Alert.alert(
        'Non autorizzato',
        settings.role === 'viewer'
          ? 'Accedi o registrati nella tab Home per modificare i tuoi tracciati.'
          : 'Puoi modificare solo i tracciati creati dal tuo account (o da Admin).'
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

  const handlePosterImagesLoaded = useCallback(() => {
    const resolve = posterImagesResolveRef.current;
    posterImagesResolveRef.current = null;
    resolve?.();
  }, []);

  const handleExportPng = useCallback(async () => {
    if (!route || !wall || exporting) {
      return;
    }
    setExporting(true);
    try {
      if (Platform.OS === 'web') {
        const result = await exportRoutePosterWeb({
          wall,
          leftWall: visibleLeftWall,
          secondaryWall: visibleSecondaryWall,
          holds,
          route,
          dimmingEnabled,
        });
        if (result === 'downloaded') {
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success
          );
        }
        return;
      }

      const waitForImages = new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          if (posterImagesResolveRef.current === done) {
            posterImagesResolveRef.current = null;
          }
          resolve();
        }, 2500);
        const done = () => {
          clearTimeout(timer);
          resolve();
        };
        posterImagesResolveRef.current = done;
      });

      setPosterMounted(true);
      await waitForImages;
      // Allow two animation frames so expo-image bitmaps commit to native layer before snapshot
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );

      if (!posterRef.current) {
        throw new Error('Anteprima poster non pronta. Riprova tra un attimo.');
      }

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
      posterImagesResolveRef.current = null;
      setPosterMounted(false);
      setExporting(false);
    }
  }, [
    dimmingEnabled,
    exporting,
    holds,
    route,
    savePngToGallery,
    sharePngFile,
    visibleLeftWall,
    visibleSecondaryWall,
    wall,
  ]);

  const handleConfirmDelete = useCallback(() => {
    if (!route) {
      return;
    }
    const settings = cloudSettings ?? {
      role: 'viewer' as const,
      deviceId: '',
      userId: null,
    };
    if (!canModifyRoute(route, settings, isCloudConfigured())) {
      Alert.alert(
        'Non autorizzato',
        settings.role === 'viewer'
          ? 'Accedi o registrati nella tab Home per eliminare i tuoi tracciati.'
          : 'Puoi eliminare solo i tracciati creati dal tuo account (o da Admin).'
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
    const buttons: AlertButton[] = [];
    if (canGrade) {
      buttons.push({
        text: 'Grada progetto',
        onPress: handleOpenGradeModal,
      });
    }
    buttons.push({
      text: 'Modifica',
      onPress: handleEdit,
    });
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
    canGrade,
    handleConfirmDelete,
    handleEdit,
    handleExportPng,
    handleOpenGradeModal,
    handleShareJson,
    isAdmin,
    route,
  ]);

  const fullscreenTop = isLandscape
    ? Math.max(12, Math.min(insets.top, 16))
    : Math.max(14, insets.top + 10);
  const fullscreenLeft = isLandscape
    ? Platform.OS === 'ios'
      ? 22
      : Math.max(16, Math.min(insets.left > 0 ? insets.left + 8 : 16, 28))
    : Math.max(14, insets.left + 14);
  const fullscreenRight = isLandscape
    ? Platform.OS === 'ios'
      ? 22
      : Math.max(16, Math.min(insets.right > 0 ? insets.right + 8 : 16, 28))
    : Math.max(12, insets.right + 12);

  return (
    <View style={styles.root}>
      {Platform.OS !== 'web' && posterMounted && route && wall && wall.imageUri ? (
        <View
          collapsable={false}
          pointerEvents="none"
          style={styles.posterCaptureHost}
        >
          <ExportPoster
            ref={posterRef}
            wall={wall}
            leftWall={visibleLeftWall}
            secondaryWall={visibleSecondaryWall}
            holds={holds}
            route={route}
            dimmingEnabled={dimmingEnabled}
            onImagesLoaded={handlePosterImagesLoaded}
          />
        </View>
      ) : null}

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
                    top: fullscreenTop,
                    left: fullscreenLeft,
                    right: fullscreenRight + 54,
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
                  top: isFullscreen ? Math.max(8, fullscreenTop - 2) : 12,
                  right: isFullscreen ? fullscreenRight : 12,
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
              canGradeProject={canGrade}
              onOpenGradeProject={handleOpenGradeModal}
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
        </>
      )}

      <AddToListModal
        visible={isAdmin && addToListVisible && Boolean(route)}
        routeId={route?.id ?? null}
        routeName={route?.name}
        onClose={() => setAddToListVisible(false)}
      />

      <Modal
        visible={gradeModalVisible && Boolean(route)}
        transparent
        animationType="fade"
        onRequestClose={handleCloseGradeModal}
      >
        <View style={styles.gradeModalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={handleCloseGradeModal}
            accessibilityRole="button"
            accessibilityLabel="Chiudi finestra grado"
          />
          <View style={styles.gradeModalCard}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.gradeModalScrollContent}
            >
              <Text style={styles.gradeModalTitle}>
              {projectGradeMode === 'secondary_only'
                ? 'Grada 2° top'
                : projectGradeMode === 'primary_only'
                  ? 'Grada 1° top'
                  : 'Grada Progetto'}
            </Text>

            <Text style={styles.gradeModalSubtitle}>
              {projectGradeMode === 'secondary_only' && route
                ? `1° grado: ${route.gradeFont} — tocca il 2° grado per salvare`
                : projectGradeMode === 'primary_only' &&
                    route?.secondaryGradeFont
                  ? `2° grado: ${route.secondaryGradeFont} — tocca il 1° grado per salvare`
                  : projectGradeMode === 'giro_pure' && dualGradeMode
                    ? 'Seleziona 1° e 2° grado, poi tocca Salva grado'
                    : 'Tocca il grado per salvare subito'}
            </Text>

            {projectGradeMode === 'giro_pure' ? (
              <View style={styles.dualGradeControls}>
                <Pressable
                  onPress={handleToggleDualGradeMode}
                  disabled={savingProjectGrade}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: dualGradeMode }}
                  accessibilityLabel="Aggiungi anche 2° grado"
                  style={({ pressed }) => [
                    styles.dualGradeToggleChip,
                    dualGradeMode && styles.dualGradeToggleChipActive,
                    pressed && styles.gradeModalPressed,
                  ]}
                >
                  {dualGradeMode ? (
                    <CheckIcon size={14} color="#FFFFFF" />
                  ) : null}
                  <Text
                    style={[
                      styles.dualGradeToggleText,
                      dualGradeMode && styles.dualGradeToggleTextActive,
                    ]}
                  >
                    + Aggiungi anche 2° grado
                  </Text>
                </Pressable>

                {dualGradeMode ? (
                  <View style={styles.dualSlotsRow}>
                    <Pressable
                      onPress={() => {
                        void Haptics.selectionAsync();
                        setActiveDraftSlot('primary');
                      }}
                      accessibilityRole="button"
                      accessibilityState={{
                        selected: activeDraftSlot === 'primary',
                      }}
                      style={({ pressed }) => [
                        styles.dualSlotPill,
                        activeDraftSlot === 'primary' &&
                          styles.dualSlotPillActive,
                        pressed && styles.gradeModalPressed,
                      ]}
                    >
                      <Text style={styles.dualSlotLabel}>1° grado</Text>
                      <Text
                        style={[
                          styles.dualSlotValue,
                          draftPrimaryGrade
                            ? { color: getGradeRangeColor(draftPrimaryGrade) }
                            : styles.dualSlotPlaceholder,
                        ]}
                      >
                        {draftPrimaryGrade ?? '—'}
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => {
                        void Haptics.selectionAsync();
                        setActiveDraftSlot('secondary');
                      }}
                      accessibilityRole="button"
                      accessibilityState={{
                        selected: activeDraftSlot === 'secondary',
                      }}
                      style={({ pressed }) => [
                        styles.dualSlotPill,
                        activeDraftSlot === 'secondary' &&
                          styles.dualSlotPillActive,
                        pressed && styles.gradeModalPressed,
                      ]}
                    >
                      <Text style={styles.dualSlotLabel}>2° grado</Text>
                      <Text
                        style={[
                          styles.dualSlotValue,
                          draftSecondaryGrade
                            ? { color: getGradeRangeColor(draftSecondaryGrade) }
                            : styles.dualSlotPlaceholder,
                        ]}
                      >
                        {draftSecondaryGrade ?? '—'}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ) : null}

            <View style={styles.gradeGrid}>
              {GRADED_FONT_GRADES.map((grade) => {
                const itemColor = getGradeRangeColor(grade);
                const isSelectedPrimary =
                  projectGradeMode === 'giro_pure' &&
                  dualGradeMode &&
                  draftPrimaryGrade === grade;
                const isSelectedSecondary =
                  projectGradeMode === 'giro_pure' &&
                  dualGradeMode &&
                  draftSecondaryGrade === grade;
                const isSelected = isSelectedPrimary || isSelectedSecondary;
                return (
                  <Pressable
                    key={grade}
                    disabled={savingProjectGrade}
                    onPress={() => handlePressProjectGradeTile(grade)}
                    accessibilityRole="button"
                    accessibilityLabel={`Seleziona grado ${grade}`}
                    accessibilityState={{ selected: isSelected }}
                    style={({ pressed }) => [
                      styles.gradeGridItem,
                      isSelected
                        ? {
                            backgroundColor: itemColor,
                            borderColor: itemColor,
                          }
                        : {
                            backgroundColor: '#242934',
                            borderColor: `${itemColor}66`,
                          },
                      savingProjectGrade && styles.gradeModalDisabled,
                      pressed && !savingProjectGrade && styles.gradeModalPressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.gradeGridText,
                        isSelected
                          ? styles.gradeGridTextActive
                          : styles.gradeGridTextIdle,
                      ]}
                    >
                      {grade}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {projectGradeMode === 'giro_pure' && dualGradeMode ? (
              <Pressable
                disabled={!draftPrimaryGrade || savingProjectGrade}
                onPress={handleConfirmDualGrade}
                accessibilityRole="button"
                accessibilityLabel="Salva grado"
                style={({ pressed }) => [
                  styles.gradeModalSaveButton,
                  (!draftPrimaryGrade || savingProjectGrade) &&
                    styles.gradeModalDisabled,
                  pressed &&
                    draftPrimaryGrade &&
                    !savingProjectGrade &&
                    styles.gradeModalPressed,
                ]}
              >
                <Text style={styles.gradeModalSaveText}>
                  {savingProjectGrade
                    ? 'Salvo...'
                    : draftPrimaryGrade
                      ? draftSecondaryGrade
                        ? `Salva grado (${draftPrimaryGrade}-${draftSecondaryGrade})`
                        : `Salva grado (${draftPrimaryGrade})`
                      : 'Salva grado'}
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              disabled={savingProjectGrade}
              onPress={handleCloseGradeModal}
              accessibilityRole="button"
              accessibilityLabel="Annulla"
              style={({ pressed }) => [
                styles.gradeModalCancelButton,
                pressed && styles.gradeModalPressed,
              ]}
            >
              <Text style={styles.gradeModalCancelText}>Annulla</Text>
            </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    position: 'relative',
  },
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
    alignSelf: 'flex-start',
    maxWidth: '100%',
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
  posterCaptureHost: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 720,
    opacity: 1,
  },
  gradeModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'center',
    padding: 20,
  },
  gradeModalCard: {
    backgroundColor: '#181B22',
    borderColor: '#2E3545',
    borderRadius: 20,
    borderWidth: 1,
    maxHeight: '88%',
    overflow: 'hidden',
  },
  gradeModalScrollContent: {
    padding: 18,
    gap: 12,
  },
  gradeModalTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  gradeModalSubtitle: {
    color: '#9CA3AF',
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  dualGradeControls: {
    gap: 10,
  },
  dualGradeToggleChip: {
    alignSelf: 'center',
    minHeight: 36,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#384052',
    backgroundColor: '#242934',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dualGradeToggleChipActive: {
    borderColor: '#EC1C3E',
    backgroundColor: 'rgba(236, 28, 62, 0.2)',
  },
  dualGradeToggleText: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '700',
  },
  dualGradeToggleTextActive: {
    color: '#FFFFFF',
  },
  dualSlotsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  dualSlotPill: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#363E50',
    backgroundColor: '#242934',
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  dualSlotPillActive: {
    borderColor: '#EC1C3E',
    backgroundColor: '#2A2230',
  },
  dualSlotLabel: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  dualSlotValue: {
    fontSize: 16,
    fontWeight: '900',
    fontStyle: 'italic',
  },
  dualSlotPlaceholder: {
    color: '#64748B',
    fontStyle: 'normal',
  },
  gradeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'center',
  },
  gradeGridItem: {
    width: 58,
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradeGridText: {
    fontSize: 14,
    fontWeight: '800',
  },
  gradeGridTextActive: {
    color: '#FFFFFF',
    fontStyle: 'italic',
  },
  gradeGridTextIdle: {
    color: '#E5E7EB',
  },
  gradeModalSaveButton: {
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: '#EC1C3E',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  gradeModalSaveText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  gradeModalCancelButton: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradeModalCancelText: {
    color: '#9CA3AF',
    fontSize: 14,
    fontWeight: '600',
  },
  gradeModalDisabled: {
    opacity: 0.45,
  },
  gradeModalPressed: {
    opacity: 0.78,
  },
});
