import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { isCloudConfigured } from '@/cloud/config';
import { canModifyRoute } from '@/cloud/permissions';
import {
  queueAndPushRouteDelete,
  queueAndPushRouteState,
  syncWithCloud,
} from '@/cloud/sync-service';
import { RouteCard } from '@/components/route-card';
import {
  deleteRoute,
  exportSingleRouteJson,
  getCloudSettings,
  getRouteStepIndex,
  listAllRoutes,
  toggleRouteCompleted,
  toggleRouteFavorite,
} from '@/db/repository';
import { shareJsonFile } from '@/screens/shared/file-share';
import { ChevronLeftIcon } from '@/screens/shared/icons';
import { useThemeColors } from '@/theme';
import type { CloudSettings, Route } from '@/types/climbing';
import { isRouteCreatedBySetter } from '@/utils/route-filters';

export type CollectionMode = 'favorites' | 'completed' | 'mine';
type TypeFilter = 'all' | 'boulder' | 'giro';

const COLLECTION_META: Record<
  CollectionMode,
  { title: string; emptyTitle: string; emptySubtitle: string }
> = {
  favorites: {
    title: 'Preferiti',
    emptyTitle: 'Nessun tracciato preferito',
    emptySubtitle:
      'Tocca il cuore su un boulder o un giro per aggiungerlo ai tuoi preferiti.',
  },
  completed: {
    title: 'Chiusi',
    emptyTitle: 'Nessun tracciato chiuso',
    emptySubtitle:
      'Segna come chiusi i boulder e i giri che hai completato per ritrovarli qui.',
  },
  mine: {
    title: 'Creati da me',
    emptyTitle: 'Nessun tracciato trovato',
    emptySubtitle:
      'I boulder e i giri con il tuo nome tracciatore appariranno qui.',
  },
};

function parseCollectionMode(raw: string | string[] | undefined): CollectionMode {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === 'completed' || value === 'mine' || value === 'favorites') {
    return value;
  }
  return 'favorites';
}

