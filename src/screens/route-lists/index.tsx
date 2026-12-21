import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import * as Haptics from 'expo-haptics';
import { type Href, useFocusEffect, useRouter } from 'expo-router';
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
import Svg, { Path } from 'react-native-svg';

import { isCloudConfigured } from '@/cloud/config';
import { canManageLists } from '@/cloud/permissions';
import {
  queueAndPushListDelete,
  queueAndPushListUpsert,
  syncWithCloud,
} from '@/cloud/sync-service';
import {
  deleteRouteList,
  getCloudSettings,
  listAllRoutes,
  listRouteLists,
  saveRouteList,
} from '@/db/repository';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  EditIcon,
  LockIcon,
  PlusIcon,
  TrashIcon,
} from '@/screens/shared/icons';
import { useThemeColors } from '@/theme';
import type { CloudSettings, Route, RouteList } from '@/types/climbing';

function BookmarkBadgeIcon({ color = '#EC1C3E' }: { color?: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-3.6L6 21V4.5Z"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function formatListBreakdown(
  list: RouteList,
  routesById: Map<string, Route>
): string {
  let boulderCount = 0;
  let giroCount = 0;
  for (const routeId of list.routeIds) {
    const route = routesById.get(routeId);
    if (!route) {
      continue;
    }
    if (route.type === 'giro') {
      giroCount += 1;
    } else {
      boulderCount += 1;
    }
  }
  const parts: string[] = [];
  if (boulderCount > 0) {
    parts.push(`${boulderCount} Boulder`);
  }
  if (giroCount > 0) {
    parts.push(`${giroCount} ${giroCount === 1 ? 'Giro' : 'Giri'}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Vuota';
}

export function RouteListsScreen() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [lists, setLists] = useState<RouteList[]>([]);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [cloudSettings, setCloudSettings] = useState<CloudSettings | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [editorVisible, setEditorVisible] = useState(false);
  const [editingList, setEditingList] = useState<RouteList | null>(null);
  const [draftName, setDraftName] = useState('');
  const [savingName, setSavingName] = useState(false);

  const isAdmin = canManageLists(
    cloudSettings ?? { role: 'viewer' },
    isCloudConfigured()
  );

  const routesById = useMemo(
    () => new Map(routes.map((route) => [route.id, route])),
    [routes]
  );

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    }
    try {
      if (isRefresh && isCloudConfigured()) {
        await syncWithCloud(false);
      }
      const [allLists, allRoutes, settings] = await Promise.all([
        listRouteLists(),
        listAllRoutes(),
        getCloudSettings(),
      ]);
      setLists(allLists);
      setRoutes(allRoutes);
      setCloudSettings(settings);
    } catch (error) {
      console.error('Errore caricamento liste:', error);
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

  const handleOpenCreateModal = useCallback(() => {
    if (!isAdmin) {
      return;
    }
    void Haptics.selectionAsync();
    setEditingList(null);
    setDraftName('');
    setEditorVisible(true);
  }, [isAdmin]);

  const handleOpenRenameModal = useCallback(
    (list: RouteList) => {
      if (!isAdmin) {
        return;
      }
      void Haptics.selectionAsync();
      setEditingList(list);
      setDraftName(list.name);
      setEditorVisible(true);
    },
    [isAdmin]
  );

  const handleCloseEditorModal = useCallback(() => {
    if (savingName) {
      return;
    }
    setEditorVisible(false);
    setEditingList(null);
    setDraftName('');
  }, [savingName]);

  const handleSaveListName = useCallback(async () => {
    if (!isAdmin || savingName) {
      return;
    }
    const trimmed = draftName.trim();
    if (!trimmed) {
      return;
    }
    setSavingName(true);
    try {
      const saved = await saveRouteList(
        editingList
          ? {
              id: editingList.id,
              name: trimmed,
              routeIds: editingList.routeIds,
              createdAt: editingList.createdAt,
            }
          : {
              name: trimmed,
              routeIds: [],
            }
      );
      void queueAndPushListUpsert(saved.id);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setEditorVisible(false);
      setEditingList(null);
      setDraftName('');
      await loadData(false);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Impossibile salvare la lista.';
      Alert.alert('Errore', message);
    } finally {
      setSavingName(false);
    }
  }, [draftName, editingList, isAdmin, loadData, savingName]);

  const handleConfirmDeleteList = useCallback(
    (list: RouteList) => {
      if (!isAdmin) {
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
                  await loadData(false);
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
    },
    [isAdmin, loadData]
  );

  const handleOpenList = useCallback(
    (list: RouteList) => {
      router.push(`/list-detail?id=${encodeURIComponent(list.id)}` as Href);
    },
    [router]
  );

  const keyExtractor = useCallback((item: RouteList) => item.id, []);

  const extraData = useMemo(
    () => ({ isAdmin, routesById }),
    [isAdmin, routesById]
  );

  const renderItem = useCallback<ListRenderItem<RouteList>>(
    ({ item }) => {
      const breakdown = formatListBreakdown(item, routesById);
      return (
        <View style={styles.cardWrapper}>
          <Pressable
            onPress={() => handleOpenList(item)}
            accessibilityRole="button"
            accessibilityLabel={`Apri lista ${item.name}, ${breakdown}`}
            style={({ pressed }) => [
              styles.cardShadowWrapper,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: pressed ? 0.92 : 1,
              },
              colors.scheme === 'light' && styles.cardShadowLight,
            ]}
          >
            <View style={[styles.cardInner, { backgroundColor: colors.card }]}>
              <View
                style={[
                  styles.accentStripe,
                  { backgroundColor: colors.accentCta },
                ]}
              />

              <View style={styles.cardBody}>
                <View
                  style={[
                    styles.iconBadge,
                    { backgroundColor: `${colors.accentCta}1A` },
                  ]}
                >
                  <BookmarkBadgeIcon color={colors.accentCta} />
                </View>

                <View style={styles.cardTextBlock}>
                  <Text
                    style={[styles.cardTitle, { color: colors.text }]}
                    numberOfLines={1}
                  >
                    {item.name}
                  </Text>
                  <Text
                    style={[styles.cardSubtitle, { color: colors.mutedText }]}
                    numberOfLines={1}
                  >
                    {breakdown}
                  </Text>
                </View>

                {isAdmin ? (
                  <View style={styles.cardActions}>
                    <Pressable
                      onPress={(event) => {
                        event.stopPropagation();
                        handleOpenRenameModal(item);
                      }}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Rinomina lista ${item.name}`}
                      style={({ pressed }) => [
                        styles.iconActionButton,
                        { backgroundColor: colors.surface },
                        pressed && styles.pressed,
                      ]}
                    >
                      <EditIcon size={16} color={colors.text} />
                    </Pressable>
                    <Pressable
                      onPress={(event) => {
                        event.stopPropagation();
                        handleConfirmDeleteList(item);
                      }}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Elimina lista ${item.name}`}
                      style={({ pressed }) => [
                        styles.iconActionButton,
                        { backgroundColor: `${colors.danger}1A` },
                        pressed && styles.pressed,
                      ]}
                    >
                      <TrashIcon size={16} color={colors.danger} />
                    </Pressable>
                  </View>
                ) : (
                  <ChevronRightIcon size={20} color={colors.mutedText} />
                )}
              </View>
            </View>
          </Pressable>
        </View>
      );
    },
    [
      colors,
      handleConfirmDeleteList,
      handleOpenList,
      handleOpenRenameModal,
      isAdmin,
      routesById,
    ]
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
            accessibilityLabel="Torna indietro"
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
            Liste
          </Text>

          <View style={styles.headerRightSlot}>
            {isAdmin ? (
              <Pressable
                onPress={handleOpenCreateModal}
                accessibilityRole="button"
                accessibilityLabel="Crea nuova lista"
                style={({ pressed }) => [
                  styles.headerCreatePill,
                  {
                    backgroundColor: colors.accentCta,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <PlusIcon size={14} color="#FFFFFF" />
                <Text style={styles.headerCreatePillText}>Nuova</Text>
              </Pressable>
            ) : (
              <View
                style={[
                  styles.readOnlyBadge,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <LockIcon size={12} color={colors.mutedText} />
                <Text
                  style={[
                    styles.readOnlyBadgeText,
                    { color: colors.mutedText },
                  ]}
                >
                  Solo lettura
                </Text>
              </View>
            )}
          </View>
        </View>
      </View>

      {!loading && !isAdmin ? (
        <View
          style={[
            styles.readOnlyHint,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <LockIcon size={14} color={colors.mutedText} />
          <Text style={[styles.readOnlyHintText, { color: colors.mutedText }]}>
            Le liste sono gestite dall’Admin. Puoi aprirle liberamente per
            provare boulder e giri.
          </Text>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.accentCta} />
        </View>
      ) : (
        <FlashList
          data={lists}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          extraData={extraData}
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
              <View
                style={[
                  styles.emptyIconCircle,
                  { backgroundColor: `${colors.accentCta}1A` },
                ]}
              >
                <BookmarkBadgeIcon color={colors.accentCta} />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                Nessuna lista creata
              </Text>
              <Text
                style={[styles.emptySubtitle, { color: colors.mutedText }]}
              >
                {isAdmin
                  ? 'Crea liste tematiche per raggruppare boulder e giri (es. Riscaldamento, Progetti, Circuito 6B).'
                  : 'Quando l’Admin creerà delle liste appariranno qui.'}
              </Text>
              {isAdmin ? (
                <Pressable
                  onPress={handleOpenCreateModal}
                  accessibilityRole="button"
                  accessibilityLabel="Nuova Lista"
                  style={({ pressed }) => [
                    styles.emptyCtaButton,
                    {
                      backgroundColor: colors.accentCta,
                      opacity: pressed ? 0.88 : 1,
                    },
                  ]}
                >
                  <Text style={styles.emptyCtaText}>Nuova Lista</Text>
                </Pressable>
              ) : null}
            </View>
          }
        />
      )}

      <Modal
        visible={editorVisible}
        transparent
        animationType="fade"
        onRequestClose={handleCloseEditorModal}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={handleCloseEditorModal}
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
              {editingList ? 'Rinomina lista' : 'Nuova lista'}
            </Text>
            <Text style={[styles.modalSubtitle, { color: colors.mutedText }]}>
              {editingList
                ? 'Scegli il nuovo nome per questa lista.'
                : 'Dai un nome alla nuova raccolta di boulder e giri.'}
            </Text>

            <TextInput
              value={draftName}
              onChangeText={setDraftName}
              placeholder="Es. Riscaldamento, Progetti..."
              placeholderTextColor={colors.mutedText}
              autoFocus
              maxLength={60}
              returnKeyType="done"
              onSubmitEditing={() => {
                void handleSaveListName();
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
                onPress={handleCloseEditorModal}
                disabled={savingName}
                accessibilityRole="button"
                accessibilityLabel="Annulla"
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
                  style={[
                    styles.modalSecondaryText,
                    { color: colors.text },
                  ]}
                >
                  Annulla
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  void handleSaveListName();
                }}
                disabled={draftName.trim().length === 0 || savingName}
                accessibilityRole="button"
                accessibilityLabel={editingList ? 'Salva nome' : 'Crea lista'}
                style={({ pressed }) => [
                  styles.modalPrimaryButton,
                  {
                    backgroundColor: colors.accentCta,
                    opacity:
                      draftName.trim().length === 0 || savingName
                        ? 0.45
                        : pressed
                          ? 0.85
                          : 1,
                  },
                ]}
              >
                {savingName ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalPrimaryText}>
                    {editingList ? 'Salva' : 'Crea'}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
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
  headerRightSlot: {
    minWidth: 84,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  headerCreatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  headerCreatePillText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  readOnlyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  readOnlyBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  readOnlyHint: {
    marginHorizontal: 16,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  readOnlyHintText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  cardWrapper: {
    marginBottom: 12,
  },
  cardShadowWrapper: {
    borderRadius: 16,
    borderWidth: 1,
  },
  cardShadowLight: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  cardInner: {
    flexDirection: 'row',
    borderRadius: 15,
    overflow: 'hidden',
  },
  accentStripe: {
    width: 6,
    alignSelf: 'stretch',
  },
  cardBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingLeft: 14,
    paddingRight: 12,
    gap: 12,
  },
  iconBadge: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTextBlock: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  cardSubtitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconActionButton: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.72,
  },
  emptyState: {
    paddingHorizontal: 24,
    paddingTop: 56,
    alignItems: 'center',
    gap: 10,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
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
  emptyCtaButton: {
    marginTop: 12,
    width: '100%',
    maxWidth: 320,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCtaText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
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
    gap: 10,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  modalSubtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  modalInput: {
    marginTop: 4,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  modalActions: {
    marginTop: 8,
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
});
