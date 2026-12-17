import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import { isCloudConfigured } from '@/cloud/config';
import { canCreateRoute, canModifyRoute } from '@/cloud/permissions';
import { queueAndPushRouteDelete, syncWithCloud } from '@/cloud/sync-service';
import { GradeFilterBar } from '@/components/grade-filter-bar';
import { RouteCard } from '@/components/route-card';
import { SetterFilterBar } from '@/components/setter-filter-bar';
import { getDatabase } from '@/db/database';
import {
  deleteRoute,
  exportSingleRouteJson,
  getCloudSettings,
  getWall,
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
  FontGrade,
  Route,
  RouteType,
  Wall,
} from '@/types/climbing';

export interface RouteListScreenProps {
  type: RouteType;
}

type StatusFilter = 'all' | 'favorites' | 'todo' | 'completed';

const STATUS_FILTER_OPTIONS: readonly { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'Tutti' },
  { key: 'favorites', label: 'Preferiti' },
  { key: 'todo', label: 'Da chiudere' },
  { key: 'completed', label: 'Chiusi' },
] as const;

const STATUS_FILTER_LABELS: Record<Exclude<StatusFilter, 'all'>, string> = {
  favorites: 'Preferiti',
  todo: 'Da chiudere',
  completed: 'Chiusi',
};

async function fetchStepCountsByRoute(): Promise<Record<string, number>> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ route_id: string; step_count: number }>(
    'SELECT route_id, COUNT(*) AS step_count FROM route_steps GROUP BY route_id'
  );
  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.route_id] = row.step_count;
  }
  return counts;
}

