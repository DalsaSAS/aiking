import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import { isCloudConfigured } from '@/cloud/config';
import {
  canCreateRoute,
  canManageLists,
  canModifyRoute,
} from '@/cloud/permissions';
import {
  queueAndPushRouteDelete,
  queueAndPushRouteState,
  syncWithCloud,
} from '@/cloud/sync-service';
import { AddToListModal } from '@/components/add-to-list-modal';
import { RouteCard } from '@/components/route-card';
import { RouteFiltersModal } from '@/components/route-filters-modal';
import {
  deleteRoute,
  exportSingleRouteJson,
  getCloudSettings,
  getRouteStepIndex,
  getWalls,
  listHolds,
  listRoutes,
  listSetters,
  toggleRouteCompleted,
  toggleRouteFavorite,
} from '@/db/repository';
import { CloseIcon, FilterIcon, SearchIcon } from '@/screens/shared/icons';
import { shareJsonFile } from '@/screens/shared/file-share';
import { useThemeColors } from '@/theme';
import type {
  CloudSettings,
  Hold,
  Route,
  RouteType,
  Wall,
} from '@/types/climbing';
import { PROJECT_GRADE } from '@/utils/font-grades';
import {
  applyRouteFilters,
  countActiveRouteFilters,
  DEFAULT_ROUTE_FILTERS,
  type RouteFiltersState,
} from '@/utils/route-filters';

export interface RouteListScreenProps {
  type: RouteType;
}

