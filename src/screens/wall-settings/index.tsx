import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useRouter } from 'expo-router';
import { isCloudConfigured } from '@/cloud/config';
import { canManageWallAndHolds } from '@/cloud/permissions';
import {
  queueAndPushSecondaryWallDelete,
  queueAndPushWallUpsert,
} from '@/cloud/sync-service';
import { CloudSyncCard } from '@/components/cloud-sync-card';
import { WALL_LEFT_ID, WALL_PRIMARY_ID, WALL_SECONDARY_ID } from '@/constants';
import {
  deleteLeftWall,
  deleteSecondaryWall,
  exportFullBackupJson,
  getCloudSettings,
  getSyncQueueCount,
  getWalls,
  importFullBackupJson,
  listHolds,
  listRoutes,
  saveWallPhoto,
} from '@/db/repository';
import { shareJsonFile } from '@/screens/shared/file-share';
import {
  BoulderIcon,
  CameraIcon,
  ChevronRightIcon,
  DownloadIcon,
  MapHoldsIcon,
  RockWallIcon,
  TrashIcon,
  UploadIcon,
  WallIcon,
} from '@/screens/shared/icons';
import { useThemeColors } from '@/theme';
import type { CloudSettings, Wall } from '@/types/climbing';

const ACCENT_SKY = '#0EA5E9';
const ACCENT_ORANGE = '#F97316';
const ACCENT_CRIMSON = '#EC1C3E';
const ACCENT_EMERALD = '#10B981';