export function RouteListScreen({ type }: RouteListScreenProps) {
  const colors = useThemeColors();
  const router = useRouter();

  const [wall, setWall] = useState<Wall | null>(null);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [setters, setSetters] = useState<string[]>([]);
  const [stepCounts, setStepCounts] = useState<Record<string, number>>({});
  const [selectedGrade, setSelectedGrade] = useState<FontGrade | null>(null);
  const [selectedSetter, setSelectedSetter] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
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
          currentWall,
          filteredRoutes,
          counts,
          availableSetters,
          settings,
        ] = await Promise.all([
          getWall(),
          listRoutes(type, selectedGrade, searchQuery, selectedSetter),
          fetchStepCountsByRoute(),
          listSetters(type),
          getCloudSettings(),
        ]);
        setWall(currentWall);
        setRoutes(filteredRoutes);
        setStepCounts(counts);
        setSetters(availableSetters);
        setCloudSettings(settings);
        if (
          selectedSetter &&
          !availableSetters.some(
            (s) => s.toLowerCase() === selectedSetter.toLowerCase()
          )
        ) {
          setSelectedSetter(null);
        }
      } catch (error) {
        console.error('Errore caricamento tracciati:', error);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [type, selectedGrade, selectedSetter, searchQuery]
  );

  useFocusEffect(
    useCallback(() => {
      void loadData(false);
    }, [loadData])
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const handleToggleFilters = useCallback(() => {
    void Haptics.selectionAsync();
    setFiltersOpen((prev) => !prev);
  }, []);

  const handleSelectStatus = useCallback(
    (nextStatus: StatusFilter) => {
      if (nextStatus === statusFilter) {
        return;
      }
      void Haptics.selectionAsync();
      setStatusFilter(nextStatus);
    },
    [statusFilter]
  );

  const promptNeedPin = useCallback(
    (message: string) => {
      Alert.alert('PIN richiesto', message, [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Vai a Muro',
          onPress: () => router.navigate('/(tabs)/wall'),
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
      promptNeedPin(
        'Inserisci il PIN del gruppo nella scheda Muro & Backup per creare nuovi tracciati condivisi.'
      );
      return;
    }
    router.push({ pathname: '/route-editor', params: { type } });
  }, [cloudSettings, promptNeedPin, router, type, wall]);

  const handleEditRoute = useCallback(
    (id: string) => {
      const target = routes.find((r) => r.id === id);
      const settings = cloudSettings ?? { role: 'viewer' as const, deviceId: '' };
      if (target && !canModifyRoute(target, settings, isCloudConfigured())) {
        promptNeedPin(
          settings.role === 'viewer'
            ? 'Inserisci il PIN del gruppo in Muro & Backup per modificare i tuoi tracciati.'
            : 'Puoi modificare solo i tracciati creati da questo telefono (o con PIN Admin).'
        );
        return;
      }
      router.push({ pathname: '/route-editor', params: { id } });
    },
    [cloudSettings, promptNeedPin, router, routes]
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
      const settings = cloudSettings ?? { role: 'viewer' as const, deviceId: '' };
      if (target && !canModifyRoute(target, settings, isCloudConfigured())) {
        promptNeedPin(
          settings.role === 'viewer'
            ? 'Inserisci il PIN del gruppo in Muro & Backup per eliminare i tuoi tracciati.'
            : 'Puoi eliminare solo i tracciati creati da questo telefono (o con PIN Admin).'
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
    [cloudSettings, loadData, promptNeedPin, routes]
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
    setSelectedGrade(null);
    setSelectedSetter(null);
    setStatusFilter('all');
  }, []);

  const handleResetFilters = useCallback(() => {
    void Haptics.selectionAsync();
    setSelectedGrade(null);
    setSelectedSetter(null);
    setStatusFilter('all');
    setSearchQuery('');
  }, []);

  const handleGoToWall = useCallback(() => {
    router.navigate('/(tabs)/wall');
  }, [router]);

  const visibleRoutes = useMemo(() => {
    if (statusFilter === 'all') {
      return routes;
    }
    return routes.filter((route) => {
      if (statusFilter === 'favorites') {
        return Boolean(route.isFavorite);
      }
      if (statusFilter === 'completed') {
        return Boolean(route.isCompleted);
      }
      return !route.isCompleted;
    });
  }, [routes, statusFilter]);

  const listExtraData = useMemo(
    () => ({ stepCounts, visibleRoutes }),
    [stepCounts, visibleRoutes]
  );

  const keyExtractor = useCallback((item: Route) => item.id, []);

  const renderItem = useCallback<ListRenderItem<Route>>(
    ({ item }) => (
      <View style={styles.cardWrapper}>
        <RouteCard
          route={item}
          stepCount={stepCounts[item.id] ?? 0}
          filterGrade={selectedGrade}
          filterSetter={selectedSetter}
          filterQuery={searchQuery}
          onEdit={handleEditRoute}
          onShareJson={handleShareJson}
          onDelete={handleDeleteRoute}
          onToggleCompleted={handleToggleCompleted}
          onToggleFavorite={handleToggleFavorite}
        />
      </View>
    ),
    [
      handleDeleteRoute,
      handleEditRoute,
      handleShareJson,
      handleToggleCompleted,
      handleToggleFavorite,
      searchQuery,
      selectedGrade,
      selectedSetter,
      stepCounts,
    ]
  );

  const hasWallPhoto = Boolean(wall?.imageUri);
  const activeFilterCount =
    (selectedGrade !== null ? 1 : 0) +
    (selectedSetter !== null ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0);
  const hasActiveFilters =
    activeFilterCount > 0 || searchQuery.trim().length > 0;

  const activeFilterSummary = useMemo(() => {
    const parts: string[] = [];
    if (statusFilter !== 'all') {
      parts.push(STATUS_FILTER_LABELS[statusFilter]);
    }
    if (selectedGrade !== null) {
      parts.push(selectedGrade);
    }
    if (selectedSetter !== null) {
      parts.push(selectedSetter);
    }
    return parts.join(' · ');
  }, [selectedGrade, selectedSetter, statusFilter]);

  const createLabel = type === 'boulder' ? 'Nuovo Boulder' : 'Nuovo Giro';
  const emptyTitle =
    type === 'boulder' ? 'Nessun boulder salvato' : 'Nessun giro salvato';
  const isFilterHighlighted = filtersOpen || activeFilterCount > 0;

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
          onPress={handleToggleFilters}
          accessibilityRole="button"
          accessibilityLabel={
            activeFilterCount > 0
              ? `Filtri, ${activeFilterCount} attivi`
              : 'Filtri'
          }
          accessibilityState={{ expanded: filtersOpen }}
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

      {filtersOpen ? (
        <View
          style={[
            styles.filterPanel,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.filterSection}>
            <Text style={[styles.filterSectionLabel, { color: colors.mutedText }]}>
              Stato
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.statusScrollContent}
              style={styles.statusScrollView}
            >
              {STATUS_FILTER_OPTIONS.map((option) => {
                const isSelected = statusFilter === option.key;
                return (
                  <Pressable
                    key={option.key}
                    onPress={() => handleSelectStatus(option.key)}
                    hitSlop={{ top: 6, bottom: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel={`Filtra stato ${option.label}`}
                    accessibilityState={{ selected: isSelected }}
                    style={({ pressed }) => [
                      styles.statusChip,
                      {
                        backgroundColor: isSelected
                          ? colors.accentCta
                          : colors.surface,
                        borderColor: isSelected
                          ? colors.accentCta
                          : colors.border,
                      },
                      pressed && styles.statusChipPressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusChipText,
                        { color: isSelected ? '#FFFFFF' : colors.text },
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.filterSection}>
            <Text style={[styles.filterSectionLabel, { color: colors.mutedText }]}>
              Grado
            </Text>
            <GradeFilterBar
              selectedGrade={selectedGrade}
              onSelectGrade={setSelectedGrade}
            />
          </View>

          {setters.length > 0 ? (
            <View style={styles.filterSection}>
              <Text
                style={[styles.filterSectionLabel, { color: colors.mutedText }]}
              >
                Tracciatore
              </Text>
              <SetterFilterBar
                setters={setters}
                selectedSetter={selectedSetter}
                onSelectSetter={setSelectedSetter}
              />
            </View>
          ) : null}

          {activeFilterCount > 0 ? (
            <View
              style={[
                styles.filterPanelFooter,
                { borderTopColor: colors.divider },
              ]}
            >
              <Pressable
                onPress={handleResetPanelFilters}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Reimposta filtri"
                style={({ pressed }) => [
                  styles.resetLinkButton,
                  { opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Text
                  style={[styles.resetLinkText, { color: colors.accentCta }]}
                >
                  Reimposta filtri
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : activeFilterCount > 0 ? (
        <View
          style={[
            styles.activeFiltersBar,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text
            style={[styles.activeFiltersText, { color: colors.mutedText }]}
            numberOfLines={1}
          >
            Filtri: {activeFilterSummary}
          </Text>
          <Pressable
            onPress={handleResetPanelFilters}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Reimposta filtri attivi"
            style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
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
  filterPanel: {
    marginHorizontal: 16,
    marginBottom: 10,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 10,
    gap: 8,
  },
  filterSection: {
    gap: 4,
  },
  filterSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingHorizontal: 12,
  },
  statusScrollView: {
    flexGrow: 0,
  },
  statusScrollContent: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    gap: 8,
    alignItems: 'center',
  },
  statusChip: {
    minHeight: 34,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusChipPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.97 }],
  },
  statusChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  filterPanelFooter: {
    borderTopWidth: 1,
    marginTop: 2,
    paddingTop: 8,
    paddingHorizontal: 12,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  resetLinkButton: {
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  resetLinkText: {
    fontSize: 13,
    fontWeight: '700',
  },
  activeFiltersBar: {
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  activeFiltersText: {
    flex: 1,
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
