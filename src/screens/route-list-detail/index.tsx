import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import * as Haptics from 'expo-haptics';
import {
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isCloudConfigured } from '@/cloud/config';
import { canManageLists, canModifyRoute } from '@/cloud/permissions';
import {
  queueAndPushListDelete,
  queueAndPushListUpsert,
  queueAndPushRouteDelete,
  queueAndPushRouteState,
  syncWithCloud,
} from '@/cloud/sync-service';
import { RouteCard } from '@/components/route-card';
import { ROUTE_TYPE_LABELS } from '@/constants';
import {
  deleteRoute,
  deleteRouteList,
  exportSingleRouteJson,
  getCloudSettings,
  getRouteList,
  getRouteStepIndex,
  listAllRoutes,
  saveRouteList,
  toggleRouteCompleted,
  toggleRouteFavorite,
} from '@/db/repository';
import { shareJsonFile } from '@/screens/shared/file-share';
import {
  BoulderIcon,
  CheckIcon,
  ChevronLeftIcon,
  CloseIcon,
  EditIcon,
  PlusIcon,
  RockWallIcon,
  SearchIcon,
  TrashIcon,
} from '@/screens/shared/icons';
import { useThemeColors } from '@/theme';
import type { CloudSettings, Route, RouteList } from '@/types/climbing';
import { formatRouteGrade, getGradeRangeColor } from '@/utils/font-grades';

type TypeFilter = 'all' | 'boulder' | 'giro';

