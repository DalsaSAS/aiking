import React, { useCallback, useEffect, useState } from 'react';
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
import { GradeFilterBar } from '@/components/grade-filter-bar';
import { RouteCard } from '@/components/route-card';
import { SetterFilterBar } from '@/components/setter-filter-bar';
import { getDatabase } from '@/db/database';
import {
  deleteRoute,
  exportSingleRouteJson,
  getWall,
  listRoutes,
  listSetters,
} from '@/db/repository';
import { CloseIcon, PlusIcon, SearchIcon } from '@/screens/shared/icons';
import { shareJsonFile } from '@/screens/shared/file-share';
import { useThemeColors } from '@/theme';
import type { FontGrade, Route, RouteType, Wall } from '@/types/climbing';

export interface RouteListScreenProps {
  type: RouteType;
}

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
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      }
      try {
        const [currentWall, filteredRoutes, counts, availableSetters] =
          await Promise.all([
            getWall(),
            listRoutes(type, selectedGrade, searchQuery, selectedSetter),
            fetchStepCountsByRoute(),
            listSetters(type),
          ]);
        setWall(currentWall);
        setRoutes(filteredRoutes);
        setStepCounts(counts);
        setSetters(availableSetters);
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
    router.push({ pathname: '/route-editor', params: { type } });
  }, [router, type, wall]);

  const handleEditRoute = useCallback(
    (id: string) => {
      router.push({ pathname: '/route-editor', params: { id } });
    },
    [router]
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
    [loadData, routes]
  );

  const handleResetFilters = useCallback(() => {
    setSelectedGrade(null);
    setSelectedSetter(null);
    setSearchQuery('');
  }, []);

  const handleGoToWall = useCallback(() => {
    router.navigate('/(tabs)/wall');
  }, [router]);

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
        />
      </View>
    ),
    [
      handleDeleteRoute,
      handleEditRoute,
      handleShareJson,
      searchQuery,
      selectedGrade,
      selectedSetter,
      stepCounts,
    ]
  );

  const hasWallPhoto = Boolean(wall?.imageUri);
  const hasActiveFilters =
    selectedGrade !== null ||
    selectedSetter !== null ||
    searchQuery.trim().length > 0;
  const createLabel = type === 'boulder' ? 'Nuovo Boulder' : 'Nuovo Giro';
  const emptyTitle =
    type === 'boulder' ? 'Nessun boulder salvato' : 'Nessun giro salvato';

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
                backgroundColor: colors.primary,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={styles.wallBannerButtonText}>Vai a Muro</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.searchContainer}>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <SearchIcon size={18} color={colors.mutedText} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Cerca per nome, tracciatore o note..."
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
              accessibilityLabel="Cancella ricerca"
            >
              <CloseIcon size={18} color={colors.mutedText} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <GradeFilterBar
        selectedGrade={selectedGrade}
        onSelectGrade={setSelectedGrade}
      />

      <SetterFilterBar
        setters={setters}
        selectedSetter={selectedSetter}
        onSelectSetter={setSelectedSetter}
      />

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlashList
          data={routes}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          extraData={stepCounts}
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
                  ? 'Prova a modificare grado, tracciatore o testo di ricerca.'
                  : hasWallPhoto
                    ? `Tocca "+ ${createLabel}" per segnare le prese e salvare il primo tracciato.`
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
                      backgroundColor: colors.primary,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text style={styles.primaryButtonText}>
                    {hasWallPhoto ? `+ ${createLabel}` : 'Apri Muro & Backup'}
                  </Text>
                </Pressable>
              )}
            </View>
          }
        />
      )}

      <Pressable
        onPress={handleCreateNew}
        style={({ pressed }) => [
          styles.fab,
          {
            backgroundColor: colors.primary,
            transform: [{ scale: pressed ? 0.97 : 1 }],
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel={createLabel}
      >
        <PlusIcon size={18} color="#FFFFFF" />
        <Text style={styles.fabText}>{createLabel}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  wallBanner: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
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
    borderRadius: 8,
  },
  wallBannerButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  searchContainer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 6,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 44,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 8,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 96,
  },
  cardWrapper: {
    marginBottom: 10,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyState: {
    paddingHorizontal: 24,
    paddingTop: 56,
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
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 12,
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
    borderRadius: 12,
    borderWidth: 1,
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    minHeight: 48,
    borderRadius: 24,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.24,
    shadowRadius: 8,
    elevation: 6,
  },
  fabText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
