import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from 'expo-router/react-navigation';
import Stack from 'expo-router/stack';
import * as ScreenOrientation from 'expo-screen-orientation';
import { syncWithCloud } from '@/cloud/sync-service';
import { initDatabase } from '@/db/database';
import { useThemeColors } from '@/theme';

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  Alert.alert = (title, message, buttons) => {
    const fullText = [title, message].filter(Boolean).join('\n\n');
    if (!buttons || buttons.length === 0) {
      window.alert(fullText);
      return;
    }
    if (buttons.length === 1) {
      window.alert(fullText);
      buttons[0]?.onPress?.();
      return;
    }
    const nonCancel = buttons.filter((b) => b.style !== 'cancel');
    if (nonCancel.length === 1) {
      if (window.confirm(fullText)) {
        nonCancel[0]?.onPress?.();
      } else {
        buttons.find((b) => b.style === 'cancel')?.onPress?.();
      }
      return;
    }
    const menuText =
      fullText +
      '\n\n' +
      nonCancel.map((b, idx) => `${idx + 1}. ${b.text ?? ''}`).join('\n');
    const answer = window.prompt(menuText, '1');
    if (answer === null) {
      buttons.find((b) => b.style === 'cancel')?.onPress?.();
      return;
    }
    const picked = nonCancel[Number.parseInt(answer.trim(), 10) - 1];
    picked?.onPress?.();
  };
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const colors = useThemeColors();
  const [dbReady, setDbReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);

  const bootDatabase = useCallback(() => {
    setDbError(null);
    setDbReady(false);
    initDatabase()
      .then(() => {
        setDbReady(true);
        void syncWithCloud(false);
      })
      .catch((error) => {
        const message =
          error instanceof Error
            ? error.message
            : 'Errore di inizializzazione del database.';
        setDbError(message);
      });
  }, []);

  useEffect(() => {
    bootDatabase();
    void ScreenOrientation.lockAsync(
      ScreenOrientation.OrientationLock.PORTRAIT_UP
    ).catch(() => {});
  }, [bootDatabase]);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
          {!dbReady ? (
            <View
              style={[styles.gateContainer, { backgroundColor: colors.background }]}
            >
              {dbError ? (
                <>
                  <Text style={[styles.gateTitle, { color: colors.text }]}>
                    Impossibile aprire il database
                  </Text>
                  <Text style={[styles.gateSubtitle, { color: colors.mutedText }]}>
                    {dbError}
                  </Text>
                  <Pressable
                    onPress={bootDatabase}
                    style={[styles.retryButton, { backgroundColor: colors.primary }]}
                  >
                    <Text style={styles.retryButtonText}>Riprova</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <ActivityIndicator size="large" color={colors.primary} />
                  <Text style={[styles.gateSubtitle, { color: colors.mutedText }]}>
                    Caricamento Aiking...
                  </Text>
                </>
              )}
            </View>
          ) : (
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="collection" options={{ headerShown: false }} />
              <Stack.Screen name="lists" options={{ headerShown: false }} />
              <Stack.Screen name="list-detail" options={{ headerShown: false }} />
              <Stack.Screen
                name="wall-mapper"
                options={{
                  presentation: 'fullScreenModal',
                  headerShown: false,
                  gestureEnabled: false,
                }}
              />
              <Stack.Screen
                name="route-editor"
                options={{
                  presentation: 'fullScreenModal',
                  headerShown: false,
                  gestureEnabled: false,
                }}
              />
              <Stack.Screen
                name="route-viewer"
                options={{
                  presentation: 'fullScreenModal',
                  headerShown: false,
                  gestureEnabled: false,
                }}
              />
            </Stack>
          )}
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  gateContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  gateTitle: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  gateSubtitle: {
    fontSize: 14,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
