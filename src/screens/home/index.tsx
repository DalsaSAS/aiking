import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { type Href, useFocusEffect, useRouter } from 'expo-router';
import { isCloudConfigured } from '@/cloud/config';
import { CLOUD_ROLE_LABELS } from '@/cloud/permissions';
import {
  deleteCloudUser,
  loginCloudAccount,
  logoutCloudAccount,
  registerCloudAccount,
  renameCloudUser,
  resetCloudUserPassword,
  setCloudUserRole,
  syncWithCloud,
} from '@/cloud/sync-service';
import { IntervalTimerCard } from '@/components/interval-timer-card';
import {
  getCloudSettings,
  listAllRoutes,
  listCloudMembers,
  listRouteLists,
} from '@/db/repository';
import {
  LikedDoodleIcon,
  ListsDoodleIcon,
  MyClimbsDoodleIcon,
  SentDoodleIcon,
} from '@/screens/shared/home-doodle-icons';
import {
  CloseIcon,
  EditIcon,
  LockIcon,
  MoreDotsIcon,
  TimerIcon,
  TrashIcon,
  UsersIcon,
} from '@/screens/shared/icons';
import { useThemeColors } from '@/theme';
import type {
  CloudMember,
  CloudSettings,
  Route,
  RouteList,
} from '@/types/climbing';
import { isRouteCreatedBySetter } from '@/utils/route-filters';

const ACCENT_CRIMSON = '#EC1C3E';
const ACCENT_SKY = '#0EA5E9';
const ACCENT_EMERALD = '#10B981';

const ITALIAN_SHORT_MONTHS = [
  'gen',
  'feb',
  'mar',
  'apr',
  'mag',
  'giu',
  'lug',
  'ago',
  'set',
  'ott',
  'nov',
  'dic',
] as const;

type AuthMode = 'login' | 'register';
type HomeBottomView = 'timer' | 'users';

function formatPlural(
  count: number,
  singular: string,
  plural: string
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function getMemberInitials(displayName: string): string {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    return '?';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatRelativeLastSeen(isoDate: string): {
  label: string;
  isOnline: boolean;
} {
  const parsedMs = Date.parse(isoDate);
  if (Number.isNaN(parsedMs)) {
    return { label: 'Registrato', isOnline: false };
  }

  const diffMs = Math.max(0, Date.now() - parsedMs);
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 2) {
    return { label: 'Attivo ora', isOnline: true };
  }
  if (diffMins < 60) {
    return { label: `${diffMins} min fa`, isOnline: diffMins <= 5 };
  }

  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) {
    return {
      label: `${diffHours} ${diffHours === 1 ? 'ora' : 'ore'} fa`,
      isOnline: false,
    };
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return {
      label: `${diffDays} ${diffDays === 1 ? 'giorno' : 'giorni'} fa`,
      isOnline: false,
    };
  }

  const date = new Date(parsedMs);
  const day = date.getDate();
  const month = ITALIAN_SHORT_MONTHS[date.getMonth()];
  return { label: `${day} ${month}`, isOnline: false };
}

interface HomeTileProps {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  isLight: boolean;
  borderColor: string;
  onPress: () => void;
}