export function HomeCollectionScreen() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string | string[] }>();

  const mode = parseCollectionMode(params.mode);
  const meta = COLLECTION_META[mode];

  const [allRoutes, setAllRoutes] = useState<Route[]>([]);
  const [stepCounts, setStepCounts] = useState<Record<string, number>>({});
  const [cloudSettings, setCloudSettings] = useState<CloudSettings | null>(
    null
  );
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    }
    try {
      if (isRefresh && isCloudConfigured()) {
        await syncWithCloud(false);
      }
      const [routes, stepIndex, settings] = await Promise.all([
        listAllRoutes(),
        getRouteStepIndex(),
        getCloudSettings(),
      ]);
      setAllRoutes(routes);
      setStepCounts(stepIndex.stepCounts);
      setCloudSettings(settings);
    } catch (error) {
      console.error('Errore caricamento raccolta:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadData(false);
    }, [loadData])
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const modeRoutes = useMemo(() => {
    const filtered = allRoutes.filter((route) => {
      if (mode === 'favorites') {
        return Boolean(route.isFavorite);
      }
      if (mode === 'completed') {
        return Boolean(route.isCompleted);
      }
      return isRouteCreatedBySetter(route, cloudSettings?.defaultSetterName);
    });
    return filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [allRoutes, cloudSettings, mode]);

  const segmentCounts = useMemo(() => {
    let boulder = 0;
    let giro = 0;
    for (const route of modeRoutes) {
      if (route.type === 'boulder') {
        boulder += 1;
      } else {
        giro += 1;
      }
    }
    return {
      all: modeRoutes.length,
      boulder,
      giro,
    };
  }, [modeRoutes]);

  const visibleRoutes = useMemo(() => {
    if (typeFilter === 'all') {
      return modeRoutes;
    }
    return modeRoutes.filter((route) => route.type === typeFilter);
  }, [modeRoutes, typeFilter]);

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

  const handleBack = useCallback(() => {
    void Haptics.selectionAsync();
    router.back();
  }, [router]);

  const handleSelectTypeFilter = useCallback((next: TypeFilter) => {
    void Haptics.selectionAsync();
    setTypeFilter(next);
  }, []);

  const handleEditRoute = useCallback(
    (id: string) => {
      const target = allRoutes.find((r) => r.id === id);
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
    [allRoutes, cloudSettings, promptNeedAuth, router]
  );

  const handleShareJson = useCallback(
    async (id: string) => {
      try {
        const route = allRoutes.find((r) => r.id === id);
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
    [allRoutes]
  );

  const handleDeleteRoute = useCallback(
    (id: string) => {
      const target = allRoutes.find((r) => r.id === id);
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
    [allRoutes, cloudSettings, loadData, promptNeedAuth]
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
          route.id === id ? { ...route, isFavorite: !route.isFavorite } : route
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

  const listExtraData = useMemo(
    () => ({
      stepCounts,
      visibleRoutes,
    }),
    [stepCounts, visibleRoutes]
  );

  const keyExtractor = useCallback((item: Route) => item.id, []);

  const renderItem = useCallback<ListRenderItem<Route>>(
    ({ item }) => (
      <View style={styles.cardWrapper}>
        <RouteCard
          route={item}
          stepCount={stepCounts[item.id] ?? 0}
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
      stepCounts,
    ]
  );

  const segments: ReadonlyArray<{
    key: TypeFilter;
    label: string;
    count: number;
  }> = [
    { key: 'all', label: 'Tutti', count: segmentCounts.all },
    { key: 'boulder', label: 'Boulder', count: segmentCounts.boulder },
    { key: 'giro', label: 'Giri', count: segmentCounts.giro },
  ];

  const mySetterName = cloudSettings?.defaultSetterName?.trim() ?? '';
  const isMissingSetterForMine = mode === 'mine' && mySetterName.length === 0;
  const isFilteredTypeEmpty = typeFilter !== 'all' && modeRoutes.length > 0;
  const emptyTitleText = isFilteredTypeEmpty
    ? typeFilter === 'boulder'
      ? `Nessun boulder in "${meta.title}"`
      : `Nessun giro in "${meta.title}"`
    : isMissingSetterForMine
      ? 'Effettua il login per vedere i tuoi giri'
      : meta.emptyTitle;
  const emptySubtitleText = isFilteredTypeEmpty
    ? 'Cambia filtro sopra per visualizzare gli altri tracciati presenti in questa raccolta.'
    : isMissingSetterForMine
      ? 'Accedi o registrati nella tab Home per vedere i boulder e i giri con il tuo nome tracciatore.'
      : mode === 'mine' && mySetterName
        ? `I boulder e i giri con tag tracciatore "${mySetterName}" appariranno qui.`
        : meta.emptySubtitle;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Top Bar */}
      <View
        style={[
          styles.topBar,
          {
            paddingTop: insets.top + 8,
            backgroundColor: colors.background,
          },
        ]}
      >
        <Pressable
          onPress={handleBack}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Torna alla Home"
          style={({ pressed }) => [
            styles.backButton,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              opacity: pressed ? 0.75 : 1,
            },
          ]}
        >
          <ChevronLeftIcon size={20} color={colors.text} />
        </Pressable>

        <Text
          style={[styles.topBarTitle, { color: colors.text }]}
          numberOfLines={1}
        >
          {meta.title}
        </Text>

        <View
          style={[
            styles.totalBadge,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.totalBadgeText, { color: colors.text }]}>
            {visibleRoutes.length}
          </Text>
        </View>
      </View>

      {/* Segmented Filter Bar */}
      <View style={styles.segmentContainer}>
        <View
          style={[
            styles.segmentTrack,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          {segments.map((segment) => {
            const active = typeFilter === segment.key;
            return (
              <Pressable
                key={segment.key}
                onPress={() => handleSelectTypeFilter(segment.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${segment.label}, ${segment.count}`}
                style={({ pressed }) => [
                  styles.segmentButton,
                  active && { backgroundColor: colors.accentCta },
                  pressed && !active && { opacity: 0.75 },
                ]}
              >
                <Text
                  style={[
                    styles.segmentButtonText,
                    { color: active ? '#FFFFFF' : colors.mutedText },
                  ]}
                  numberOfLines={1}
                >
                  {segment.label} ({segment.count})
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* List */}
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
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(24, insets.bottom + 16) },
          ]}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                {emptyTitleText}
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.mutedText }]}>
                {emptySubtitleText}
              </Text>
              {isFilteredTypeEmpty ? (
                <Pressable
                  onPress={() => handleSelectTypeFilter('all')}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    {
                      borderColor: colors.border,
                      backgroundColor: colors.card,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.secondaryButtonText,
                      { color: colors.text },
                    ]}
                  >
                    Mostra tutti ({modeRoutes.length})
                  </Text>
                </Pressable>
              ) : isMissingSetterForMine ? (
                <Pressable
                  onPress={handleBack}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    {
                      borderColor: colors.accentCta,
                      backgroundColor: colors.accentCta,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[styles.secondaryButtonText, { color: '#FFFFFF' }]}
                  >
                    Vai alla Home per accedere
                  </Text>
                </Pressable>
              ) : null}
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 12,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarTitle: {
    flex: 1,
    fontSize: 22,
    fontWeight: '800',
  },
  totalBadge: {
    minWidth: 32,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  totalBadgeText: {
    fontSize: 13,
    fontWeight: '800',
  },
  segmentContainer: {
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  segmentTrack: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  segmentButton: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  segmentButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 2,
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
    paddingTop: 52,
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