export function RouteListDetailScreen() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const listId = typeof params.id === 'string' ? params.id : '';

  const [list, setList] = useState<RouteList | null>(null);
  const [allRoutes, setAllRoutes] = useState<Route[]>([]);
  const [stepCounts, setStepCounts] = useState<Record<string, number>>({});
  const [cloudSettings, setCloudSettings] = useState<CloudSettings | null>(
    null
  );
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [renameVisible, setRenameVisible] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  const [pickerVisible, setPickerVisible] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerFilter, setPickerFilter] = useState<TypeFilter>('all');
  const [draftSelectedIds, setDraftSelectedIds] = useState<string[]>([]);
  const [savingPicker, setSavingPicker] = useState(false);

  const isAdmin = canManageLists(
    cloudSettings ?? { role: 'viewer' },
    isCloudConfigured()
  );

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (!listId) {
        setLoading(false);
        return;
      }
      if (isRefresh) {
        setRefreshing(true);
      }
      try {
        if (isRefresh && isCloudConfigured()) {
          await syncWithCloud(false);
        }
        const [loadedList, routes, stepIndex, settings] = await Promise.all([
          getRouteList(listId),
          listAllRoutes(),
          getRouteStepIndex(),
          getCloudSettings(),
        ]);
        setList(loadedList);
        setAllRoutes(routes);
        setStepCounts(stepIndex.stepCounts);
        setCloudSettings(settings);
      } catch (error) {
        console.error('Errore caricamento dettaglio lista:', error);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [listId]
  );

  useFocusEffect(
    useCallback(() => {
      void loadData(false);
    }, [loadData])
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const routesById = useMemo(
    () => new Map(allRoutes.map((route) => [route.id, route])),
    [allRoutes]
  );

  const orderedRoutes = useMemo<Route[]>(() => {
    if (!list) {
      return [];
    }
    const result: Route[] = [];
    for (const id of list.routeIds) {
      const route = routesById.get(id);
      if (route) {
        result.push(route);
      }
    }
    return result;
  }, [list, routesById]);

  const boulderCount = useMemo(
    () => orderedRoutes.filter((r) => r.type === 'boulder').length,
    [orderedRoutes]
  );
  const giroCount = useMemo(
    () => orderedRoutes.filter((r) => r.type === 'giro').length,
    [orderedRoutes]
  );

  const visibleRoutes = useMemo(() => {
    if (typeFilter === 'all') {
      return orderedRoutes;
    }
    return orderedRoutes.filter((r) => r.type === typeFilter);
  }, [orderedRoutes, typeFilter]);

  const promptNeedAuth = useCallback(
    (message: string) => {
      Alert.alert('Accesso richiesto', message, [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Vai alla Home',
          onPress: () => router.navigate('/'),
        },
      ]);
    },
    [router]
  );

  const handleToggleCompleted = useCallback(
    (id: string) => {
      void Haptics.selectionAsync();
      setAllRoutes((prev) =>
        prev.map((route) =>
          route.id === id
            ? { ...route, isCompleted: !route.isCompleted }
            : route
        )
      );
      void (async () => {
        try {
          const persisted = await toggleRouteCompleted(id);
          setAllRoutes((prev) =>
            prev.map((route) =>
              route.id === id ? { ...route, isCompleted: persisted } : route
            )
          );
          void queueAndPushRouteState(id);
        } catch (error) {
          console.error('Errore aggiornamento stato chiusura:', error);
          await loadData(false);
        }
      })();
    },
    [loadData]
  );

  const handleToggleFavorite = useCallback(
    (id: string) => {
      void Haptics.selectionAsync();
      setAllRoutes((prev) =>
        prev.map((route) =>
          route.id === id
            ? { ...route, isFavorite: !route.isFavorite }
            : route
        )
      );
      void (async () => {
        try {
          const persisted = await toggleRouteFavorite(id);
          setAllRoutes((prev) =>
            prev.map((route) =>
              route.id === id ? { ...route, isFavorite: persisted } : route
            )
          );
          void queueAndPushRouteState(id);
        } catch (error) {
          console.error('Errore aggiornamento preferito:', error);
          await loadData(false);
        }
      })();
    },
    [loadData]
  );

  const handleEditRoute = useCallback(
    (id: string) => {
      const target = routesById.get(id);
      const settings = cloudSettings ?? {
        role: 'viewer' as const,
        deviceId: '',
        userId: null,
      };
      if (target && !canModifyRoute(target, settings, isCloudConfigured())) {
        promptNeedAuth(
          settings.role === 'viewer'
            ? 'Accedi o registrati nella tab Home per modificare i tuoi tracciati.'
            : 'Puoi modificare solo i tracciati creati dal tuo account (o da Admin).'
        );
        return;
      }
      router.push({ pathname: '/route-editor', params: { id } });
    },
    [cloudSettings, promptNeedAuth, router, routesById]
  );

  const handleShareJson = useCallback(
    async (id: string) => {
      try {
        const route = routesById.get(id);
        const json = await exportSingleRouteJson(id);
        await shareJsonFile(
          route?.name ?? `tracciato-${id}`,
          json,
          'Condividi tracciato JSON'
        );
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Impossibile condividere il file.';
        Alert.alert('Errore condivisione', message);
      }
    },
    [routesById]
  );

  const handleDeleteRoute = useCallback(
    (id: string) => {
      const target = routesById.get(id);
      const settings = cloudSettings ?? {
        role: 'viewer' as const,
        deviceId: '',
        userId: null,
      };
      if (target && !canModifyRoute(target, settings, isCloudConfigured())) {
        promptNeedAuth(
          settings.role === 'viewer'
            ? 'Accedi o registrati nella tab Home per eliminare i tuoi tracciati.'
            : 'Puoi eliminare solo i tracciati creati dal tuo account (o da Admin).'
        );
        return;
      }
      Alert.alert(
        'Elimina tracciato',
        `Vuoi eliminare definitivamente "${target?.name ?? 'questo tracciato'}"?`,
        [
          { text: 'Annulla', style: 'cancel' },
          {
            text: 'Elimina',
            style: 'destructive',
            onPress: () => {
              void (async () => {
                try {
                  await deleteRoute(id);
                  void queueAndPushRouteDelete(id);
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  await loadData(false);
                } catch (error) {
                  const message =
                    error instanceof Error
                      ? error.message
                      : 'Impossibile eliminare il tracciato.';
                  Alert.alert('Errore', message);
                }
              })();
            },
          },
        ]
      );
    },
    [cloudSettings, loadData, promptNeedAuth, routesById]
  );

  const handleRemoveFromList = useCallback(
    (routeId: string) => {
      if (!isAdmin || !list) {
        return;
      }
      const previousList = list;
      const nextRouteIds = list.routeIds.filter((id) => id !== routeId);
      setList({ ...list, routeIds: nextRouteIds });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

      void (async () => {
        try {
          const saved = await saveRouteList({
            id: list.id,
            name: list.name,
            routeIds: nextRouteIds,
            createdAt: list.createdAt,
          });
          setList(saved);
          void queueAndPushListUpsert(saved.id);
        } catch (error) {
          console.error('Errore rimozione tracciato dalla lista:', error);
          setList(previousList);
          const message =
            error instanceof Error
              ? error.message
              : 'Impossibile rimuovere il tracciato dalla lista.';
          Alert.alert('Errore', message);
        }
      })();
    },
    [isAdmin, list]
  );

  const handleOpenRename = useCallback(() => {
    if (!isAdmin || !list) {
      return;
    }
    void Haptics.selectionAsync();
    setDraftName(list.name);
    setRenameVisible(true);
  }, [isAdmin, list]);

  const handleSaveRename = useCallback(async () => {
    if (!isAdmin || !list || savingRename) {
      return;
    }
    const trimmed = draftName.trim();
    if (!trimmed) {
      return;
    }
    setSavingRename(true);
    try {
      const saved = await saveRouteList({
        id: list.id,
        name: trimmed,
        routeIds: list.routeIds,
        createdAt: list.createdAt,
      });
      setList(saved);
      void queueAndPushListUpsert(saved.id);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setRenameVisible(false);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Impossibile rinominare la lista.';
      Alert.alert('Errore', message);
    } finally {
      setSavingRename(false);
    }
  }, [draftName, isAdmin, list, savingRename]);

  const handleDeleteList = useCallback(() => {
    if (!isAdmin || !list) {
      return;
    }
    Alert.alert(
      'Elimina lista',
      `Vuoi eliminare la lista "${list.name}"? I tracciati al suo interno non verranno eliminati.`,
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await deleteRouteList(list.id);
                void queueAndPushListDelete(list.id);
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                router.back();
              } catch (error) {
                const message =
                  error instanceof Error
                    ? error.message
                    : 'Impossibile eliminare la lista.';
                Alert.alert('Errore', message);
              }
            })();
          },
        },
      ]
    );
  }, [isAdmin, list, router]);

  const handleOpenPicker = useCallback(() => {
    if (!isAdmin || !list) {
      return;
    }
    void Haptics.selectionAsync();
    setPickerQuery('');
    setPickerFilter('all');
    setDraftSelectedIds(list.routeIds.filter((id) => routesById.has(id)));
    setPickerVisible(true);
  }, [isAdmin, list, routesById]);

  const handleClosePicker = useCallback(() => {
    if (savingPicker) {
      return;
    }
    setPickerVisible(false);
  }, [savingPicker]);

  const draftSelectedSet = useMemo(
    () => new Set(draftSelectedIds),
    [draftSelectedIds]
  );

  const handleTogglePickerRoute = useCallback((routeId: string) => {
    void Haptics.selectionAsync();
    setDraftSelectedIds((prev) =>
      prev.includes(routeId)
        ? prev.filter((id) => id !== routeId)
        : [...prev, routeId]
    );
  }, []);

  const handleSavePicker = useCallback(async () => {
    if (!isAdmin || !list || savingPicker) {
      return;
    }
    setSavingPicker(true);
    try {
      const saved = await saveRouteList({
        id: list.id,
        name: list.name,
        routeIds: draftSelectedIds,
        createdAt: list.createdAt,
      });
      setList(saved);
      void queueAndPushListUpsert(saved.id);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setPickerVisible(false);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Impossibile salvare i tracciati nella lista.';
      Alert.alert('Errore', message);
    } finally {
      setSavingPicker(false);
    }
  }, [draftSelectedIds, isAdmin, list, savingPicker]);

  const pickerRoutes = useMemo(() => {
    const query = pickerQuery.trim().toLowerCase();
    return allRoutes.filter((route) => {
      if (pickerFilter !== 'all' && route.type !== pickerFilter) {
        return false;
      }
      if (!query) {
        return true;
      }
      const haystack = [
        route.name,
        route.setterName ?? '',
        formatRouteGrade(route.gradeFont, route.secondaryGradeFont),
        ROUTE_TYPE_LABELS[route.type],
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [allRoutes, pickerFilter, pickerQuery]);

  const listExtraData = useMemo(
    () => ({ stepCounts, isAdmin, visibleRoutes }),
    [isAdmin, stepCounts, visibleRoutes]
  );

  const keyExtractor = useCallback((item: Route) => item.id, []);

  const renderRouteItem = useCallback<ListRenderItem<Route>>(
    ({ item }) => (
      <View style={styles.cardWrapper}>
        <RouteCard
          route={item}
          stepCount={stepCounts[item.id] ?? 0}
          onToggleCompleted={handleToggleCompleted}
          onToggleFavorite={handleToggleFavorite}
          onEdit={handleEditRoute}
          onShareJson={handleShareJson}
          onDelete={handleDeleteRoute}
          onRemoveFromList={isAdmin ? handleRemoveFromList : undefined}
        />
      </View>
    ),
    [
      handleDeleteRoute,
      handleEditRoute,
      handleRemoveFromList,
      handleShareJson,
      handleToggleCompleted,
      handleToggleFavorite,
      isAdmin,
      stepCounts,
    ]
  );

  const renderPickerItem = useCallback<ListRenderItem<Route>>(
    ({ item }) => {
      const isSelected = draftSelectedSet.has(item.id);
      const gradeColor = getGradeRangeColor(
        item.gradeFont,
        item.secondaryGradeFont
      );
      const gradeLabel = formatRouteGrade(
        item.gradeFont,
        item.secondaryGradeFont
      );
      const subtitle =
        item.setterName?.trim() || ROUTE_TYPE_LABELS[item.type];

      return (
        <Pressable
          onPress={() => handleTogglePickerRoute(item.id)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isSelected }}
          accessibilityLabel={`${item.name}, ${gradeLabel}`}
          style={({ pressed }) => [
            styles.pickerRow,
            {
              backgroundColor: colors.card,
              borderColor: isSelected ? colors.accentCta : colors.border,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <View
            style={[
              styles.pickerGradeBadge,
              {
                backgroundColor: `${gradeColor}1F`,
                borderColor: gradeColor,
              },
            ]}
          >
            <Text
              style={[styles.pickerGradeText, { color: gradeColor }]}
              numberOfLines={1}
            >
              {gradeLabel}
            </Text>
          </View>

          <View style={styles.pickerRowContent}>
            <View style={styles.pickerRowTitleLine}>
              {item.type === 'giro' ? (
                <RockWallIcon size={14} color={colors.mutedText} />
              ) : (
                <BoulderIcon size={14} color={colors.mutedText} />
              )}
              <Text
                style={[styles.pickerRowTitle, { color: colors.text }]}
                numberOfLines={1}
              >
                {item.name}
              </Text>
            </View>
            <Text
              style={[styles.pickerRowSubtitle, { color: colors.mutedText }]}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
          </View>

          <View
            style={[
              styles.pickerCheckbox,
              isSelected
                ? {
                    backgroundColor: colors.accentCta,
                    borderColor: colors.accentCta,
                  }
                : {
                    backgroundColor: 'transparent',
                    borderColor: colors.border,
                  },
            ]}
          >
            {isSelected ? <CheckIcon size={14} color="#FFFFFF" /> : null}
          </View>
        </Pressable>
      );
    },
    [colors, draftSelectedSet, handleTogglePickerRoute]
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.headerBar,
          {
            paddingTop: insets.top,
            backgroundColor: colors.card,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <View style={styles.headerInner}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Torna alle liste"
            style={({ pressed }) => [
              styles.headerBackButton,
              pressed && styles.pressed,
            ]}
          >
            <ChevronLeftIcon size={24} color={colors.text} />
          </Pressable>

          <Text
            style={[styles.headerTitle, { color: colors.text }]}
            numberOfLines={1}
            accessibilityRole="header"
          >
            {list?.name ?? 'Lista'}
          </Text>

          <View style={styles.headerRightActions}>
            {isAdmin && list ? (
              <>
                <Pressable
                  onPress={handleOpenRename}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Rinomina lista"
                  style={({ pressed }) => [
                    styles.headerIconButton,
                    { backgroundColor: colors.surface },
                    pressed && styles.pressed,
                  ]}
                >
                  <EditIcon size={17} color={colors.text} />
                </Pressable>
                <Pressable
                  onPress={handleDeleteList}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Elimina lista"
                  style={({ pressed }) => [
                    styles.headerIconButton,
                    { backgroundColor: `${colors.danger}1A` },
                    pressed && styles.pressed,
                  ]}
                >
                  <TrashIcon size={17} color={colors.danger} />
                </Pressable>
              </>
            ) : (
              <View style={styles.headerRightSpacer} />
            )}
          </View>
        </View>
      </View>

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.accentCta} />
        </View>
      ) : !list ? (
        <View style={styles.centerState}>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>
            Lista non trovata
          </Text>
          <Text style={[styles.emptySubtitle, { color: colors.mutedText }]}>
            Questa lista potrebbe essere stata eliminata.
          </Text>
          <Pressable
            onPress={() => router.back()}
            style={({ pressed }) => [
              styles.primaryPillButton,
              {
                backgroundColor: colors.accentCta,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={styles.primaryPillText}>Torna alle liste</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {isAdmin ? (
            <View style={styles.adminCtaContainer}>
              <Pressable
                onPress={handleOpenPicker}
                accessibilityRole="button"
                accessibilityLabel="Aggiungi tracciati alla lista"
                style={({ pressed }) => [
                  styles.addRoutesButton,
                  {
                    backgroundColor: colors.accentCta,
                    opacity: pressed ? 0.9 : 1,
                    transform: [{ scale: pressed ? 0.985 : 1 }],
                  },
                ]}
              >
                <PlusIcon size={18} color="#FFFFFF" />
                <Text style={styles.addRoutesButtonText}>Aggiungi</Text>
              </Pressable>
            </View>
          ) : null}

          {orderedRoutes.length > 0 ? (
            <View style={styles.filterBar}>
              {(
                [
                  { key: 'all', label: `Tutti (${orderedRoutes.length})` },
                  { key: 'boulder', label: `Boulder (${boulderCount})` },
                  { key: 'giro', label: `Giri (${giroCount})` },
                ] as const
              ).map((tab) => {
                const active = typeFilter === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setTypeFilter(tab.key);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.filterPill,
                      {
                        backgroundColor: active
                          ? colors.accentCta
                          : colors.card,
                        borderColor: active
                          ? colors.accentCta
                          : colors.border,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterPillText,
                        { color: active ? '#FFFFFF' : colors.text },
                      ]}
                      numberOfLines={1}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <FlashList
            data={visibleRoutes}
            renderItem={renderRouteItem}
            keyExtractor={keyExtractor}
            extraData={listExtraData}
            refreshing={refreshing}
            onRefresh={() => {
              void loadData(true);
            }}
            contentContainerStyle={[
              styles.listContent,
              { paddingBottom: Math.max(28, insets.bottom + 16) },
            ]}
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  {orderedRoutes.length === 0
                    ? 'Lista vuota'
                    : typeFilter === 'boulder'
                      ? 'Nessun boulder in questa lista'
                      : 'Nessun giro in questa lista'}
                </Text>
                <Text
                  style={[styles.emptySubtitle, { color: colors.mutedText }]}
                >
                  {orderedRoutes.length === 0
                    ? isAdmin
                      ? 'Tocca "+ Aggiungi" per selezionare boulder e giri da inserire in questa lista.'
                      : 'Questa lista non contiene ancora tracciati.'
                    : 'Cambia filtro per vedere gli altri tracciati della lista.'}
                </Text>
                {orderedRoutes.length === 0 && isAdmin ? (
                  <Pressable
                    onPress={handleOpenPicker}
                    style={({ pressed }) => [
                      styles.primaryPillButton,
                      {
                        backgroundColor: colors.accentCta,
                        opacity: pressed ? 0.88 : 1,
                      },
                    ]}
                  >
                    <Text style={styles.primaryPillText}>
                      + Aggiungi tracciati
                    </Text>
                  </Pressable>
                ) : orderedRoutes.length > 0 ? (
                  <Pressable
                    onPress={() => setTypeFilter('all')}
                    style={({ pressed }) => [
                      styles.secondaryPillButton,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.secondaryPillText, { color: colors.text }]}
                    >
                      Mostra tutti
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            }
          />
        </>
      )}

      {/* Admin Rename Modal */}
      <Modal
        visible={renameVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!savingRename) {
            setRenameVisible(false);
          }
        }}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!savingRename) {
                setRenameVisible(false);
              }
            }}
          />
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              Rinomina lista
            </Text>
            <TextInput
              value={draftName}
              onChangeText={setDraftName}
              placeholder="Nome della lista..."
              placeholderTextColor={colors.mutedText}
              autoFocus
              maxLength={60}
              returnKeyType="done"
              onSubmitEditing={() => {
                void handleSaveRename();
              }}
              style={[
                styles.modalInput,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setRenameVisible(false)}
                disabled={savingRename}
                style={({ pressed }) => [
                  styles.modalSecondaryButton,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <Text
                  style={[styles.modalSecondaryText, { color: colors.text }]}
                >
                  Annulla
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  void handleSaveRename();
                }}
                disabled={draftName.trim().length === 0 || savingRename}
                style={({ pressed }) => [
                  styles.modalPrimaryButton,
                  {
                    backgroundColor: colors.accentCta,
                    opacity:
                      draftName.trim().length === 0 || savingRename
                        ? 0.45
                        : pressed
                          ? 0.85
                          : 1,
                  },
                ]}
              >
                {savingRename ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalPrimaryText}>Salva</Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Admin Multi-Route Picker Modal */}
      <Modal
        visible={pickerVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={handleClosePicker}
      >
        <View
          style={[
            styles.pickerContainer,
            { backgroundColor: colors.background },
          ]}
        >
          <View
            style={[
              styles.headerBar,
              {
                paddingTop: insets.top,
                backgroundColor: colors.card,
                borderBottomColor: colors.border,
              },
            ]}
          >
            <View style={styles.headerInner}>
              <Pressable
                onPress={handleClosePicker}
                disabled={savingPicker}
                accessibilityRole="button"
                accessibilityLabel="Annulla selezione"
                style={({ pressed }) => [
                  styles.pickerHeaderActionLeft,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.pickerCancelText,
                    { color: colors.mutedText },
                  ]}
                >
                  Annulla
                </Text>
              </Pressable>

              <View style={styles.pickerHeaderCenter}>
                <Text
                  style={[styles.pickerHeaderTitle, { color: colors.text }]}
                  numberOfLines={1}
                >
                  Seleziona tracciati
                </Text>
                <Text
                  style={[
                    styles.pickerHeaderSubtitle,
                    { color: colors.mutedText },
                  ]}
                >
                  {`${draftSelectedIds.length} ${draftSelectedIds.length === 1 ? 'selezionato' : 'selezionati'}`}
                </Text>
              </View>

              <Pressable
                onPress={() => {
                  void handleSavePicker();
                }}
                disabled={savingPicker}
                accessibilityRole="button"
                accessibilityLabel="Salva tracciati nella lista"
                style={({ pressed }) => [
                  styles.pickerHeaderActionRight,
                  pressed && styles.pressed,
                ]}
              >
                {savingPicker ? (
                  <ActivityIndicator size="small" color={colors.accentCta} />
                ) : (
                  <Text
                    style={[
                      styles.pickerSaveLinkText,
                      { color: colors.accentCta },
                    ]}
                  >
                    Salva
                  </Text>
                )}
              </Pressable>
            </View>
          </View>

          <View style={styles.pickerControls}>
            <View
              style={[
                styles.pickerSearchBox,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                },
              ]}
            >
              <SearchIcon size={18} color={colors.mutedText} />
              <TextInput
                value={pickerQuery}
                onChangeText={setPickerQuery}
                placeholder="Cerca boulder o giri..."
                placeholderTextColor={colors.mutedText}
                style={[styles.pickerSearchInput, { color: colors.text }]}
                returnKeyType="search"
                autoCorrect={false}
              />
              {pickerQuery.length > 0 ? (
                <Pressable
                  onPress={() => setPickerQuery('')}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Cancella ricerca"
                >
                  <CloseIcon size={18} color={colors.mutedText} />
                </Pressable>
              ) : null}
            </View>

            <View style={styles.pickerFilterTabs}>
              {(
                [
                  { key: 'all', label: 'Tutti' },
                  { key: 'boulder', label: 'Boulder' },
                  { key: 'giro', label: 'Giri' },
                ] as const
              ).map((tab) => {
                const active = pickerFilter === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setPickerFilter(tab.key);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.filterPill,
                      {
                        backgroundColor: active
                          ? colors.accentCta
                          : colors.card,
                        borderColor: active
                          ? colors.accentCta
                          : colors.border,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterPillText,
                        { color: active ? '#FFFFFF' : colors.text },
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <FlashList
            data={pickerRoutes}
            renderItem={renderPickerItem}
            keyExtractor={keyExtractor}
            extraData={draftSelectedIds}
            contentContainerStyle={styles.pickerListContent}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  Nessun tracciato trovato
                </Text>
                <Text
                  style={[styles.emptySubtitle, { color: colors.mutedText }]}
                >
                  Prova a cambiare ricerca o categoria.
                </Text>
              </View>
            }
          />

          <View
            style={[
              styles.pickerFooter,
              {
                backgroundColor: colors.card,
                borderTopColor: colors.border,
                paddingBottom: Math.max(16, insets.bottom + 8),
              },
            ]}
          >
            <Pressable
              onPress={() => {
                void handleSavePicker();
              }}
              disabled={savingPicker}
              accessibilityRole="button"
              accessibilityLabel="Salva selezione"
              style={({ pressed }) => [
                styles.pickerSaveButton,
                {
                  backgroundColor: colors.accentCta,
                  opacity: savingPicker ? 0.55 : pressed ? 0.88 : 1,
                },
              ]}
            >
              {savingPicker ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.pickerSaveButtonText}>
                  {`Salva (${draftSelectedIds.length})`}
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerInner: {
    height: 54,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerBackButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '800',
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 42,
    justifyContent: 'flex-end',
  },
  headerRightSpacer: {
    width: 42,
  },
  headerIconButton: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.72,
  },
  adminCtaContainer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 6,
  },
  addRoutesButton: {
    height: 46,
    borderRadius: 23,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  addRoutesButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
  },
  filterPill: {
    flex: 1,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  filterPillText: {
    fontSize: 13,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
  },
  cardWrapper: {
    marginBottom: 12,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  emptyState: {
    paddingHorizontal: 24,
    paddingTop: 52,
    alignItems: 'center',
    gap: 10,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  primaryPillButton: {
    marginTop: 8,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 23,
  },
  primaryPillText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryPillButton: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 22,
    borderWidth: 1,
  },
  secondaryPillText: {
    fontSize: 14,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(11, 15, 23, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 18,
    borderWidth: 1,
    padding: 20,
    gap: 12,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  modalInput: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  modalActions: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
  },
  modalSecondaryButton: {
    height: 42,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSecondaryText: {
    fontSize: 14,
    fontWeight: '700',
  },
  modalPrimaryButton: {
    height: 42,
    minWidth: 96,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalPrimaryText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  pickerContainer: {
    flex: 1,
  },
  pickerHeaderActionLeft: {
    minWidth: 68,
    height: 42,
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingHorizontal: 4,
  },
  pickerHeaderActionRight: {
    minWidth: 68,
    height: 42,
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingHorizontal: 4,
  },
  pickerHeaderCenter: {
    flex: 1,
    alignItems: 'center',
  },
  pickerHeaderTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  pickerHeaderSubtitle: {
    fontSize: 12,
    fontWeight: '600',
  },
  pickerCancelText: {
    fontSize: 15,
    fontWeight: '600',
  },
  pickerSaveLinkText: {
    fontSize: 15,
    fontWeight: '800',
  },
  pickerControls: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    gap: 10,
  },
  pickerSearchBox: {
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 8,
  },
  pickerSearchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 6,
  },
  pickerFilterTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pickerListContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 20,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 8,
    gap: 12,
  },
  pickerGradeBadge: {
    minWidth: 46,
    height: 36,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  pickerGradeText: {
    fontSize: 14,
    fontWeight: '900',
    fontStyle: 'italic',
  },
  pickerRowContent: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  pickerRowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pickerRowTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
  },
  pickerRowSubtitle: {
    fontSize: 12,
    fontWeight: '500',
  },
  pickerCheckbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerFooter: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  pickerSaveButton: {
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerSaveButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
});