export function WallSettingsScreen() {
  const colors = useThemeColors();
  const router = useRouter();

  const [wall, setWall] = useState<Wall | null>(null);
  const [leftWall, setLeftWall] = useState<Wall | null>(null);
  const [secondaryWall, setSecondaryWall] = useState<Wall | null>(null);
  const [holdCount, setHoldCount] = useState(0);
  const [boulderCount, setBoulderCount] = useState(0);
  const [giroCount, setGiroCount] = useState(0);
  const [cloudSettings, setCloudSettings] = useState<CloudSettings | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    try {
      const [
        { primary, secondary, left },
        holds,
        boulders,
        giri,
        settings,
        pendingCount,
      ] = await Promise.all([
        getWalls(),
        listHolds(),
        listRoutes('boulder'),
        listRoutes('giro'),
        getCloudSettings(),
        getSyncQueueCount(),
      ]);
      setWall(primary);
      setLeftWall(left);
      setSecondaryWall(secondary);
      setHoldCount(holds.length);
      setBoulderCount(boulders.length);
      setGiroCount(giri.length);
      setCloudSettings(settings);
      setPendingSyncCount(pendingCount);
    } catch (error) {
      console.error('Errore caricamento stato muro:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadStats();
    }, [loadStats])
  );

  const savePickedAsset = useCallback(
    async (
      asset: ImagePicker.ImagePickerAsset,
      targetWallId: number = WALL_PRIMARY_ID
    ) => {
      setBusyLabel('Salvataggio foto muro...');
      try {
        const width = Math.max(1, Math.round(asset.width || 1));
        const height = Math.max(1, Math.round(asset.height || 1));
        const saved = await saveWallPhoto(
          asset.uri,
          width,
          height,
          undefined,
          targetWallId
        );
        if (targetWallId === WALL_LEFT_ID) {
          setLeftWall(saved);
        } else if (targetWallId === WALL_SECONDARY_ID) {
          setSecondaryWall(saved);
        } else {
          setWall(saved);
        }
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        void queueAndPushWallUpsert(targetWallId);
        await loadStats();
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Errore nel salvataggio della foto.';
        Alert.alert('Errore foto muro', message);
      } finally {
        setBusyLabel(null);
      }
    },
    [loadStats]
  );

  const pickFromGallery = useCallback(
    async (targetWallId: number = WALL_PRIMARY_ID) => {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          'Permesso richiesto',
          'Consenti l’accesso alla galleria per caricare la foto del muro.'
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.92,
      });

      if (!result.canceled && result.assets.length > 0) {
        await savePickedAsset(result.assets[0], targetWallId);
      }
    },
    [savePickedAsset]
  );

  const pickFromCamera = useCallback(
    async (targetWallId: number = WALL_PRIMARY_ID) => {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          'Permesso richiesto',
          'Consenti l’accesso alla fotocamera per scattare la foto del muro.'
        );
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.92,
      });

      if (!result.canceled && result.assets.length > 0) {
        await savePickedAsset(result.assets[0], targetWallId);
      }
    },
    [savePickedAsset]
  );

  const canEditWall = canManageWallAndHolds(
    cloudSettings ?? { role: 'viewer' },
    isCloudConfigured()
  );

  const requireAdminWallAlert = useCallback(() => {
    Alert.alert(
      'Solo Admin',
      'Per cambiare le foto del muro o mappare le prese inserisci prima il PIN Admin nella sezione Cloud Condiviso.'
    );
  }, []);

  const handleChangeWallPhoto = useCallback(
    (targetWallId: number = WALL_PRIMARY_ID) => {
      if (!canEditWall) {
        requireAdminWallAlert();
        return;
      }
      const title =
        targetWallId === WALL_LEFT_ID
          ? 'Foto Muro Sinistro (a sinistra)'
          : targetWallId === WALL_SECONDARY_ID
            ? 'Foto Muro Secondario (a destra)'
            : 'Foto del Muro';
      Alert.alert(title, 'Scegli come caricare la foto:', [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Galleria',
          onPress: () => {
            void pickFromGallery(targetWallId);
          },
        },
        {
          text: 'Fotocamera',
          onPress: () => {
            void pickFromCamera(targetWallId);
          },
        },
      ]);
    },
    [canEditWall, pickFromCamera, pickFromGallery, requireAdminWallAlert]
  );

  const handleRemoveLeftWall = useCallback(() => {
    if (!canEditWall) {
      requireAdminWallAlert();
      return;
    }
    Alert.alert(
      'Rimuovi muro sinistro',
      'Vuoi rimuovere il muro sinistro e le eventuali prese/mosse su di esso?',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Rimuovi',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyLabel('Rimozione muro sinistro...');
              try {
                await deleteLeftWall();
                setLeftWall(null);
                await loadStats();
              } catch (error) {
                const message =
                  error instanceof Error
                    ? error.message
                    : 'Impossibile rimuovere il muro sinistro.';
                Alert.alert('Errore', message);
              } finally {
                setBusyLabel(null);
              }
            })();
          },
        },
      ]
    );
  }, [canEditWall, loadStats, requireAdminWallAlert]);

  const handleRemoveSecondaryWall = useCallback(() => {
    if (!canEditWall) {
      requireAdminWallAlert();
      return;
    }
    Alert.alert(
      'Rimuovi muro secondario',
      'Vuoi rimuovere il secondo muro e le eventuali prese/mosse su di esso?',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Rimuovi',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyLabel('Rimozione muro secondario...');
              try {
                await deleteSecondaryWall();
                setSecondaryWall(null);
                void queueAndPushSecondaryWallDelete();
                await loadStats();
              } catch (error) {
                const message =
                  error instanceof Error
                    ? error.message
                    : 'Impossibile rimuovere il muro secondario.';
                Alert.alert('Errore', message);
              } finally {
                setBusyLabel(null);
              }
            })();
          },
        },
      ]
    );
  }, [canEditWall, loadStats, requireAdminWallAlert]);

  const handleOpenWallMapper = useCallback(() => {
    if (!canEditWall) {
      requireAdminWallAlert();
      return;
    }
    if (!wall || !wall.imageUri) {
      Alert.alert(
        'Foto muro mancante',
        'Carica prima una foto del muro per poter mappare le prese.'
      );
      return;
    }
    router.push('/wall-mapper');
  }, [canEditWall, requireAdminWallAlert, router, wall]);

  const handleExportBackup = useCallback(async () => {
    setBusyLabel('Esportazione backup...');
    try {
      const json = await exportFullBackupJson();
      await shareJsonFile(
        wall?.name ? `aiking-backup-${wall.name}` : 'aiking-backup',
        json,
        'Esporta Backup Completo (.json)'
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Impossibile esportare il backup.';
      Alert.alert('Errore esportazione', message);
    } finally {
      setBusyLabel(null);
    }
  }, [wall?.name]);

  const performImportBackup = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (result.canceled || result.assets.length === 0) {
        return;
      }

      setBusyLabel('Importazione backup...');
      const jsonString =
        Platform.OS === 'web'
          ? await (await fetch(result.assets[0].uri)).text()
          : await new File(result.assets[0].uri).text();
      await importFullBackupJson(jsonString);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await loadStats();
      Alert.alert(
        'Backup importato',
        'Muro, prese e tracciati sono stati ripristinati correttamente.'
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'File di backup non valido.';
      Alert.alert('Errore importazione', message);
    } finally {
      setBusyLabel(null);
    }
  }, [loadStats]);

  const handleImportBackup = useCallback(() => {
    Alert.alert(
      'Importa Backup',
      'L’importazione sostituirà il muro, le prese mappate e tutti i tracciati salvati. Vuoi continuare?',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Scegli file .json',
          style: 'destructive',
          onPress: () => {
            void performImportBackup();
          },
        },
      ]
    );
  }, [performImportBackup]);

  const hasWallPhoto = Boolean(wall?.imageUri);
  const hasLeftWall = Boolean(leftWall?.imageUri);
  const hasSecondaryWall = Boolean(secondaryWall?.imageUri);
  const isBusy = busyLabel !== null;
  const isLight = colors.scheme === 'light';

  const dangerTint = isLight
    ? 'rgba(220, 38, 38, 0.12)'
    : 'rgba(239, 68, 68, 0.18)';

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Hero Wall Preview Card */}
      <View
        style={[
          styles.heroCardWrapper,
          { backgroundColor: colors.card, borderColor: colors.border },
          isLight && styles.cardShadowLight,
        ]}
      >
        <View style={styles.heroCardInner}>
          {loading ? (
            <View style={styles.previewLoadingContainer}>
              <ActivityIndicator size="large" color={colors.accentCta} />
            </View>
          ) : hasWallPhoto && wall ? (
            <View style={styles.previewMediaContainer}>
              <Image
                source={{ uri: wall.imageUri }}
                style={styles.previewImage}
                contentFit="contain"
                transition={150}
              />
              <View style={styles.overlayBadgeRow} pointerEvents="none">
                {hasLeftWall ? (
                  <View style={styles.overlaySecondaryPill}>
                    <View
                      style={[
                        styles.overlayStatusDot,
                        { backgroundColor: ACCENT_EMERALD },
                      ]}
                    />
                    <Text style={styles.overlayPillText}>+ Sinistro</Text>
                  </View>
                ) : null}
                {hasSecondaryWall ? (
                  <View style={styles.overlaySecondaryPill}>
                    <View
                      style={[
                        styles.overlayStatusDot,
                        { backgroundColor: ACCENT_EMERALD },
                      ]}
                    />
                    <Text style={styles.overlayPillText}>+ Muro 2</Text>
                  </View>
                ) : null}
                <View style={styles.overlayResolutionPill}>
                  <Text style={styles.overlayPillText}>
                    {wall.imageWidth} × {wall.imageHeight} px
                  </Text>
                </View>
              </View>
            </View>
          ) : (
            <View
              style={[
                styles.previewEmptyContainer,
                { backgroundColor: colors.surface },
              ]}
            >
              <View
                style={[
                  styles.emptyIconCircle,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                  },
                ]}
              >
                <CameraIcon size={24} color={colors.mutedText} />
              </View>
              <Text style={[styles.emptyPreviewTitle, { color: colors.text }]}>
                Nessuna foto del muro
              </Text>
              <Text
                style={[styles.emptyPreviewSubtitle, { color: colors.mutedText }]}
              >
                Carica una foto frontale del pannello dalla galleria o scattala
                ora.
              </Text>
            </View>
          )}

          {wall ? (
            <View
              style={[
                styles.previewFooter,
                { borderTopColor: colors.divider },
              ]}
            >
              <Text
                style={[styles.wallName, { color: colors.text }]}
                numberOfLines={1}
              >
                {wall.name}
              </Text>
              <View
                style={[
                  styles.statusPill,
                  hasWallPhoto
                    ? styles.statusPillActive
                    : {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                ]}
              >
                <View
                  style={[
                    styles.statusDot,
                    {
                      backgroundColor: hasWallPhoto
                        ? ACCENT_EMERALD
                        : colors.mutedText,
                    },
                  ]}
                />
                <Text
                  style={[
                    styles.statusPillText,
                    {
                      color: hasWallPhoto ? ACCENT_EMERALD : colors.mutedText,
                    },
                  ]}
                >
                  {hasWallPhoto ? 'Attivo' : 'Da configurare'}
                </Text>
              </View>
            </View>
          ) : null}
        </View>
      </View>

      {/* 3 Stat Cards Row */}
      <View style={styles.statsRow}>
        <View
          style={[
            styles.statCard,
            { backgroundColor: colors.card, borderColor: colors.border },
            isLight && styles.cardShadowLight,
          ]}
        >
          <View
            style={[
              styles.statIconBadge,
              { backgroundColor: `${ACCENT_SKY}1F` },
            ]}
          >
            <WallIcon size={18} color={ACCENT_SKY} />
          </View>
          <Text style={[styles.statValue, { color: colors.text }]}>
            {holdCount}
          </Text>
          <Text style={[styles.statLabel, { color: colors.mutedText }]}>
            Prese
          </Text>
        </View>

        <View
          style={[
            styles.statCard,
            { backgroundColor: colors.card, borderColor: colors.border },
            isLight && styles.cardShadowLight,
          ]}
        >
          <View
            style={[
              styles.statIconBadge,
              { backgroundColor: `${ACCENT_ORANGE}1F` },
            ]}
          >
            <BoulderIcon size={18} color={ACCENT_ORANGE} />
          </View>
          <Text style={[styles.statValue, { color: colors.text }]}>
            {boulderCount}
          </Text>
          <Text style={[styles.statLabel, { color: colors.mutedText }]}>
            Boulder
          </Text>
        </View>

        <View
          style={[
            styles.statCard,
            { backgroundColor: colors.card, borderColor: colors.border },
            isLight && styles.cardShadowLight,
          ]}
        >
          <View
            style={[
              styles.statIconBadge,
              { backgroundColor: `${ACCENT_CRIMSON}1F` },
            ]}
          >
            <RockWallIcon size={18} color={ACCENT_CRIMSON} />
          </View>
          <Text style={[styles.statValue, { color: colors.text }]}>
            {giroCount}
          </Text>
          <Text style={[styles.statLabel, { color: colors.mutedText }]}>
            Giri
          </Text>
        </View>
      </View>

      {/* Full-Width Crimson Pill Primary CTA */}
      <Pressable
        disabled={isBusy}
        onPress={
          hasWallPhoto
            ? handleOpenWallMapper
            : () => handleChangeWallPhoto(WALL_PRIMARY_ID)
        }
        accessibilityRole="button"
        accessibilityLabel={
          hasWallPhoto ? 'Mappa Prese del Muro' : 'Carica Foto Muro'
        }
        accessibilityState={{ disabled: isBusy }}
        style={({ pressed }) => [
          styles.primaryCtaButton,
          {
            backgroundColor: colors.accentCta,
            opacity: isBusy ? 0.55 : pressed ? 0.9 : 1,
            transform: [{ scale: pressed && !isBusy ? 0.985 : 1 }],
          },
        ]}
      >
        {hasWallPhoto ? (
          <MapHoldsIcon size={19} color="#FFFFFF" />
        ) : (
          <CameraIcon size={19} color="#FFFFFF" />
        )}
        <Text style={styles.primaryCtaText}>
          {hasWallPhoto ? 'Mappa Prese del Muro' : 'Carica Foto Muro'}
        </Text>
      </Pressable>

      {/* Busy Banner */}
      {isBusy ? (
        <View
          style={[
            styles.busyBanner,
            { backgroundColor: colors.card, borderColor: colors.border },
            isLight && styles.cardShadowLight,
          ]}
        >
          <ActivityIndicator size="small" color={colors.accentCta} />
          <Text style={[styles.busyText, { color: colors.text }]}>
            {busyLabel}
          </Text>
        </View>
      ) : null}

      {/* Cloud Condiviso Card */}
      <CloudSyncCard
        settings={cloudSettings}
        pendingCount={pendingSyncCount}
        disabled={isBusy}
        onSettingsUpdated={loadStats}
      />

      {/* Grouped Action Card: GESTIONE MURO */}
      <View style={styles.sectionBlock}>
        <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
          GESTIONE MURO
        </Text>
        <View
          style={[
            styles.groupCardWrapper,
            { backgroundColor: colors.card, borderColor: colors.border },
            isLight && styles.cardShadowLight,
          ]}
        >
          <View style={styles.groupCardInner}>
            <Pressable
              disabled={isBusy}
              onPress={() => handleChangeWallPhoto(WALL_PRIMARY_ID)}
              accessibilityRole="button"
              accessibilityLabel={
                hasWallPhoto ? 'Cambia Foto Muro Principale' : 'Carica Foto Muro'
              }
              accessibilityState={{ disabled: isBusy }}
              style={({ pressed }) => [
                styles.actionRow,
                {
                  backgroundColor:
                    pressed && !isBusy ? colors.surface : 'transparent',
                  opacity: isBusy ? 0.45 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.actionIconBadge,
                  { backgroundColor: `${ACCENT_SKY}1F` },
                ]}
              >
                <CameraIcon size={19} color={ACCENT_SKY} />
              </View>
              <View style={styles.actionTextColumn}>
                <Text style={[styles.actionTitle, { color: colors.text }]}>
                  {hasWallPhoto
                    ? 'Cambia Foto Muro Principale'
                    : 'Carica Foto Muro'}
                </Text>
                <Text
                  style={[styles.actionSubtitle, { color: colors.mutedText }]}
                >
                  Scegli dalla galleria o scatta con la fotocamera
                </Text>
              </View>
              <ChevronRightIcon size={18} color={colors.mutedText} />
            </Pressable>

            <View
              style={[styles.rowDivider, { backgroundColor: colors.divider }]}
            />

            <Pressable
              disabled={isBusy}
              onPress={() => handleChangeWallPhoto(WALL_LEFT_ID)}
              accessibilityRole="button"
              accessibilityLabel={
                hasLeftWall
                  ? 'Cambia Foto Muro Sinistro'
                  : 'Aggiungi Muro Sinistro'
              }
              accessibilityState={{ disabled: isBusy }}
              style={({ pressed }) => [
                styles.actionRow,
                {
                  backgroundColor:
                    pressed && !isBusy ? colors.surface : 'transparent',
                  opacity: isBusy ? 0.45 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.actionIconBadge,
                  { backgroundColor: `${ACCENT_ORANGE}1F` },
                ]}
              >
                <WallIcon size={19} color={ACCENT_ORANGE} />
              </View>
              <View style={styles.actionTextColumn}>
                <Text style={[styles.actionTitle, { color: colors.text }]}>
                  {hasLeftWall
                    ? 'Cambia Foto Muro Sinistro'
                    : 'Aggiungi Muro Sinistro'}
                </Text>
                <Text
                  style={[styles.actionSubtitle, { color: colors.mutedText }]}
                >
                  {hasLeftWall && leftWall
                    ? `${leftWall.imageWidth} × ${leftWall.imageHeight} px · Visibile in creazione e se usato`
                    : 'Pannello laterale affiancato a sinistra del muro principale'}
                </Text>
              </View>
              <ChevronRightIcon size={18} color={colors.mutedText} />
            </Pressable>

            {hasLeftWall ? (
              <>
                <View
                  style={[
                    styles.rowDivider,
                    { backgroundColor: colors.divider },
                  ]}
                />
                <Pressable
                  disabled={isBusy}
                  onPress={handleRemoveLeftWall}
                  accessibilityRole="button"
                  accessibilityLabel="Rimuovi Muro Sinistro"
                  accessibilityState={{ disabled: isBusy }}
                  style={({ pressed }) => [
                    styles.actionRow,
                    {
                      backgroundColor:
                        pressed && !isBusy ? colors.surface : 'transparent',
                      opacity: isBusy ? 0.45 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.actionIconBadge,
                      { backgroundColor: dangerTint },
                    ]}
                  >
                    <TrashIcon size={19} color={colors.danger} />
                  </View>
                  <View style={styles.actionTextColumn}>
                    <Text style={[styles.actionTitle, { color: colors.danger }]}>
                      Rimuovi Muro Sinistro
                    </Text>
                    <Text
                      style={[
                        styles.actionSubtitle,
                        { color: colors.mutedText },
                      ]}
                    >
                      Elimina solo il pannello laterale sinistro
                    </Text>
                  </View>
                  <ChevronRightIcon size={18} color={colors.mutedText} />
                </Pressable>
              </>
            ) : null}

            <View
              style={[styles.rowDivider, { backgroundColor: colors.divider }]}
            />

            <Pressable
              disabled={isBusy}
              onPress={() => handleChangeWallPhoto(WALL_SECONDARY_ID)}
              accessibilityRole="button"
              accessibilityLabel={
                hasSecondaryWall
                  ? 'Cambia Foto Muro Secondario'
                  : 'Aggiungi Muro Secondario'
              }
              accessibilityState={{ disabled: isBusy }}
              style={({ pressed }) => [
                styles.actionRow,
                {
                  backgroundColor:
                    pressed && !isBusy ? colors.surface : 'transparent',
                  opacity: isBusy ? 0.45 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.actionIconBadge,
                  { backgroundColor: `${ACCENT_ORANGE}1F` },
                ]}
              >
                <WallIcon size={19} color={ACCENT_ORANGE} />
              </View>
              <View style={styles.actionTextColumn}>
                <Text style={[styles.actionTitle, { color: colors.text }]}>
                  {hasSecondaryWall
                    ? 'Cambia Foto Muro Secondario'
                    : 'Aggiungi Muro Secondario'}
                </Text>
                <Text
                  style={[styles.actionSubtitle, { color: colors.mutedText }]}
                >
                  {hasSecondaryWall && secondaryWall
                    ? `${secondaryWall.imageWidth} × ${secondaryWall.imageHeight} px · Visibile in creazione e se usato`
                    : 'Pannello laterale affiancato a destra del muro principale'}
                </Text>
              </View>
              <ChevronRightIcon size={18} color={colors.mutedText} />
            </Pressable>

            {hasSecondaryWall ? (
              <>
                <View
                  style={[
                    styles.rowDivider,
                    { backgroundColor: colors.divider },
                  ]}
                />
                <Pressable
                  disabled={isBusy}
                  onPress={handleRemoveSecondaryWall}
                  accessibilityRole="button"
                  accessibilityLabel="Rimuovi Muro Secondario"
                  accessibilityState={{ disabled: isBusy }}
                  style={({ pressed }) => [
                    styles.actionRow,
                    {
                      backgroundColor:
                        pressed && !isBusy ? colors.surface : 'transparent',
                      opacity: isBusy ? 0.45 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.actionIconBadge,
                      { backgroundColor: dangerTint },
                    ]}
                  >
                    <TrashIcon size={19} color={colors.danger} />
                  </View>
                  <View style={styles.actionTextColumn}>
                    <Text style={[styles.actionTitle, { color: colors.danger }]}>
                      Rimuovi Muro Secondario
                    </Text>
                    <Text
                      style={[
                        styles.actionSubtitle,
                        { color: colors.mutedText },
                      ]}
                    >
                      Elimina solo il pannello laterale destro
                    </Text>
                  </View>
                  <ChevronRightIcon size={18} color={colors.mutedText} />
                </Pressable>
              </>
            ) : null}
          </View>
        </View>
      </View>

      {/* Grouped Action Card: BACKUP OFFLINE */}
      <View style={styles.sectionBlock}>
        <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
          BACKUP OFFLINE
        </Text>
        <View
          style={[
            styles.groupCardWrapper,
            { backgroundColor: colors.card, borderColor: colors.border },
            isLight && styles.cardShadowLight,
          ]}
        >
          <View style={styles.groupCardInner}>
            <Pressable
              disabled={isBusy}
              onPress={() => {
                void handleExportBackup();
              }}
              accessibilityRole="button"
              accessibilityLabel="Esporta Backup Completo (.json)"
              accessibilityState={{ disabled: isBusy }}
              style={({ pressed }) => [
                styles.actionRow,
                {
                  backgroundColor:
                    pressed && !isBusy ? colors.surface : 'transparent',
                  opacity: isBusy ? 0.45 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.actionIconBadge,
                  { backgroundColor: `${ACCENT_EMERALD}1F` },
                ]}
              >
                <UploadIcon size={19} color={ACCENT_EMERALD} />
              </View>
              <View style={styles.actionTextColumn}>
                <Text style={[styles.actionTitle, { color: colors.text }]}>
                  Esporta Backup Completo (.json)
                </Text>
                <Text
                  style={[styles.actionSubtitle, { color: colors.mutedText }]}
                >
                  Include foto muro, prese mappate, boulder e giri
                </Text>
              </View>
              <ChevronRightIcon size={18} color={colors.mutedText} />
            </Pressable>

            <View
              style={[styles.rowDivider, { backgroundColor: colors.divider }]}
            />

            <Pressable
              disabled={isBusy}
              onPress={handleImportBackup}
              accessibilityRole="button"
              accessibilityLabel="Importa Backup (.json)"
              accessibilityState={{ disabled: isBusy }}
              style={({ pressed }) => [
                styles.actionRow,
                {
                  backgroundColor:
                    pressed && !isBusy ? colors.surface : 'transparent',
                  opacity: isBusy ? 0.45 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.actionIconBadge,
                  { backgroundColor: `${ACCENT_SKY}1F` },
                ]}
              >
                <DownloadIcon size={19} color={ACCENT_SKY} />
              </View>
              <View style={styles.actionTextColumn}>
                <Text style={[styles.actionTitle, { color: colors.text }]}>
                  Importa Backup (.json)
                </Text>
                <Text
                  style={[styles.actionSubtitle, { color: colors.mutedText }]}
                >
                  Ripristina un file di backup esportato in precedenza
                </Text>
              </View>
              <ChevronRightIcon size={18} color={colors.mutedText} />
            </Pressable>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 36,
    gap: 16,
  },
  cardShadowLight: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  heroCardWrapper: {
    borderRadius: 18,
    borderWidth: 1,
  },
  heroCardInner: {
    borderRadius: 17,
    overflow: 'hidden',
  },
  previewMediaContainer: {
    width: '100%',
    height: 220,
    backgroundColor: '#0F1218',
    position: 'relative',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  overlayBadgeRow: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  overlayResolutionPill: {
    backgroundColor: 'rgba(15, 18, 24, 0.78)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  overlaySecondaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15, 18, 24, 0.78)',
    borderColor: 'rgba(16, 185, 129, 0.45)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  overlayStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  overlayPillText: {
    color: '#F8FAFC',
    fontSize: 11,
    fontWeight: '700',
  },
  previewLoadingContainer: {
    height: 220,
    backgroundColor: '#0F1218',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewEmptyContainer: {
    height: 220,
    paddingHorizontal: 28,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyPreviewTitle: {
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptyPreviewSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  previewFooter: {
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  wallName: {
    fontSize: 16,
    fontWeight: '800',
    flexShrink: 1,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusPillActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderColor: 'rgba(16, 185, 129, 0.32)',
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  statCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 6,
  },
  statIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  primaryCtaButton: {
    height: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 20,
  },
  primaryCtaText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  busyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  busyText: {
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  sectionBlock: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginLeft: 4,
  },
  groupCardWrapper: {
    borderRadius: 16,
    borderWidth: 1,
  },
  groupCardInner: {
    borderRadius: 15,
    overflow: 'hidden',
  },
  actionRow: {
    minHeight: 60,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  actionIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionTextColumn: {
    flex: 1,
    gap: 2,
  },
  actionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  actionSubtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 64,
  },
});
