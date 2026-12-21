import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isCloudConfigured } from '@/cloud/config';
import { canManageLists } from '@/cloud/permissions';
import { queueAndPushListUpsert } from '@/cloud/sync-service';
import {
  getCloudSettings,
  listRouteLists,
  saveRouteList,
} from '@/db/repository';
import {
  CheckIcon,
  CloseIcon,
  LockIcon,
  PlusIcon,
} from '@/screens/shared/icons';
import { useThemeColors } from '@/theme';
import type { RouteList } from '@/types/climbing';

export interface AddToListModalProps {
  visible: boolean;
  routeId: string | null;
  routeName?: string;
  onClose: () => void;
  onUpdated?: () => void;
}

export function AddToListModal({
  visible,
  routeId,
  routeName,
  onClose,
  onUpdated,
}: AddToListModalProps) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();

  const [lists, setLists] = useState<RouteList[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savingListIds, setSavingListIds] = useState<Record<string, boolean>>(
    {}
  );
  const [newListName, setNewListName] = useState('');
  const [creatingList, setCreatingList] = useState(false);

  const loadModalData = useCallback(async () => {
    setLoading(true);
    try {
      const [allLists, settings] = await Promise.all([
        listRouteLists(),
        getCloudSettings(),
      ]);
      setLists(allLists);
      setIsAdmin(
        canManageLists(settings ?? { role: 'viewer' }, isCloudConfigured())
      );
    } catch (error) {
      console.error('Errore caricamento liste:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible && routeId) {
      setNewListName('');
      void loadModalData();
    }
  }, [visible, routeId, loadModalData]);

  const handleToggleMembership = useCallback(
    async (list: RouteList) => {
      if (!routeId || !isAdmin || savingListIds[list.id]) {
        return;
      }
      const alreadyInList = list.routeIds.includes(routeId);
      const nextRouteIds = alreadyInList
        ? list.routeIds.filter((id) => id !== routeId)
        : [...list.routeIds, routeId];

      setSavingListIds((prev) => ({ ...prev, [list.id]: true }));
      setLists((prev) =>
        prev.map((item) =>
          item.id === list.id ? { ...item, routeIds: nextRouteIds } : item
        )
      );
      void Haptics.selectionAsync();

      try {
        const saved = await saveRouteList({
          id: list.id,
          name: list.name,
          routeIds: nextRouteIds,
          createdAt: list.createdAt,
        });
        setLists((prev) =>
          prev.map((item) => (item.id === saved.id ? saved : item))
        );
        void queueAndPushListUpsert(saved.id);
        onUpdated?.();
      } catch (error) {
        console.error('Errore aggiornamento lista:', error);
        setLists((prev) =>
          prev.map((item) => (item.id === list.id ? list : item))
        );
        const message =
          error instanceof Error
            ? error.message
            : 'Impossibile aggiornare la lista.';
        Alert.alert('Errore', message);
      } finally {
        setSavingListIds((prev) => {
          const next = { ...prev };
          delete next[list.id];
          return next;
        });
      }
    },
    [isAdmin, onUpdated, routeId, savingListIds]
  );

  const handleCreateAndAdd = useCallback(async () => {
    const trimmed = newListName.trim();
    if (!trimmed || !routeId || !isAdmin || creatingList) {
      return;
    }
    setCreatingList(true);
    try {
      const created = await saveRouteList({
        name: trimmed,
        routeIds: [routeId],
      });
      setLists((prev) => [created, ...prev]);
      setNewListName('');
      void queueAndPushListUpsert(created.id);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onUpdated?.();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Impossibile creare la nuova lista.';
      Alert.alert('Errore', message);
    } finally {
      setCreatingList(false);
    }
  }, [creatingList, isAdmin, newListName, onUpdated, routeId]);

  const canCreate = newListName.trim().length > 0 && !creatingList && isAdmin;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Chiudi finestra liste"
        />

        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              paddingBottom: Math.max(16, insets.bottom + 10),
            },
          ]}
        >
          <View
            style={[styles.header, { borderBottomColor: colors.divider }]}
          >
            <View style={styles.headerTextBlock}>
              <Text
                style={[styles.title, { color: colors.text }]}
                numberOfLines={1}
              >
                Aggiungi a lista
              </Text>
              {routeName ? (
                <Text
                  style={[styles.subtitle, { color: colors.mutedText }]}
                  numberOfLines={1}
                >
                  {routeName}
                </Text>
              ) : null}
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Chiudi"
              style={({ pressed }) => [
                styles.closeButton,
                { backgroundColor: colors.surface },
                pressed && styles.pressed,
              ]}
            >
              <CloseIcon size={18} color={colors.text} />
            </Pressable>
          </View>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="small" color={colors.accentCta} />
            </View>
          ) : !isAdmin ? (
            <View style={styles.centerBox}>
              <LockIcon size={24} color={colors.mutedText} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                Accesso Admin richiesto
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.mutedText }]}>
                Solo l’Admin può creare liste o aggiungere tracciati alle liste.
              </Text>
            </View>
          ) : (
            <>
              <View
                style={[
                  styles.createSection,
                  { borderBottomColor: colors.divider },
                ]}
              >
                <Text
                  style={[styles.createLabel, { color: colors.mutedText }]}
                >
                  + Crea nuova lista
                </Text>
                <View style={styles.createRow}>
                  <TextInput
                    value={newListName}
                    onChangeText={setNewListName}
                    placeholder="Nome nuova lista..."
                    placeholderTextColor={colors.mutedText}
                    style={[
                      styles.createInput,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        color: colors.text,
                      },
                    ]}
                    maxLength={60}
                    returnKeyType="done"
                    onSubmitEditing={() => {
                      void handleCreateAndAdd();
                    }}
                  />
                  <Pressable
                    onPress={() => {
                      void handleCreateAndAdd();
                    }}
                    disabled={!canCreate}
                    accessibilityRole="button"
                    accessibilityLabel="Crea nuova lista e aggiungi tracciato"
                    style={({ pressed }) => [
                      styles.createButton,
                      {
                        backgroundColor: colors.accentCta,
                        opacity: !canCreate ? 0.45 : pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    {creatingList ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <PlusIcon size={18} color="#FFFFFF" />
                    )}
                  </Pressable>
                </View>
              </View>

              {lists.length === 0 ? (
                <View style={styles.centerBox}>
                  <Text style={[styles.emptyTitle, { color: colors.text }]}>
                    Nessuna lista disponibile
                  </Text>
                  <Text
                    style={[styles.emptySubtitle, { color: colors.mutedText }]}
                  >
                    Scrivi un nome qui sopra per creare la prima lista e
                    aggiungere questo tracciato.
                  </Text>
                </View>
              ) : (
                <ScrollView
                  style={styles.listScroll}
                  contentContainerStyle={styles.listScrollContent}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                >
                  {lists.map((list) => {
                    const included = Boolean(
                      routeId && list.routeIds.includes(routeId)
                    );
                    const isSaving = Boolean(savingListIds[list.id]);
                    const count = list.routeIds.length;
                    const countLabel =
                      count === 0
                        ? 'Vuota'
                        : `${count} ${count === 1 ? 'tracciato' : 'tracciati'}`;

                    return (
                      <Pressable
                        key={list.id}
                        disabled={isSaving}
                        onPress={() => {
                          void handleToggleMembership(list);
                        }}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: included }}
                        accessibilityLabel={`${list.name}, ${countLabel}`}
                        style={({ pressed }) => [
                          styles.listRow,
                          {
                            backgroundColor: colors.surface,
                            borderColor: included
                              ? colors.accentCta
                              : colors.border,
                            opacity: isSaving ? 0.65 : pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        <View style={styles.listRowText}>
                          <Text
                            style={[styles.listRowName, { color: colors.text }]}
                            numberOfLines={1}
                          >
                            {list.name}
                          </Text>
                          <Text
                            style={[
                              styles.listRowMeta,
                              { color: colors.mutedText },
                            ]}
                            numberOfLines={1}
                          >
                            {countLabel}
                          </Text>
                        </View>

                        <View
                          style={[
                            styles.checkbox,
                            included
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
                          {included ? (
                            <CheckIcon size={14} color="#FFFFFF" />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}
            </>
          )}

          <View style={styles.footer}>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Fine"
              style={({ pressed }) => [
                styles.doneButton,
                {
                  backgroundColor: colors.accentCta,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <Text style={styles.doneButtonText}>Fine</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(11, 15, 23, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  sheet: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '82%',
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  headerTextBlock: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 13,
    fontWeight: '500',
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.72,
  },
  createSection: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  createLabel: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  createRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  createInput: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  createButton: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listScroll: {
    maxHeight: 320,
  },
  listScrollContent: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    gap: 8,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 12,
  },
  listRowText: {
    flex: 1,
    gap: 2,
  },
  listRowName: {
    fontSize: 15,
    fontWeight: '700',
  },
  listRowMeta: {
    fontSize: 12,
    fontWeight: '500',
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 30,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  doneButton: {
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
