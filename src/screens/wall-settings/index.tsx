import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { WALL_PRIMARY_ID, WALL_SECONDARY_ID } from '@/constants';
import {
  deleteSecondaryWall,
  exportFullBackupJson,
  getWalls,
  importFullBackupJson,
  listHolds,
  listRoutes,
  saveWallPhoto,
} from '@/db/repository';
import { shareJsonFile } from '@/screens/shared/file-share';
import { useThemeColors } from '@/theme';
import type { Wall } from '@/types/climbing';

export function WallSettingsScreen() {
  const colors = useThemeColors();
  const router = useRouter();

  const [wall, setWall] = useState<Wall | null>(null);
  const [secondaryWall, setSecondaryWall] = useState<Wall | null>(null);
  const [holdCount, setHoldCount] = useState(0);
  const [boulderCount, setBoulderCount] = useState(0);
  const [giroCount, setGiroCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    try {
      const [{ primary, secondary }, holds, boulders, giri] = await Promise.all([
        getWalls(),
        listHolds(),
        listRoutes('boulder'),
        listRoutes('giro'),
      ]);
      setWall(primary);
      setSecondaryWall(secondary);
      setHoldCount(holds.length);
      setBoulderCount(boulders.length);
      setGiroCount(giri.length);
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
        if (targetWallId === WALL_SECONDARY_ID) {
          setSecondaryWall(saved);
        } else {
          setWall(saved);
        }
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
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

  const handleChangeWallPhoto = useCallback(
    (targetWallId: number = WALL_PRIMARY_ID) => {
      const title =
        targetWallId === WALL_SECONDARY_ID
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
    [pickFromCamera, pickFromGallery]
  );

  const handleRemoveSecondaryWall = useCallback(() => {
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
  }, [loadStats]);

  const handleOpenWallMapper = useCallback(() => {
    if (!wall || !wall.imageUri) {
      Alert.alert(
        'Foto muro mancante',
        'Carica prima una foto del muro per poter mappare le prese.'
      );
      return;
    }
    router.push('/wall-mapper');
  }, [router, wall]);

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
      const pickedFile = new File(result.assets[0].uri);
      const jsonString = await pickedFile.text();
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
  const isBusy = busyLabel !== null;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
    >
      <View
        style={[
          styles.previewCard,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        {loading ? (
          <View style={styles.previewPlaceholder}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : hasWallPhoto && wall ? (
          <Image
            source={{ uri: wall.imageUri }}
            style={styles.previewImage}
            contentFit="contain"
            transition={150}
          />
        ) : (
          <View style={styles.previewPlaceholder}>
            <Text style={[styles.emptyPreviewTitle, { color: colors.text }]}>
              Nessuna foto del muro
            </Text>
            <Text style={[styles.emptyPreviewSubtitle, { color: colors.mutedText }]}>
              Carica una foto frontale del pannello dalla galleria o scattala ora.
            </Text>
          </View>
        )}

        {wall ? (
          <View style={[styles.previewFooter, { borderTopColor: colors.border }]}>
            <Text style={[styles.wallName, { color: colors.text }]}>
              {wall.name}
            </Text>
            {hasWallPhoto ? (
              <Text style={[styles.wallDimensions, { color: colors.mutedText }]}>
                {wall.imageWidth} × {wall.imageHeight} px
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={styles.statsRow}>
        <View
          style={[
            styles.statCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.statValue, { color: colors.text }]}>{holdCount}</Text>
          <Text style={[styles.statLabel, { color: colors.mutedText }]}>
            Prese mappate
          </Text>
        </View>
        <View
          style={[
            styles.statCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.statValue, { color: colors.text }]}>
            {boulderCount}
          </Text>
          <Text style={[styles.statLabel, { color: colors.mutedText }]}>Boulder</Text>
        </View>
        <View
          style={[
            styles.statCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.statValue, { color: colors.text }]}>{giroCount}</Text>
          <Text style={[styles.statLabel, { color: colors.mutedText }]}>Giri</Text>
        </View>
      </View>

      {isBusy ? (
        <View
          style={[
            styles.busyBanner,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={[styles.busyText, { color: colors.text }]}>{busyLabel}</Text>
        </View>
      ) : null}

      <View style={styles.actionsSection}>
        <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
          GESTIONE MURO
        </Text>

        <Pressable
          disabled={isBusy}
          onPress={() => handleChangeWallPhoto(WALL_PRIMARY_ID)}
          style={({ pressed }) => [
            styles.primaryActionButton,
            {
              backgroundColor: colors.primary,
              opacity: isBusy ? 0.5 : pressed ? 0.88 : 1,
            },
          ]}
        >
          <Text style={styles.primaryActionTitle}>
            {hasWallPhoto ? 'Cambia Foto Muro Principale' : 'Carica Foto Muro'}
          </Text>
          <Text style={styles.primaryActionSubtitle}>
            Scegli dalla galleria o scatta con la fotocamera
          </Text>
        </Pressable>

        <Pressable
          disabled={isBusy}
          onPress={() => handleChangeWallPhoto(WALL_SECONDARY_ID)}
          style={({ pressed }) => [
            styles.actionButton,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              opacity: isBusy ? 0.45 : pressed ? 0.8 : 1,
            },
          ]}
        >
          <Text style={[styles.actionTitle, { color: colors.text }]}>
            {secondaryWall?.imageUri
              ? 'Cambia Foto Muro Secondario (a destra)'
              : 'Aggiungi Muro Secondario (a destra)'}
          </Text>
          <Text style={[styles.actionSubtitle, { color: colors.mutedText }]}>
            {secondaryWall?.imageUri
              ? `${secondaryWall.imageWidth} × ${secondaryWall.imageHeight} px · Visibile in creazione e se usato`
              : 'Pannello laterale affiancato a destra del muro principale'}
          </Text>
        </Pressable>

        {secondaryWall?.imageUri ? (
          <Pressable
            disabled={isBusy}
            onPress={handleRemoveSecondaryWall}
            style={({ pressed }) => [
              styles.actionButton,
              {
                backgroundColor: colors.card,
                borderColor: colors.danger,
                opacity: isBusy ? 0.45 : pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={[styles.actionTitle, { color: colors.danger }]}>
              Rimuovi Muro Secondario
            </Text>
            <Text style={[styles.actionSubtitle, { color: colors.mutedText }]}>
              Elimina solo il pannello laterale destro
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          disabled={isBusy || !hasWallPhoto}
          onPress={handleOpenWallMapper}
          style={({ pressed }) => [
            styles.actionButton,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              opacity: isBusy || !hasWallPhoto ? 0.45 : pressed ? 0.8 : 1,
            },
          ]}
        >
          <Text style={[styles.actionTitle, { color: colors.text }]}>
            Mappa Prese del Muro
          </Text>
          <Text style={[styles.actionSubtitle, { color: colors.mutedText }]}>
            {hasWallPhoto
              ? 'Segna cerchi o contorni lasso riutilizzabili su tutti i blocchi'
              : 'Disponibile dopo aver caricato una foto del muro'}
          </Text>
        </Pressable>
      </View>

      <View style={styles.actionsSection}>
        <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
          BACKUP OFFLINE
        </Text>

        <Pressable
          disabled={isBusy}
          onPress={() => {
            void handleExportBackup();
          }}
          style={({ pressed }) => [
            styles.actionButton,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              opacity: isBusy ? 0.5 : pressed ? 0.8 : 1,
            },
          ]}
        >
          <Text style={[styles.actionTitle, { color: colors.text }]}>
            Esporta Backup Completo (.json)
          </Text>
          <Text style={[styles.actionSubtitle, { color: colors.mutedText }]}>
            Include foto muro, prese mappate, boulder e giri
          </Text>
        </Pressable>

        <Pressable
          disabled={isBusy}
          onPress={handleImportBackup}
          style={({ pressed }) => [
            styles.actionButton,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              opacity: isBusy ? 0.5 : pressed ? 0.8 : 1,
            },
          ]}
        >
          <Text style={[styles.actionTitle, { color: colors.text }]}>
            Importa Backup (.json)
          </Text>
          <Text style={[styles.actionSubtitle, { color: colors.mutedText }]}>
            Ripristina un file di backup esportato in precedenza
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 36,
    gap: 16,
  },
  previewCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  previewImage: {
    width: '100%',
    height: 240,
    backgroundColor: '#000000',
  },
  previewPlaceholder: {
    height: 200,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  emptyPreviewTitle: {
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyPreviewSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  previewFooter: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  wallName: {
    fontSize: 15,
    fontWeight: '700',
  },
  wallDimensions: {
    fontSize: 12,
    fontWeight: '500',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  statCard: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 2,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '800',
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  busyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  busyText: {
    fontSize: 14,
    fontWeight: '600',
  },
  actionsSection: {
    gap: 10,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginLeft: 2,
  },
  primaryActionButton: {
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 3,
  },
  primaryActionTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  primaryActionSubtitle: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 13,
  },
  actionButton: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 3,
  },
  actionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  actionSubtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
});