function HomeTile({
  title,
  subtitle,
  icon,
  isLight,
  borderColor,
  onPress,
}: HomeTileProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}`}
      style={({ pressed }) => [
        styles.tileShadowWrapper,
        isLight
          ? styles.tileShadowLight
          : { borderColor, borderWidth: 1 },
        pressed && styles.tilePressed,
      ]}
    >
      <View style={styles.tileInner}>
        <View style={styles.tileIconBlock}>{icon}</View>
        <View
          style={[
            styles.tileBody,
            { backgroundColor: isLight ? '#1D222B' : '#161D2A' },
          ]}
        >
          <Text
            style={styles.tileTitle}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.84}
          >
            {title}
          </Text>
          <Text style={styles.tileSubtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

export function HomeScreen() {
  const colors = useThemeColors();
  const isLight = colors.scheme === 'light';
  const router = useRouter();
  const cloudConfigured = isCloudConfigured();

  const [routes, setRoutes] = useState<Route[]>([]);
  const [routeLists, setRouteLists] = useState<RouteList[]>([]);
  const [members, setMembers] = useState<CloudMember[]>([]);
  const [cloudSettings, setCloudSettings] = useState<CloudSettings | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [authUsername, setAuthUsername] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [logoutBusy, setLogoutBusy] = useState(false);

  const [homeBottomView, setHomeBottomView] = useState<HomeBottomView>('timer');
  const [managedMember, setManagedMember] = useState<CloudMember | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [resetPasswordOpen, setResetPasswordOpen] = useState(false);
  const [resetPasswordDraft, setResetPasswordDraft] = useState('');
  const [adminActionBusy, setAdminActionBusy] = useState(false);
  const [adminActionError, setAdminActionError] = useState<string | null>(null);
  const [adminFeedback, setAdminFeedback] = useState<string | null>(null);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    }
    try {
      if (isRefresh && isCloudConfigured()) {
        await syncWithCloud(false);
      }
      const [allRoutes, lists, cloudMembers, settings] = await Promise.all([
        listAllRoutes(),
        listRouteLists(),
        listCloudMembers(),
        getCloudSettings(),
      ]);
      setRoutes(allRoutes);
      setRouteLists(lists);
      setMembers(cloudMembers);
      setCloudSettings(settings);
    } catch (error) {
      console.error('Errore caricamento Home:', error);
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

  useEffect(() => {
    if (!adminFeedback) {
      return;
    }
    const timer = setTimeout(() => {
      setAdminFeedback(null);
    }, 4500);
    return () => clearTimeout(timer);
  }, [adminFeedback]);

  const counts = useMemo(() => {
    let favorites = 0;
    let completed = 0;
    let mine = 0;
    const activeSetterName =
      cloudSettings?.username?.trim() || cloudSettings?.defaultSetterName;
    for (const route of routes) {
      if (route.isFavorite) {
        favorites += 1;
      }
      if (route.isCompleted) {
        completed += 1;
      }
      if (isRouteCreatedBySetter(route, activeSetterName)) {
        mine += 1;
      }
    }
    return {
      favorites,
      completed,
      lists: routeLists.length,
      mine,
    };
  }, [cloudSettings, routeLists.length, routes]);

  const sortedMembers = useMemo(() => {
    const deduped = new Map<string, CloudMember>();
    for (const member of members) {
      const key = (member.userId ?? member.deviceId).trim();
      if (!key) {
        continue;
      }
      const existing = deduped.get(key);
      if (!existing) {
        deduped.set(key, member);
        continue;
      }
      const existingMs = Date.parse(existing.lastSeenAt);
      const nextMs = Date.parse(member.lastSeenAt);
      if (
        !Number.isNaN(nextMs) &&
        (Number.isNaN(existingMs) || nextMs > existingMs)
      ) {
        deduped.set(key, member);
      }
    }
    return Array.from(deduped.values()).sort((a, b) => {
      const timeA = Date.parse(a.lastSeenAt);
      const timeB = Date.parse(b.lastSeenAt);
      if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeA !== timeB) {
        return timeB - timeA;
      }
      return a.displayName.localeCompare(b.displayName, 'it');
    });
  }, [members]);

  const isViewer = (cloudSettings?.role ?? 'viewer') === 'viewer';
  const isAdmin = cloudConfigured && cloudSettings?.role === 'admin';
  const accountDisplayName =
    cloudSettings?.username?.trim() ||
    cloudSettings?.defaultSetterName?.trim() ||
    (cloudSettings?.role === 'admin' ? 'Admin' : 'Amico');

  useEffect(() => {
    if (!isAdmin && homeBottomView !== 'timer') {
      setHomeBottomView('timer');
    }
  }, [homeBottomView, isAdmin]);

  const handleOpenCollection = useCallback(
    (mode: 'favorites' | 'completed' | 'mine') => {
      void Haptics.selectionAsync();
      router.push(`/collection?mode=${mode}` as Href);
    },
    [router]
  );

  const handleOpenLists = useCallback(() => {
    void Haptics.selectionAsync();
    router.push('/lists' as Href);
  }, [router]);

  const handleSwitchAuthMode = useCallback(
    (nextMode: AuthMode) => {
      if (authBusy || authMode === nextMode) {
        return;
      }
      void Haptics.selectionAsync();
      setAuthMode(nextMode);
      setAuthError(null);
      setAuthConfirmPassword('');
    },
    [authBusy, authMode]
  );

  const handleSubmitAuth = useCallback(async () => {
    if (authBusy) {
      return;
    }
    const trimmedName = authUsername.trim();
    if (trimmedName.length < 2 || trimmedName.length > 30) {
      setAuthError('Il nome utente deve avere tra 2 e 30 caratteri.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    if (trimmedName.includes(',')) {
      setAuthError('Il nome utente non può contenere virgole.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    if (authPassword.length < 4) {
      setAuthError('La password deve avere almeno 4 caratteri.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    if (authMode === 'register' && authPassword !== authConfirmPassword) {
      setAuthError('Le password non coincidono.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    setAuthBusy(true);
    setAuthError(null);
    try {
      if (authMode === 'register') {
        await registerCloudAccount(trimmedName, authPassword);
      } else {
        await loginCloudAccount(trimmedName, authPassword);
      }
      setAuthPassword('');
      setAuthConfirmPassword('');
      setAuthError(null);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await loadData(false);
    } catch (error) {
      const fallback =
        authMode === 'register'
          ? 'Impossibile completare la registrazione. Il nome utente potrebbe essere già in uso.'
          : 'Credenziali non valide o errore di connessione. Riprova.';
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : fallback;
      setAuthError(message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setAuthBusy(false);
    }
  }, [
    authBusy,
    authConfirmPassword,
    authMode,
    authPassword,
    authUsername,
    loadData,
  ]);

  const performLogout = useCallback(async () => {
    if (logoutBusy) {
      return;
    }
    setLogoutBusy(true);
    try {
      await logoutCloudAccount();
      setAuthPassword('');
      setAuthConfirmPassword('');
      setAuthError(null);
      await Haptics.selectionAsync();
      await loadData(false);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Impossibile uscire dall’account.';
      Alert.alert('Errore', message);
    } finally {
      setLogoutBusy(false);
    }
  }, [loadData, logoutBusy]);

  const handleRequestLogout = useCallback(() => {
    if (logoutBusy) {
      return;
    }
    const message = 'Vuoi uscire dal tuo account su questo dispositivo?';
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || window.confirm(message)) {
        void performLogout();
      }
      return;
    }
    Alert.alert('Esci dall’account', message, [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Esci',
        style: 'destructive',
        onPress: () => {
          void performLogout();
        },
      },
    ]);
  }, [logoutBusy, performLogout]);

  const handleOpenMemberModal = useCallback((member: CloudMember) => {
    void Haptics.selectionAsync();
    setManagedMember(member);
    setRenameOpen(false);
    setRenameDraft(member.displayName ?? '');
    setResetPasswordOpen(false);
    setResetPasswordDraft('');
    setAdminActionError(null);
  }, []);

  const handleCloseMemberModal = useCallback(() => {
    if (adminActionBusy) {
      return;
    }
    setManagedMember(null);
    setRenameOpen(false);
    setRenameDraft('');
    setResetPasswordOpen(false);
    setResetPasswordDraft('');
    setAdminActionError(null);
  }, [adminActionBusy]);

  const handleSaveRenameMember = useCallback(async () => {
    if (!managedMember || adminActionBusy) {
      return;
    }
    const targetId = managedMember.userId ?? managedMember.deviceId;
    if (!targetId) {
      setAdminActionError('ID utente non disponibile.');
      return;
    }
    const trimmedName = renameDraft.trim();
    const currentName = (managedMember.displayName ?? '').trim();
    if (trimmedName.length < 2 || trimmedName.length > 30) {
      setAdminActionError('Il nome utente deve avere tra 2 e 30 caratteri.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    if (trimmedName.includes(',')) {
      setAdminActionError('Il nome utente non può contenere virgole.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    if (trimmedName === currentName) {
      setAdminActionError('Inserisci un nome utente diverso da quello attuale.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    setAdminActionBusy(true);
    setAdminActionError(null);
    try {
      const result = await renameCloudUser(targetId, trimmedName);
      setManagedMember(null);
      setRenameOpen(false);
      setRenameDraft('');
      setResetPasswordOpen(false);
      setResetPasswordDraft('');
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await loadData(false);
      const updatedSuffix =
        result.updatedRoutes > 0
          ? ` (${formatPlural(result.updatedRoutes, 'tracciato aggiornato', 'tracciati aggiornati')})`
          : '';
      setAdminFeedback(`Nome aggiornato in "${result.username}"${updatedSuffix}.`);
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : 'Impossibile cambiare il nome utente.';
      setAdminActionError(message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setAdminActionBusy(false);
    }
  }, [adminActionBusy, loadData, managedMember, renameDraft]);

  const handleSaveResetPassword = useCallback(async () => {
    if (!managedMember || adminActionBusy) {
      return;
    }
    const targetId = managedMember.userId ?? managedMember.deviceId;
    if (!targetId) {
      setAdminActionError('ID utente non disponibile.');
      return;
    }
    if (resetPasswordDraft.length < 4) {
      setAdminActionError('La nuova password deve avere almeno 4 caratteri.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    setAdminActionBusy(true);
    setAdminActionError(null);
    try {
      await resetCloudUserPassword(targetId, resetPasswordDraft);
      const memberName = managedMember.displayName || 'utente';
      setManagedMember(null);
      setRenameOpen(false);
      setRenameDraft('');
      setResetPasswordOpen(false);
      setResetPasswordDraft('');
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await loadData(false);
      setAdminFeedback(`Password aggiornata per ${memberName}.`);
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : 'Impossibile reimpostare la password.';
      setAdminActionError(message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setAdminActionBusy(false);
    }
  }, [adminActionBusy, loadData, managedMember, resetPasswordDraft]);

  const handleToggleMemberRole = useCallback(async () => {
    if (!managedMember || adminActionBusy) {
      return;
    }
    const targetId = managedMember.userId ?? managedMember.deviceId;
    if (!targetId) {
      setAdminActionError('ID utente non disponibile.');
      return;
    }
    const nextRole = managedMember.role === 'admin' ? 'friend' : 'admin';

    setAdminActionBusy(true);
    setAdminActionError(null);
    try {
      await setCloudUserRole(targetId, nextRole);
      const memberName = managedMember.displayName || 'utente';
      setManagedMember(null);
      setRenameOpen(false);
      setRenameDraft('');
      setResetPasswordOpen(false);
      setResetPasswordDraft('');
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await loadData(false);
      setAdminFeedback(
        `${memberName} ora ha il ruolo ${nextRole === 'admin' ? 'Admin' : 'Amico'}.`
      );
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : 'Impossibile aggiornare il ruolo utente.';
      setAdminActionError(message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setAdminActionBusy(false);
    }
  }, [adminActionBusy, loadData, managedMember]);

  const performDeleteMember = useCallback(
    async (member: CloudMember) => {
      const targetId = member.userId ?? member.deviceId;
      if (!targetId || adminActionBusy) {
        return;
      }
      setAdminActionBusy(true);
      setAdminActionError(null);
      try {
        await deleteCloudUser(targetId);
        const memberName = member.displayName || 'utente';
        setManagedMember(null);
        setRenameOpen(false);
        setRenameDraft('');
        setResetPasswordOpen(false);
        setResetPasswordDraft('');
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        await loadData(false);
        setAdminFeedback(`Account "${memberName}" eliminato.`);
      } catch (error) {
        const message =
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : 'Impossibile eliminare l’account.';
        setAdminActionError(message);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      } finally {
        setAdminActionBusy(false);
      }
    },
    [adminActionBusy, loadData]
  );

  const handleRequestDeleteMember = useCallback(() => {
    if (!managedMember || adminActionBusy) {
      return;
    }
    const targetMember = managedMember;
    const memberName = targetMember.displayName || 'questo utente';
    const message = `Vuoi eliminare definitivamente l'account "${memberName}"? I tracciati già creati resteranno salvati.`;
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || window.confirm(message)) {
        void performDeleteMember(targetMember);
      }
      return;
    }
    Alert.alert('Elimina account', message, [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Elimina',
        style: 'destructive',
        onPress: () => {
          void performDeleteMember(targetMember);
        },
      },
    ]);
  }, [adminActionBusy, managedMember, performDeleteMember]);

  const handleManualRefresh = useCallback(() => {
    if (refreshing) {
      return;
    }
    void Haptics.selectionAsync();
    void loadData(true);
  }, [loadData, refreshing]);

  const accountRoleIsAdmin = cloudSettings?.role === 'admin';
  const accountAccentColor = accountRoleIsAdmin ? ACCENT_CRIMSON : ACCENT_SKY;
  const accountTintBg = accountRoleIsAdmin
    ? 'rgba(236, 28, 62, 0.13)'
    : 'rgba(14, 165, 233, 0.13)';
  const accountTintBorder = accountRoleIsAdmin
    ? 'rgba(236, 28, 62, 0.32)'
    : 'rgba(14, 165, 233, 0.32)';

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            void loadData(true);
          }}
          tintColor={colors.accentCta}
          colors={[colors.accentCta]}
        />
      }
    >
      {/* 2x2 Quick Access Grid */}
      <View style={styles.tilesGrid}>
        <View style={styles.tilesRow}>
          <HomeTile
            title="Preferiti"
            subtitle={formatPlural(counts.favorites, 'tracciato', 'tracciati')}
            icon={<LikedDoodleIcon size={36} />}
            isLight={isLight}
            borderColor={colors.border}
            onPress={() => handleOpenCollection('favorites')}
          />
          <HomeTile
            title="Chiusi"
            subtitle={formatPlural(counts.completed, 'tracciato', 'tracciati')}
            icon={<SentDoodleIcon size={36} />}
            isLight={isLight}
            borderColor={colors.border}
            onPress={() => handleOpenCollection('completed')}
          />
        </View>

        <View style={styles.tilesRow}>
          <HomeTile
            title="Liste"
            subtitle={formatPlural(counts.lists, 'lista', 'liste')}
            icon={<ListsDoodleIcon size={36} />}
            isLight={isLight}
            borderColor={colors.border}
            onPress={handleOpenLists}
          />
          <HomeTile
            title="Creati da me"
            subtitle={formatPlural(counts.mine, 'tracciato', 'tracciati')}
            icon={<MyClimbsDoodleIcon size={36} />}
            isLight={isLight}
            borderColor={colors.border}
            onPress={() => handleOpenCollection('mine')}
          />
        </View>
      </View>

      {/* Inline Accedi / Registrati Card when NOT logged in */}
      {!loading && isViewer && cloudConfigured ? (
        <View
          style={[
            styles.loginCard,
            { backgroundColor: colors.card, borderColor: colors.border },
            isLight && styles.cardShadowLight,
          ]}
        >
          <View style={styles.loginHeaderRow}>
            <View style={styles.loginIconBadge}>
              <LockIcon size={17} color={ACCENT_CRIMSON} />
            </View>
            <View style={styles.loginHeaderText}>
              <Text style={[styles.loginTitle, { color: colors.text }]}>
                {authMode === 'login' ? 'Accedi' : 'Crea account'}
              </Text>
              <Text
                style={[styles.loginSubtitle, { color: colors.mutedText }]}
              >
                {authMode === 'login'
                  ? 'Accedi per creare tracciati e sincronizzare chiusi e preferiti'
                  : 'Registrati per tracciare e salvare i tuoi progressi nel Cloud'}
              </Text>
            </View>
          </View>

          {/* 2-segment mode toggle */}
          <View
            style={[
              styles.authSegmentTrack,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {(
              [
                { key: 'login', label: 'Accedi' },
                { key: 'register', label: 'Registrati' },
              ] as const
            ).map((tab) => {
              const active = authMode === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  disabled={authBusy}
                  onPress={() => handleSwitchAuthMode(tab.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active, disabled: authBusy }}
                  style={({ pressed }) => [
                    styles.authSegmentButton,
                    active && { backgroundColor: colors.accentCta },
                    pressed && !active && { opacity: 0.72 },
                  ]}
                >
                  <Text
                    style={[
                      styles.authSegmentText,
                      { color: active ? '#FFFFFF' : colors.mutedText },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.loginFieldGroup}>
            <Text style={[styles.loginFieldLabel, { color: colors.text }]}>
              Nome utente
            </Text>
            <TextInput
              value={authUsername}
              onChangeText={(text) => {
                setAuthUsername(text);
                if (authError) setAuthError(null);
              }}
              placeholder="Es. Lorenzo"
              placeholderTextColor={colors.mutedText}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={30}
              editable={!authBusy}
              style={[
                styles.loginInput,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
            {authMode === 'register' ? (
              <Text
                style={[styles.loginHelperText, { color: colors.mutedText }]}
              >
                Unico nel gruppo — sarà anche il tuo nome tracciatore.
              </Text>
            ) : null}
          </View>

          <View style={styles.loginFieldGroup}>
            <Text style={[styles.loginFieldLabel, { color: colors.text }]}>
              Password
            </Text>
            <TextInput
              value={authPassword}
              onChangeText={(text) => {
                setAuthPassword(text);
                if (authError) setAuthError(null);
              }}
              placeholder={
                authMode === 'register'
                  ? 'Almeno 4 caratteri'
                  : 'Inserisci password'
              }
              placeholderTextColor={colors.mutedText}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={64}
              editable={!authBusy}
              onSubmitEditing={
                authMode === 'login'
                  ? () => {
                      void handleSubmitAuth();
                    }
                  : undefined
              }
              style={[
                styles.loginInput,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
            {authMode === 'register' ? (
              <Text
                style={[styles.loginHelperText, { color: colors.mutedText }]}
              >
                Minimo 4 caratteri.
              </Text>
            ) : null}
          </View>

          {authMode === 'register' ? (
            <View style={styles.loginFieldGroup}>
              <Text style={[styles.loginFieldLabel, { color: colors.text }]}>
                Conferma password
              </Text>
              <TextInput
                value={authConfirmPassword}
                onChangeText={(text) => {
                  setAuthConfirmPassword(text);
                  if (authError) setAuthError(null);
                }}
                placeholder="Ripeti la password"
                placeholderTextColor={colors.mutedText}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={64}
                editable={!authBusy}
                onSubmitEditing={() => {
                  void handleSubmitAuth();
                }}
                style={[
                  styles.loginInput,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
              />
            </View>
          ) : null}

          {authError ? (
            <Text style={[styles.loginErrorText, { color: colors.danger }]}>
              {authError}
            </Text>
          ) : null}

          <Pressable
            disabled={authBusy}
            onPress={() => {
              void handleSubmitAuth();
            }}
            accessibilityRole="button"
            accessibilityLabel={authMode === 'login' ? 'Accedi' : 'Registrati'}
            accessibilityState={{ disabled: authBusy }}
            style={({ pressed }) => [
              styles.loginSubmitButton,
              {
                backgroundColor: colors.accentCta,
                opacity: authBusy ? 0.6 : pressed ? 0.88 : 1,
              },
            ]}
          >
            {authBusy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.loginSubmitButtonText}>
                {authMode === 'login' ? 'Accedi' : 'Registrati'}
              </Text>
            )}
          </Pressable>
        </View>
      ) : null}

      {/* Compact Account Bar when logged IN */}
      {!loading && !isViewer && cloudConfigured ? (
        <View
          style={[
            styles.accountCard,
            { backgroundColor: colors.card, borderColor: colors.border },
            isLight && styles.cardShadowLight,
          ]}
        >
          <View
            style={[
              styles.memberAvatar,
              {
                backgroundColor: accountTintBg,
                borderColor: accountTintBorder,
              },
            ]}
          >
            <Text
              style={[styles.memberAvatarText, { color: accountAccentColor }]}
            >
              {getMemberInitials(accountDisplayName)}
            </Text>
          </View>

          <View style={styles.accountInfo}>
            <View style={styles.accountNameRow}>
              <Text
                style={[styles.accountUsername, { color: colors.text }]}
                numberOfLines={1}
              >
                {accountDisplayName}
              </Text>
              <View
                style={[
                  styles.rolePill,
                  {
                    backgroundColor: accountTintBg,
                    borderColor: accountTintBorder,
                  },
                ]}
              >
                <Text
                  style={[styles.rolePillText, { color: accountAccentColor }]}
                >
                  {accountRoleIsAdmin ? 'Admin' : 'Amico'}
                </Text>
              </View>
            </View>
            <Text style={[styles.accountSubtext, { color: colors.mutedText }]}>
              Account connesso
            </Text>
          </View>

          <Pressable
            disabled={logoutBusy}
            onPress={handleRequestLogout}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Esci dall'account"
            accessibilityState={{ disabled: logoutBusy }}
            style={({ pressed }) => [
              styles.logoutPillButton,
              {
                backgroundColor: `${colors.danger}14`,
                borderColor: `${colors.danger}3D`,
                opacity: logoutBusy ? 0.55 : pressed ? 0.78 : 1,
              },
            ]}
          >
            {logoutBusy ? (
              <ActivityIndicator size="small" color={colors.danger} />
            ) : (
              <Text style={[styles.logoutPillText, { color: colors.danger }]}>
                Esci
              </Text>
            )}
          </Pressable>
        </View>
      ) : null}

      {/* Bottom Section: Timer Intervalli (or Admin Timer | Utenti toggle) */}
      <View style={styles.sectionBlock}>
        {isAdmin ? (
          <View style={styles.sectionHeaderRow}>
            <View
              style={[
                styles.bottomSegmentTrack,
                { backgroundColor: colors.card, borderColor: colors.border },
                isLight && styles.cardShadowLight,
              ]}
            >
              {(
                [
                  { key: 'timer', label: 'Timer' },
                  { key: 'users', label: 'Utenti' },
                ] as const
              ).map((tab) => {
                const active = homeBottomView === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => {
                      if (homeBottomView === tab.key) {
                        return;
                      }
                      void Haptics.selectionAsync();
                      setHomeBottomView(tab.key);
                    }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.bottomSegmentButton,
                      active && { backgroundColor: colors.accentCta },
                      pressed && !active && { opacity: 0.72 },
                    ]}
                  >
                    {tab.key === 'timer' ? (
                      <TimerIcon
                        size={14}
                        color={active ? '#FFFFFF' : colors.mutedText}
                      />
                    ) : (
                      <UsersIcon
                        size={14}
                        color={active ? '#FFFFFF' : colors.mutedText}
                      />
                    )}
                    <Text
                      style={[
                        styles.bottomSegmentText,
                        { color: active ? '#FFFFFF' : colors.mutedText },
                      ]}
                    >
                      {tab.label}
                    </Text>
                    {tab.key === 'users' && sortedMembers.length > 0 ? (
                      <View
                        style={[
                          styles.segmentCountPill,
                          {
                            backgroundColor: active
                              ? 'rgba(255, 255, 255, 0.24)'
                              : colors.surface,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentCountPillText,
                            { color: active ? '#FFFFFF' : colors.text },
                          ]}
                        >
                          {sortedMembers.length}
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>

            {homeBottomView === 'users' ? (
              <Pressable
                onPress={handleManualRefresh}
                disabled={refreshing}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Aggiorna utenti registrati"
                style={({ pressed }) => [
                  styles.refreshButton,
                  { opacity: pressed ? 0.65 : 1 },
                ]}
              >
                {refreshing ? (
                  <ActivityIndicator size="small" color={colors.accentCta} />
                ) : (
                  <Text
                    style={[
                      styles.refreshButtonText,
                      { color: colors.accentCta },
                    ]}
                  >
                    Aggiorna
                  </Text>
                )}
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
              <TimerIcon size={15} color={colors.mutedText} />
              <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
                TIMER INTERVALLI
              </Text>
            </View>
          </View>
        )}

        {adminFeedback ? (
          <View
            style={[
              styles.feedbackBanner,
              {
                backgroundColor: 'rgba(16, 185, 129, 0.14)',
                borderColor: 'rgba(16, 185, 129, 0.36)',
              },
            ]}
          >
            <Text style={[styles.feedbackText, { color: ACCENT_EMERALD }]}>
              {adminFeedback}
            </Text>
            <Pressable
              onPress={() => setAdminFeedback(null)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Chiudi avviso"
            >
              <CloseIcon size={15} color={ACCENT_EMERALD} />
            </Pressable>
          </View>
        ) : null}

        {!isAdmin || homeBottomView === 'timer' ? (
          <IntervalTimerCard />
        ) : loading && sortedMembers.length === 0 ? (
          <View
            style={[
              styles.groupCardWrapper,
              styles.loadingCard,
              { backgroundColor: colors.card, borderColor: colors.border },
              isLight && styles.cardShadowLight,
            ]}
          >
            <ActivityIndicator size="small" color={colors.accentCta} />
          </View>
        ) : sortedMembers.length === 0 ? (
          <View
            style={[
              styles.groupCardWrapper,
              styles.emptyMembersCard,
              { backgroundColor: colors.card, borderColor: colors.border },
              isLight && styles.cardShadowLight,
            ]}
          >
            <View
              style={[
                styles.emptyIconCircle,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <UsersIcon size={22} color={colors.mutedText} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              Nessun utente registrato
            </Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedText }]}>
              {isViewer
                ? 'Accedi o registrati qui sopra per apparire nella lista degli utenti del gruppo.'
                : 'Trascina verso il basso per sincronizzare gli utenti del gruppo.'}
            </Text>
          </View>
        ) : (
          <View
            style={[
              styles.groupCardWrapper,
              { backgroundColor: colors.card, borderColor: colors.border },
              isLight && styles.cardShadowLight,
            ]}
          >
            <View style={styles.groupCardInner}>
              {sortedMembers.map((member, index) => {
                const targetUserId = member.userId ?? member.deviceId;
                const isMemberAdmin = member.role === 'admin';
                const isMe =
                  Boolean(cloudSettings?.userId) &&
                  targetUserId === cloudSettings?.userId;
                const canManageMember =
                  isAdmin &&
                  Boolean(targetUserId) &&
                  targetUserId !== cloudSettings?.userId;
                const accentColor = isMemberAdmin ? ACCENT_CRIMSON : ACCENT_SKY;
                const roleTintBg = isMemberAdmin
                  ? 'rgba(236, 28, 62, 0.13)'
                  : 'rgba(14, 165, 233, 0.13)';
                const roleTintBorder = isMemberAdmin
                  ? 'rgba(236, 28, 62, 0.32)'
                  : 'rgba(14, 165, 233, 0.32)';
                const roleBadgeLabel = isMemberAdmin ? 'Admin' : 'Amico';
                const lastSeen = formatRelativeLastSeen(member.lastSeenAt);

                return (
                  <React.Fragment key={targetUserId}>
                    {index > 0 ? (
                      <View
                        style={[
                          styles.rowDivider,
                          { backgroundColor: colors.divider },
                        ]}
                      />
                    ) : null}
                    <View style={styles.memberRow}>
                      <View
                        style={[
                          styles.memberAvatar,
                          {
                            backgroundColor: roleTintBg,
                            borderColor: roleTintBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.memberAvatarText,
                            { color: accentColor },
                          ]}
                        >
                          {getMemberInitials(member.displayName)}
                        </Text>
                      </View>

                      <View
                        style={styles.memberInfo}
                        accessible
                        accessibilityLabel={`${member.displayName}${isMe ? ', Tu' : ''}, ${CLOUD_ROLE_LABELS[member.role]}, ${lastSeen.label}`}
                      >
                        <View style={styles.memberNameRow}>
                          <Text
                            style={[
                              styles.memberName,
                              { color: colors.text },
                            ]}
                            numberOfLines={1}
                          >
                            {member.displayName || 'Climber'}
                          </Text>
                          {isMe ? (
                            <View
                              style={[
                                styles.meBadge,
                                {
                                  backgroundColor: colors.surface,
                                  borderColor: colors.border,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.meBadgeText,
                                  { color: colors.text },
                                ]}
                              >
                                Tu
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        <View style={styles.lastSeenRow}>
                          {lastSeen.isOnline ? (
                            <View style={styles.onlineDot} />
                          ) : null}
                          <Text
                            style={[
                              styles.lastSeenText,
                              { color: colors.mutedText },
                            ]}
                            numberOfLines={1}
                          >
                            {lastSeen.label}
                          </Text>
                        </View>
                      </View>

                      <View
                        style={[
                          styles.rolePill,
                          {
                            backgroundColor: roleTintBg,
                            borderColor: roleTintBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.rolePillText,
                            { color: accentColor },
                          ]}
                        >
                          {roleBadgeLabel}
                        </Text>
                      </View>

                      {canManageMember ? (
                        <Pressable
                          onPress={() => handleOpenMemberModal(member)}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel={`Gestisci account ${member.displayName}`}
                          style={({ pressed }) => [
                            styles.memberMoreButton,
                            {
                              backgroundColor: colors.surface,
                              borderColor: colors.border,
                              opacity: pressed ? 0.72 : 1,
                            },
                          ]}
                        >
                          <MoreDotsIcon size={17} color={colors.mutedText} />
                        </Pressable>
                      ) : null}
                    </View>
                  </React.Fragment>
                );
              })}
            </View>
          </View>
        )}
      </View>

      {/* Admin Member Management Modal */}
      <Modal
        visible={managedMember !== null}
        transparent
        animationType="fade"
        onRequestClose={handleCloseMemberModal}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            {managedMember ? (
              <>
                <View style={styles.modalHeaderRow}>
                  <View
                    style={[
                      styles.memberAvatar,
                      {
                        backgroundColor:
                          managedMember.role === 'admin'
                            ? 'rgba(236, 28, 62, 0.13)'
                            : 'rgba(14, 165, 233, 0.13)',
                        borderColor:
                          managedMember.role === 'admin'
                            ? 'rgba(236, 28, 62, 0.32)'
                            : 'rgba(14, 165, 233, 0.32)',
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.memberAvatarText,
                        {
                          color:
                            managedMember.role === 'admin'
                              ? ACCENT_CRIMSON
                              : ACCENT_SKY,
                        },
                      ]}
                    >
                      {getMemberInitials(managedMember.displayName)}
                    </Text>
                  </View>

                  <View style={styles.modalHeaderText}>
                    <Text
                      style={[styles.modalTitle, { color: colors.text }]}
                      numberOfLines={1}
                    >
                      {managedMember.displayName || 'Utente'}
                    </Text>
                    <Text
                      style={[
                        styles.modalSubtitle,
                        { color: colors.mutedText },
                      ]}
                    >
                      Ruolo attuale:{' '}
                      {managedMember.role === 'admin' ? 'Admin' : 'Amico'}
                    </Text>
                  </View>

                  <Pressable
                    disabled={adminActionBusy}
                    onPress={handleCloseMemberModal}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Chiudi finestra"
                    style={({ pressed }) => [
                      styles.modalCloseButton,
                      {
                        backgroundColor: colors.surface,
                        opacity: adminActionBusy ? 0.5 : pressed ? 0.72 : 1,
                      },
                    ]}
                  >
                    <CloseIcon size={17} color={colors.mutedText} />
                  </Pressable>
                </View>

                {adminActionError ? (
                  <Text
                    style={[styles.loginErrorText, { color: colors.danger }]}
                  >
                    {adminActionError}
                  </Text>
                ) : null}

                {/* Action 0: Rename username */}
                <View style={styles.modalSection}>
                  <Pressable
                    disabled={adminActionBusy}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setRenameOpen((prev) => {
                        const next = !prev;
                        if (next) {
                          setRenameDraft(managedMember.displayName ?? '');
                          setResetPasswordOpen(false);
                        }
                        return next;
                      });
                      setAdminActionError(null);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Cambia nome utente"
                    style={({ pressed }) => [
                      styles.modalActionButton,
                      {
                        backgroundColor: colors.surface,
                        borderColor: renameOpen
                          ? colors.accentCta
                          : colors.border,
                        opacity: adminActionBusy ? 0.5 : pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <EditIcon size={16} color={colors.text} />
                    <Text
                      style={[
                        styles.modalActionButtonText,
                        { color: colors.text },
                      ]}
                    >
                      Cambia nome utente
                    </Text>
                  </Pressable>

                  {renameOpen ? (
                    <View style={styles.resetPasswordBox}>
                      <TextInput
                        value={renameDraft}
                        onChangeText={(text) => {
                          setRenameDraft(text);
                          if (adminActionError) setAdminActionError(null);
                        }}
                        placeholder="Nuovo nome utente"
                        placeholderTextColor={colors.mutedText}
                        autoCapitalize="none"
                        autoCorrect={false}
                        maxLength={30}
                        editable={!adminActionBusy}
                        onSubmitEditing={() => {
                          void handleSaveRenameMember();
                        }}
                        style={[
                          styles.loginInput,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                            color: colors.text,
                          },
                        ]}
                      />
                      <Text
                        style={[
                          styles.loginHelperText,
                          { color: colors.mutedText },
                        ]}
                      >
                        Aggiorna anche il tag tracciatore sui suoi tracciati.
                      </Text>
                      <Pressable
                        disabled={adminActionBusy}
                        onPress={() => {
                          void handleSaveRenameMember();
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Salva nome"
                        style={({ pressed }) => [
                          styles.modalPrimaryButton,
                          {
                            backgroundColor: colors.accentCta,
                            opacity: adminActionBusy ? 0.55 : pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        {adminActionBusy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={styles.modalPrimaryButtonText}>
                            Salva nome
                          </Text>
                        )}
                      </Pressable>
                    </View>
                  ) : null}
                </View>

                {/* Action 1: Reset password */}
                <View style={styles.modalSection}>
                  <Pressable
                    disabled={adminActionBusy}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setResetPasswordOpen((prev) => {
                        const next = !prev;
                        if (next) {
                          setRenameOpen(false);
                        }
                        return next;
                      });
                      setAdminActionError(null);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Reimposta password"
                    style={({ pressed }) => [
                      styles.modalActionButton,
                      {
                        backgroundColor: colors.surface,
                        borderColor: resetPasswordOpen
                          ? colors.accentCta
                          : colors.border,
                        opacity: adminActionBusy ? 0.5 : pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <LockIcon size={16} color={colors.text} />
                    <Text
                      style={[
                        styles.modalActionButtonText,
                        { color: colors.text },
                      ]}
                    >
                      Reimposta password
                    </Text>
                  </Pressable>

                  {resetPasswordOpen ? (
                    <View style={styles.resetPasswordBox}>
                      <TextInput
                        value={resetPasswordDraft}
                        onChangeText={(text) => {
                          setResetPasswordDraft(text);
                          if (adminActionError) setAdminActionError(null);
                        }}
                        placeholder="Nuova password (min 4 caratteri)"
                        placeholderTextColor={colors.mutedText}
                        secureTextEntry
                        autoCapitalize="none"
                        autoCorrect={false}
                        maxLength={64}
                        editable={!adminActionBusy}
                        onSubmitEditing={() => {
                          void handleSaveResetPassword();
                        }}
                        style={[
                          styles.loginInput,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                            color: colors.text,
                          },
                        ]}
                      />
                      <Pressable
                        disabled={adminActionBusy}
                        onPress={() => {
                          void handleSaveResetPassword();
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Salva nuova password"
                        style={({ pressed }) => [
                          styles.modalPrimaryButton,
                          {
                            backgroundColor: colors.accentCta,
                            opacity: adminActionBusy ? 0.55 : pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        {adminActionBusy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={styles.modalPrimaryButtonText}>
                            Salva nuova password
                          </Text>
                        )}
                      </Pressable>
                    </View>
                  ) : null}
                </View>

                {/* Action 2: Promote / Demote role */}
                <Pressable
                  disabled={adminActionBusy}
                  onPress={() => {
                    void handleToggleMemberRole();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={
                    managedMember.role === 'admin'
                      ? 'Imposta come Amico'
                      : 'Promuovi ad Admin'
                  }
                  style={({ pressed }) => [
                    styles.modalActionButton,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      opacity: adminActionBusy ? 0.5 : pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <UsersIcon
                    size={16}
                    color={
                      managedMember.role === 'admin'
                        ? ACCENT_SKY
                        : ACCENT_CRIMSON
                    }
                  />
                  <Text
                    style={[
                      styles.modalActionButtonText,
                      { color: colors.text },
                    ]}
                  >
                    {managedMember.role === 'admin'
                      ? 'Imposta come Amico'
                      : 'Promuovi ad Admin'}
                  </Text>
                </Pressable>

                {/* Action 3: Delete account */}
                <Pressable
                  disabled={adminActionBusy}
                  onPress={handleRequestDeleteMember}
                  accessibilityRole="button"
                  accessibilityLabel="Elimina account"
                  style={({ pressed }) => [
                    styles.modalActionButton,
                    {
                      backgroundColor: `${colors.danger}14`,
                      borderColor: `${colors.danger}42`,
                      opacity: adminActionBusy ? 0.5 : pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <TrashIcon size={16} color={colors.danger} />
                  <Text
                    style={[
                      styles.modalActionButtonText,
                      { color: colors.danger },
                    ]}
                  >
                    Elimina account
                  </Text>
                </Pressable>

                <Pressable
                  disabled={adminActionBusy}
                  onPress={handleCloseMemberModal}
                  accessibilityRole="button"
                  accessibilityLabel="Chiudi"
                  style={({ pressed }) => [
                    styles.modalCancelBtn,
                    { opacity: adminActionBusy ? 0.45 : pressed ? 0.7 : 1 },
                  ]}
                >
                  <Text
                    style={[
                      styles.modalCancelText,
                      { color: colors.mutedText },
                    ]}
                  >
                    Chiudi
                  </Text>
                </Pressable>
              </>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 20,
  },
  tilesGrid: {
    gap: 10,
  },
  tilesRow: {
    flexDirection: 'row',
    gap: 10,
  },
  tileShadowWrapper: {
    flex: 1,
    borderRadius: 14,
  },
  tileShadowLight: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 3,
  },
  tilePressed: {
    opacity: 0.88,
    transform: [{ scale: 0.985 }],
  },
  tileInner: {
    height: 70,
    borderRadius: 14,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  tileIconBlock: {
    width: 60,
    alignSelf: 'stretch',
    backgroundColor: ACCENT_CRIMSON,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileBody: {
    flex: 1,
    paddingHorizontal: 12,
    justifyContent: 'center',
    gap: 2,
  },
  tileTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  tileSubtitle: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  accountCard: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  accountInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  accountNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  accountUsername: {
    fontSize: 15,
    fontWeight: '800',
    flexShrink: 1,
  },
  accountSubtext: {
    fontSize: 12,
    fontWeight: '500',
  },
  logoutPillButton: {
    minHeight: 34,
    minWidth: 60,
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutPillText: {
    fontSize: 13,
    fontWeight: '700',
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  bottomSegmentTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    padding: 3,
    gap: 4,
  },
  bottomSegmentButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 9,
  },
  bottomSegmentText: {
    fontSize: 13,
    fontWeight: '700',
  },
  segmentCountPill: {
    minWidth: 19,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentCountPillText: {
    fontSize: 10,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  countPill: {
    minWidth: 22,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  refreshButton: {
    minHeight: 24,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  refreshButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  feedbackBanner: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  feedbackText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  groupCardWrapper: {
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
  groupCardInner: {
    borderRadius: 15,
    overflow: 'hidden',
  },
  loadingCard: {
    paddingVertical: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyMembersCard: {
    paddingHorizontal: 20,
    paddingVertical: 22,
    alignItems: 'center',
    gap: 8,
  },
  emptyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  memberRow: {
    minHeight: 62,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  memberAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberAvatarText: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  memberInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  memberNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  memberName: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  meBadge: {
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  meBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  lastSeenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  onlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: ACCENT_EMERALD,
  },
  lastSeenText: {
    fontSize: 12,
    fontWeight: '500',
  },
  rolePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  rolePillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  memberMoreButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 64,
  },
  loginCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  loginHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  loginIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(236, 28, 62, 0.13)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loginHeaderText: {
    flex: 1,
    gap: 2,
  },
  loginTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  loginSubtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  authSegmentTrack: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 3,
    gap: 4,
  },
  authSegmentButton: {
    flex: 1,
    height: 36,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  authSegmentText: {
    fontSize: 13,
    fontWeight: '700',
  },
  loginFieldGroup: {
    gap: 5,
  },
  loginFieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    marginLeft: 2,
  },
  loginInput: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 13,
    fontSize: 15,
    fontWeight: '500',
  },
  loginHelperText: {
    fontSize: 11,
    lineHeight: 15,
    marginLeft: 2,
  },
  loginErrorText: {
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 2,
  },
  loginSubmitButton: {
    marginTop: 2,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  loginSubmitButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 12, 18, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  modalHeaderText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  modalSubtitle: {
    fontSize: 12,
    fontWeight: '500',
  },
  modalCloseButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSection: {
    gap: 8,
  },
  modalActionButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  modalActionButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  resetPasswordBox: {
    gap: 8,
    paddingTop: 2,
  },
  modalPrimaryButton: {
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  modalPrimaryButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  modalCancelBtn: {
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
