import * as Haptics from 'expo-haptics';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { isCloudConfigured } from '@/cloud/config';
import { CLOUD_ROLE_LABELS } from '@/cloud/permissions';
import {
  authenticateCloudPin,
  publishAllLocalDataToCloud,
  registerCurrentMemberInCloud,
  syncWithCloud,
} from '@/cloud/sync-service';
import { saveCloudSettingsPatch } from '@/db/repository';
import { useThemeColors } from '@/theme';
import type { CloudSettings } from '@/types/climbing';

export interface CloudSyncCardProps {
  settings: CloudSettings | null;
  pendingCount: number;
  disabled?: boolean;
  onSettingsUpdated: () => Promise<void>;
}

const ACCENT_EMERALD = '#10B981';
const ACCENT_ORANGE = '#F97316';
const ACCENT_VIOLET = '#7C3AED';

function formatSyncTime(iso: string | null): string {
  if (!iso) {
    return 'Mai sincronizzato';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return 'Sincronizzato';
  }
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const mo = String(date.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mo} alle ${hh}:${mm}`;
}

export function CloudSyncCard({
  settings,
  pendingCount,
  disabled = false,
  onSettingsUpdated,
}: CloudSyncCardProps) {
  const colors = useThemeColors();
  const isLight = colors.scheme === 'light';
  const cloudEnabled = isCloudConfigured();

  const [setterDraft, setSetterDraft] = useState(
    settings?.defaultSetterName ?? ''
  );
  const [pinDraft, setPinDraft] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    setSetterDraft(settings?.defaultSetterName ?? '');
  }, [settings?.defaultSetterName]);

  const role = settings?.role ?? 'viewer';
  const roleColor =
    role === 'admin'
      ? ACCENT_VIOLET
      : role === 'friend'
        ? ACCENT_EMERALD
        : colors.mutedText;
  const isBusy = disabled || busyAction !== null;

  const handleSaveDefaultSetter = async () => {
    const trimmed = setterDraft.trim();
    if (trimmed === (settings?.defaultSetterName ?? '')) {
      return;
    }
    try {
      await saveCloudSettingsPatch({ defaultSetterName: trimmed });
      void registerCurrentMemberInCloud();
      await Haptics.selectionAsync();
      await onSettingsUpdated();
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Errore salvataggio nome.';
      Alert.alert('Errore', msg);
    }
  };

  const handleVerifyPin = async () => {
    const trimmed = pinDraft.trim();
    if (!trimmed) {
      Alert.alert('PIN mancante', 'Inserisci il PIN del gruppo o il PIN Admin.');
      return;
    }
    setBusyAction('Verifica PIN...');
    try {
      const outcome = await authenticateCloudPin(trimmed);
      if (!outcome.valid) {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        Alert.alert(
          'PIN non valido',
          'Controlla il codice inserito e riprova.'
        );
        return;
      }
      setPinDraft('');
      void registerCurrentMemberInCloud();
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await syncWithCloud(false);
      await onSettingsUpdated();
      Alert.alert(
        'Accesso aggiornato',
        `Modalità attiva: ${CLOUD_ROLE_LABELS[outcome.role]}.`
      );
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Impossibile verificare il PIN.';
      Alert.alert('Errore Cloud', msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearPin = () => {
    Alert.alert(
      'Torna a Sola lettura',
      'Vuoi rimuovere il PIN salvato su questo dispositivo?',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Rimuovi PIN',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              await authenticateCloudPin('');
              await Haptics.selectionAsync();
              await onSettingsUpdated();
            })();
          },
        },
      ]
    );
  };

  const handleSyncNow = async () => {
    setBusyAction('Sincronizzazione Cloud...');
    try {
      const res = await syncWithCloud(true);
      await onSettingsUpdated();
      if (res.error) {
        Alert.alert('Sincronizzazione parziale', res.error);
      } else {
        await Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        );
        Alert.alert(
          'Cloud aggiornato',
          `Scaricati ${res.pulledRoutes} tracciati${
            res.removedRoutes > 0 ? `, rimossi ${res.removedRoutes}` : ''
          }${res.pushed > 0 ? `, inviati ${res.pushed}` : ''}.`
        );
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublishLocal = () => {
    Alert.alert(
      'Pubblica dati locali sul Cloud',
      'Caricherà muro, prese mappate e tutti i giri/boulder presenti su questo iPhone nel database Supabase condiviso. Continuare?',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Pubblica tutto',
          onPress: () => {
            void (async () => {
              setBusyAction('Pubblicazione su Supabase...');
              try {
                const res = await publishAllLocalDataToCloud();
                await Haptics.notificationAsync(
                  Haptics.NotificationFeedbackType.Success
                );
                await onSettingsUpdated();
                Alert.alert(
                  'Pubblicazione completata',
                  `Caricati ${res.wallsPublished} muri, ${res.holdsPublished} prese e ${res.routesPublished} tracciati sul Cloud!`
                );
              } catch (error) {
                const msg =
                  error instanceof Error
                    ? error.message
                    : 'Errore pubblicazione Cloud.';
                Alert.alert('Errore pubblicazione', msg);
              } finally {
                setBusyAction(null);
              }
            })();
          },
        },
      ]
    );
  };

  return (
    <View style={styles.sectionBlock}>
      <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
        CLOUD CONDIVISO
      </Text>

      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
          isLight && styles.cardShadowLight,
        ]}
      >
        <View style={styles.headerRow}>
          <View style={styles.headerTextCol}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              {cloudEnabled ? 'Supabase Cloud attivo' : 'Cloud da collegare'}
            </Text>
            <Text style={[styles.cardSubtitle, { color: colors.mutedText }]}>
              {cloudEnabled
                ? `Ultimo sync: ${formatSyncTime(settings?.lastSyncedAt ?? null)}`
                : 'Inserisci URL e Anon Key di Supabase per attivare la condivisione'}
            </Text>
          </View>

          <View
            style={[
              styles.roleBadge,
              {
                backgroundColor: `${roleColor}1F`,
                borderColor: `${roleColor}55`,
              },
            ]}
          >
            <Text style={[styles.roleBadgeText, { color: roleColor }]}>
              {CLOUD_ROLE_LABELS[role]}
            </Text>
          </View>
        </View>

        {pendingCount > 0 ? (
          <View
            style={[
              styles.pendingBanner,
              {
                backgroundColor: `${ACCENT_ORANGE}1A`,
                borderColor: `${ACCENT_ORANGE}4D`,
              },
            ]}
          >
            <Text style={[styles.pendingText, { color: ACCENT_ORANGE }]}>
              {pendingCount}{' '}
              {pendingCount === 1
                ? 'modifica in coda offline'
                : 'modifiche in coda offline'}{' '}
              — verrà caricata appena torna la rete
            </Text>
          </View>
        ) : null}

        <View style={[styles.divider, { backgroundColor: colors.divider }]} />

        {/* Default setter name */}
        <View style={styles.fieldGroup}>
          <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>
            Il tuo nome tracciatore (precompilato sui nuovi giri)
          </Text>
          <View style={styles.inlineRow}>
            <TextInput
              value={setterDraft}
              onChangeText={setSetterDraft}
              onEndEditing={() => {
                void handleSaveDefaultSetter();
              }}
              placeholder="Es. Lorenzo"
              placeholderTextColor={colors.mutedText}
              maxLength={60}
              style={[
                styles.textInput,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            />
            <Pressable
              disabled={isBusy}
              onPress={() => {
                void handleSaveDefaultSetter();
              }}
              style={({ pressed }) => [
                styles.smallButton,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity: isBusy ? 0.5 : pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text style={[styles.smallButtonText, { color: colors.text }]}>
                Salva
              </Text>
            </Pressable>
          </View>
        </View>

        {/* PIN input */}
        {cloudEnabled ? (
          <View style={styles.fieldGroup}>
            <View style={styles.pinLabelRow}>
              <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>
                PIN Gruppo o Admin
              </Text>
              {role !== 'viewer' ? (
                <Pressable onPress={handleClearPin} hitSlop={8}>
                  <Text style={[styles.clearPinText, { color: colors.danger }]}>
                    Esci ({CLOUD_ROLE_LABELS[role]})
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <View style={styles.inlineRow}>
              <TextInput
                value={pinDraft}
                onChangeText={setPinDraft}
                placeholder="Inserisci PIN..."
                placeholderTextColor={colors.mutedText}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={32}
                style={[
                  styles.textInput,
                  {
                    color: colors.text,
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              />
              <Pressable
                disabled={isBusy}
                onPress={() => {
                  void handleVerifyPin();
                }}
                style={({ pressed }) => [
                  styles.smallButton,
                  {
                    backgroundColor: colors.accentCta,
                    borderColor: colors.accentCta,
                    opacity: isBusy ? 0.5 : pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Text style={styles.smallButtonTextLight}>Sblocca</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {busyAction ? (
          <View style={styles.busyRow}>
            <ActivityIndicator size="small" color={colors.accentCta} />
            <Text style={[styles.busyText, { color: colors.mutedText }]}>
              {busyAction}
            </Text>
          </View>
        ) : null}

        {cloudEnabled ? (
          <View style={styles.actionsColumn}>
            <Pressable
              disabled={isBusy}
              onPress={() => {
                void handleSyncNow();
              }}
              style={({ pressed }) => [
                styles.syncButton,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity: isBusy ? 0.5 : pressed ? 0.82 : 1,
                },
              ]}
            >
              <Text style={[styles.syncButtonText, { color: colors.text }]}>
                Sincronizza ora
              </Text>
            </Pressable>

            {role === 'admin' ? (
              <Pressable
                disabled={isBusy}
                onPress={handlePublishLocal}
                style={({ pressed }) => [
                  styles.syncButton,
                  {
                    backgroundColor: `${ACCENT_VIOLET}18`,
                    borderColor: `${ACCENT_VIOLET}55`,
                    opacity: isBusy ? 0.5 : pressed ? 0.82 : 1,
                  },
                ]}
              >
                <Text style={[styles.syncButtonText, { color: ACCENT_VIOLET }]}>
                  Pubblica muro, prese e giri locali sul Cloud
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionBlock: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.7,
    paddingHorizontal: 4,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  cardShadowLight: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTextCol: {
    flex: 1,
    gap: 2,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  cardSubtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  roleBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  roleBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  pendingBanner: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  pendingText: {
    fontSize: 12,
    fontWeight: '600',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  fieldGroup: {
    gap: 6,
  },
  pinLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  clearPinText: {
    fontSize: 12,
    fontWeight: '700',
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  textInput: {
    flex: 1,
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  smallButton: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  smallButtonTextLight: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  busyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  busyText: {
    fontSize: 12,
    fontWeight: '600',
  },
  actionsColumn: {
    gap: 8,
  },
  syncButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  syncButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