export function RouteListScreen({ type }: RouteListScreenProps) {
  const colors = useThemeColors();
  const router = useRouter();

  const [wall, setWall] = useState<Wall | null>(null);
  const [leftWall, setLeftWall] = useState<Wall | null>(null);
  const [secondaryWall, setSecondaryWall] = useState<Wall | null>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [setters, setSetters] = useState<string[]>([]);
  const [stepCounts, setStepCounts] = useState<Record<string, number>>({});
  const [routeHoldIds, setRouteHoldIds] = useState<Record<string, string[]>>(
    {}
  );
  const [filters, setFilters] = useState<RouteFiltersState>(
    DEFAULT_ROUTE_FILTERS
  );
  const [filtersModalVisible, setFiltersModalVisible] = useState(false);
  const [addToListRouteId, setAddToListRouteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [cloudSettings, setCloudSettings] = useState<CloudSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      }
      try {
        if (isRefresh && isCloudConfigured()) {
          await syncWithCloud(false);
        }
        const [
          walls,
          allRoutes,
          allHolds,
          stepIndex,
          availableSetters,
          settings,
        ] = await Promise.all([
          getWalls(),
          listRoutes(type),
          listHolds(),
          getRouteStepIndex(),
          listSetters(type),
          getCloudSettings(),
        ]);
        setWall(walls.primary);
        setLeftWall(walls.left);
        setSecondaryWall(walls.secondary);
        setRoutes(allRoutes);
        setHolds(allHolds);
        setStepCounts(stepIndex.stepCounts);
        setRouteHoldIds(stepIndex.routeHoldIds);
        setSetters(availableSetters);
        setCloudSettings(settings);
        setFilters((prev) => {
          if (prev.setters.length === 0 && prev.holdIds.length === 0) {
            return prev;
          }
          const availableSetterSet = new Set(
            availableSetters.map((s) => s.trim().toLowerCase())
          );
          const validHoldSet = new Set(allHolds.map((h) => h.id));
          const nextSetters = prev.setters.filter((s) =>
            availableSetterSet.has(s.trim().toLowerCase())
          );
          const nextHoldIds = prev.holdIds.filter((id) =>
            validHoldSet.has(id)
          );
          if (
            nextSetters.length === prev.setters.length &&
            nextHoldIds.length === prev.holdIds.length
          ) {
            return prev;
          }
          return {
            ...prev,
            setters: nextSetters,
            holdIds: nextHoldIds,
          };
        });
      } catch (error) {
        console.error('Errore caricamento tracciati:', error);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [type]
  );

  useFocusEffect(
    useCallback(() => {
      void loadData(false);
    }, [loadData])
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const handleOpenFilters = useCallback(() => {
    void Haptics.selectionAsync();
    setFiltersModalVisible(true);
  }, []);

  const handleCloseFilters = useCallback(() => {
    setFiltersModalVisible(false);
  }, []);

  const handleApplyFilters = useCallback((nextFilters: RouteFiltersState) => {
    setFilters(nextFilters);
    setFiltersModalVisible(false);
  }, []);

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

  const handleCreateNew = useCallback(() => {
    if (!wall || !wall.imageUri) {
      Alert.alert(
        'Foto muro mancante',
        'Carica prima una foto del muro nella scheda Muro & Backup per creare un tracciato.',
        [
          { text: 'Annulla', style: 'cancel' },
          {
            text: 'Vai a Muro & Backup',
            onPress: () => router.navigate('/(tabs)/wall'),
          },
        ]
      );
      return;
    }
    if (
      !canCreateRoute(cloudSettings ?? { role: 'viewer' }, isCloudConfigured())
    ) {
      promptNeedAuth(
        'Accedi o registrati nella tab Home per creare nuovi tracciati condivisi.'
      );
      return;
    }
    router.push({ pathname: '/route-editor', params: { type } });
  }, [cloudSettings, promptNeedAuth, router, type, wall]);

  const handleEditRoute = useCallback(
    (id: string) => {
      const target = routes.find((r) => r.id === id);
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
    [cloudSettings, promptNeedAuth, router, routes]
  );

  const handleShareJson = useCallback(
    async (id: string) => {
      try {
        const route = routes.find((r) => r.id === id);
        const json = await exportSingleRouteJson(id);
        await shareJsonFile(
          route?.name ?? `tracciato-${id}`,
          json,
          'Condividi tracciato JSON'
        );
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Impossibile condividere il file.';
        Alert.alert('Errore condivisione', message);
      }
    },
    [routes]
  );

  const handleDeleteRoute = useCallback(
    (id: string) => {
      const target = routes.find((r) => r.id === id);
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
                  await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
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
    [cloudSettings, loadData, promptNeedAuth, routes]
  );

  const handleToggleCompleted = useCallback(
    (id: string) => {
      void Haptics.selectionAsync();
      setRoutes((prev) =>
        prev.map((route) =>
          route.id === id
            ? { ...route, isCompleted: !route.isCompleted }
            : route
        )
      );
      void (async () => {
        try {
          const persisted = await toggleRouteCompleted(id);
          setRoutes((prev) =>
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
      setRoutes((prev) =>
        prev.map((route) =>
          route.id === id ? { ...route, isFavorite: !route.isFavorite } : route
        )
      );
      void (async () => {
        try {
          const persisted = await toggleRouteFavorite(id);
          setRoutes((prev) =>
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

  const handleResetPanelFilters = useCallback(() => {
    void Haptics.selectionAsync();
    setFilters(DEFAULT_ROUTE_FILTERS);
  }, []);

  const handleResetFilters = useCallback(() => {
    void Haptics.selectionAsync();
    setFilters(DEFAULT_ROUTE_FILTERS);
    setSearchQuery('');
  }, []);

  const handleGoToWall = useCallback(() => {
    router.navigate('/(tabs)/wall');
  }, [router]);

  const visibleRoutes = useMemo(
    () =>
      applyRouteFilters(routes, filters, {
        searchQuery,
        routeHoldIds,
        myDeviceId: cloudSettings?.deviceId,
        myDefaultSetterName: cloudSettings?.defaultSetterName,
      }),
    [
      cloudSettings?.defaultSetterName,
      cloudSettings?.deviceId,
      filters,
      routeHoldIds,
      routes,
      searchQuery,
    ]
  );

  const cardFilterGrade = filters.onlyProjects
    ? PROJECT_GRADE
    : filters.minGrade === filters.maxGrade
      ? filters.minGrade
      : null;
  const cardFilterSetter =
    filters.setters.length === 1 ? filters.setters[0] : null;

  const isAdmin = canManageLists(
    cloudSettings ?? { role: 'viewer' },
    isCloudConfigured()
  );

  const handleAddToList = useCallback((id: string) => {
    void Haptics.selectionAsync();
    setAddToListRouteId(id);
  }, []);

  const addToListRouteName = useMemo(
    () => routes.find((r) => r.id === addToListRouteId)?.name,
    [addToListRouteId, routes]
  );

  const listExtraData = useMemo(
    () => ({
      stepCounts,
      visibleRoutes,
      cardFilterGrade,
      cardFilterSetter,
      searchQuery,
      isAdmin,
    }),
    [
      cardFilterGrade,
      cardFilterSetter,
      isAdmin,
      searchQuery,
      stepCounts,
      visibleRoutes,
    ]
  );

  const keyExtractor = useCallback((item: Route) => item.id, []);

  const renderItem = useCallback<ListRenderItem<Route>>(
    ({ item }) => (
      <View style={styles.cardWrapper}>
        <RouteCard
          route={item}
          stepCount={stepCounts[item.id] ?? 0}
          filterGrade={cardFilterGrade}
          filterSetter={cardFilterSetter}
          filterQuery={searchQuery}
          onEdit={handleEditRoute}
          onShareJson={handleShareJson}
          onDelete={handleDeleteRoute}
          onToggleCompleted={handleToggleCompleted}
          onToggleFavorite={handleToggleFavorite}
          onAddToList={isAdmin ? handleAddToList : undefined}
        />
      </View>
    ),
    [
      cardFilterGrade,
      cardFilterSetter,
      handleAddToList,
      handleDeleteRoute,
      handleEditRoute,
      handleShareJson,
      handleToggleCompleted,
      handleToggleFavorite,
      isAdmin,
      searchQuery,
      stepCounts,
    ]
  );

  const hasWallPhoto = Boolean(wall?.imageUri);
  const activeFilterCount = useMemo(
    () => countActiveRouteFilters(filters),
    [filters]
  );
  const hasActiveFilters =
    activeFilterCount > 0 || searchQuery.trim().length > 0;

  const activeFilterSummary = useMemo(() => {
    const parts: string[] = [];
    if (filters.onlyProjects) {
      parts.push('Solo progetti (?)');
    } else if (
      filters.minGrade !== DEFAULT_ROUTE_FILTERS.minGrade ||
      filters.maxGrade !== DEFAULT_ROUTE_FILTERS.maxGrade
    ) {
      parts.push(
        filters.minGrade === filters.maxGrade
          ? filters.minGrade
          : `${filters.minGrade}–${filters.maxGrade}`
      );
    }
    if (filters.sortBy === 'easiest') {
      parts.push('Dal più facile');
    } else if (filters.sortBy === 'hardest') {
      parts.push('Dal più difficile');
    }
    if (filters.setters.length === 1) {
      parts.push(filters.setters[0]);
    } else if (filters.setters.length > 1) {
      parts.push(`${filters.setters.length} tracciatori`);
    }
    if (filters.holdIds.length > 0) {
      parts.push(
        `${filters.holdIds.length} ${filters.holdIds.length === 1 ? 'presa' : 'prese'}`
      );
    }
    if (filters.onlyNotCompleted) {
      parts.push('Non chiusi');
    }
    if (filters.onlyFavorites) {
      parts.push('Preferiti');
    }
    if (filters.onlyCompleted) {
      parts.push('Chiusi');
    }
    if (filters.onlyCreatedByMe) {
      parts.push('Creati da me');
    }
    return parts.join(' · ');
  }, [filters]);

  const createLabel = type === 'boulder' ? 'Nuovo Boulder' : 'Nuovo Giro';
  const emptyTitle =
    type === 'boulder' ? 'Nessun boulder salvato' : 'Nessun giro salvato';
  const isFilterHighlighted = filtersModalVisible || activeFilterCount > 0;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {!hasWallPhoto && !loading ? (
        <View
          style={[
            styles.wallBanner,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.wallBannerText}>
            <Text style={[styles.wallBannerTitle, { color: colors.text }]}>
              Muro non configurato
            </Text>
            <Text style={[styles.wallBannerSubtitle, { color: colors.mutedText }]}>
              Carica la foto del tuo muro in Muro & Backup per iniziare a tracciare.
            </Text>
          </View>
          <Pressable
            onPress={handleGoToWall}
            style={({ pressed }) => [
              styles.wallBannerButton,
              {
                backgroundColor: colors.accentCta,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={styles.wallBannerButtonText}>Vai a Muro</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.topRow}>
        <Pressable
          onPress={handleOpenFilters}
          accessibilityRole="button"
          accessibilityLabel={
            activeFilterCount > 0
              ? `Filtri, ${activeFilterCount} attivi`
              : 'Filtri'
          }
          style={({ pressed }) => [
            styles.filterPillButton,
            {
              backgroundColor: colors.card,
              borderColor: isFilterHighlighted
                ? colors.accentCta
                : colors.border,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <FilterIcon
            size={19}
            color={isFilterHighlighted ? colors.accentCta : colors.text}
          />
          {activeFilterCount > 0 ? (
            <View
              style={[
                styles.filterBadge,
                {
                  backgroundColor: colors.accentCta,
                  borderColor: colors.background,
                },
              ]}
            >
              <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
            </View>
          ) : null}
        </Pressable>

        <View
          style={[
            styles.searchPill,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <SearchIcon size={18} color={colors.mutedText} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Cerca..."
            placeholderTextColor={colors.mutedText}
            style={[styles.searchInput, { color: colors.text }]}
            returnKeyType="search"
            autoCorrect={false}
            clearButtonMode="never"
          />
          {searchQuery.length > 0 ? (
            <Pressable
              onPress={() => setSearchQuery('')}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Cancella ricerca"
            >
              <CloseIcon size={18} color={colors.mutedText} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <View style={styles.ctaContainer}>
        <Pressable
          onPress={handleCreateNew}
          accessibilityRole="button"
          accessibilityLabel={createLabel}
          style={({ pressed }) => [
            styles.ctaButton,
            {
              backgroundColor: colors.accentCta,
              opacity: pressed ? 0.9 : 1,
              transform: [{ scale: pressed ? 0.985 : 1 }],
            },
          ]}
        >
          <Text style={styles.ctaButtonText}>{createLabel}</Text>
        </Pressable>
      </View>

      {activeFilterCount > 0 ? (
        <View
          style={[
            styles.activeFiltersBar,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Pressable
            onPress={handleOpenFilters}
            accessibilityRole="button"
            accessibilityLabel={`Modifica filtri attivi: ${activeFilterSummary}`}
            style={({ pressed }) => [
              styles.activeFiltersSummaryButton,
              { opacity: pressed ? 0.75 : 1 },
            ]}
          >
            <Text
              style={[styles.activeFiltersText, { color: colors.mutedText }]}
              numberOfLines={1}
            >
              {activeFilterSummary}
            </Text>
          </Pressable>
          <Pressable
            onPress={handleResetPanelFilters}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Reimposta filtri attivi"
            style={({ pressed }) => [
              styles.resetStripButton,
              { opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={[styles.resetLinkText, { color: colors.accentCta }]}>
              Reimposta
            </Text>
          </Pressable>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.accentCta} />
        </View>
      ) : (
        <FlashList
          data={visibleRoutes}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          extraData={listExtraData}
          refreshing={refreshing}
          onRefresh={() => {
            void loadData(true);
          }}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                {hasActiveFilters
                  ? 'Nessun tracciato trovato'
                  : hasWallPhoto
                    ? emptyTitle
                    : 'Carica prima la foto del muro'}
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.mutedText }]}>
                {hasActiveFilters
                  ? 'Prova a modificare filtri, grado, tracciatore o testo di ricerca.'
                  : hasWallPhoto
                    ? `Tocca "${createLabel}" per segnare le prese e salvare il primo tracciato.`
                    : 'Apri la scheda Muro & Backup per scattare o scegliere la foto del tuo muro.'}
              </Text>
              {hasActiveFilters ? (
                <Pressable
                  onPress={handleResetFilters}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    {
                      borderColor: colors.border,
                      backgroundColor: colors.card,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.secondaryButtonText, { color: colors.text }]}>
                    Reimposta filtri
                  </Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={hasWallPhoto ? handleCreateNew : handleGoToWall}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    {
                      backgroundColor: colors.accentCta,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text style={styles.primaryButtonText}>
                    {hasWallPhoto ? createLabel : 'Apri Muro & Backup'}
                  </Text>
                </Pressable>
              )}
            </View>
          }
        />
      )}

      <RouteFiltersModal
        visible={filtersModalVisible}
        type={type}
        allRoutes={routes}
        availableSetters={setters}
        wall={wall}
        leftWall={leftWall}
        secondaryWall={secondaryWall}
        holds={holds}
        routeHoldIds={routeHoldIds}
        searchQuery={searchQuery}
        myDeviceId={cloudSettings?.deviceId}
        myDefaultSetterName={cloudSettings?.defaultSetterName}
        initialFilters={filters}
        onApply={handleApplyFilters}
        onClose={handleCloseFilters}
      />

      <AddToListModal
        visible={isAdmin && addToListRouteId !== null}
        routeId={addToListRouteId}
        routeName={addToListRouteName}
        onClose={() => setAddToListRouteId(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  wallBanner: {
    marginHorizontal: 16,
    marginTop: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  wallBannerText: {
    flex: 1,
    gap: 2,
  },
  wallBannerTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  wallBannerSubtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  wallBannerButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  wallBannerButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  filterPillButton: {
    minWidth: 50,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    position: 'relative',
  },
  filterBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  filterBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    lineHeight: 12,
  },
  searchPill: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 6,
  },
  ctaContainer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
  },
  ctaButton: {
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  resetLinkText: {
    fontSize: 13,
    fontWeight: '700',
  },
  activeFiltersBar: {
    marginHorizontal: 16,
    marginBottom: 8,
    paddingLeft: 14,
    paddingRight: 10,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  activeFiltersSummaryButton: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
  },
  resetStripButton: {
    minHeight: 44,
    paddingHorizontal: 6,
    justifyContent: 'center',
  },
  activeFiltersText: {
    fontSize: 13,
    fontWeight: '600',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 24,
  },
  cardWrapper: {
    marginBottom: 12,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyState: {
    paddingHorizontal: 24,
    paddingTop: 48,
    alignItems: 'center',
    gap: 10,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  primaryButton: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 23,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryButton: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 22,
    borderWidth: 1,
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
