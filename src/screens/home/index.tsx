import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { type Href, useFocusEffect, useRouter } from 'expo-router';
import { isCloudConfigured } from '@/cloud/config';
import { CLOUD_ROLE_LABELS } from '@/cloud/permissions';
import { syncWithCloud } from '@/cloud/sync-service';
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
import { ChevronRightIcon, UsersIcon } from '@/screens/shared/icons';
import { useThemeColors } from '@/theme';
import type {
  CloudMember,
  CloudSettings,
  Route,
  RouteList,
} from '@/types/climbing';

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

function isRouteCreatedByMe(
  route: Route,
  settings: CloudSettings | null
): boolean {
  if (
    settings?.deviceId &&
    route.ownerDeviceId &&
    route.ownerDeviceId === settings.deviceId
  ) {
    return true;
  }
  const normalizedDefaultSetter =
    settings?.defaultSetterName?.trim().toLowerCase() ?? '';
  if (!normalizedDefaultSetter) {
    return false;
  }
  return (
    (route.setterName?.trim().toLowerCase() ?? '') === normalizedDefaultSetter
  );
}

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
    return { label: 'Connesso', isOnline: false };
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

  const [routes, setRoutes] = useState<Route[]>([]);
  const [routeLists, setRouteLists] = useState<RouteList[]>([]);
  const [members, setMembers] = useState<CloudMember[]>([]);
  const [cloudSettings, setCloudSettings] = useState<CloudSettings | null>(
    null
  );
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

  const counts = useMemo(() => {
    let favorites = 0;
    let completed = 0;
    let mine = 0;
    for (const route of routes) {
      if (route.isFavorite) {
        favorites += 1;
      }
      if (route.isCompleted) {
        completed += 1;
      }
      if (isRouteCreatedByMe(route, cloudSettings)) {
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
    return [...members].sort((a, b) => {
      const timeA = Date.parse(a.lastSeenAt);
      const timeB = Date.parse(b.lastSeenAt);
      if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeA !== timeB) {
        return timeB - timeA;
      }
      return a.displayName.localeCompare(b.displayName, 'it');
    });
  }, [members]);

  const isViewer = (cloudSettings?.role ?? 'viewer') === 'viewer';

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

  const handleGoToWall = useCallback(() => {
    void Haptics.selectionAsync();
    router.navigate('/(tabs)/wall');
  }, [router]);

  const handleManualRefresh = useCallback(() => {
    if (refreshing) {
      return;
    }
    void Haptics.selectionAsync();
    void loadData(true);
  }, [loadData, refreshing]);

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

      {/* Logged-in Users Section */}
      <View style={styles.sectionBlock}>
        <View style={styles.sectionHeaderRow}>
          <View style={styles.sectionTitleGroup}>
            <UsersIcon size={15} color={colors.mutedText} />
            <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
              UTENTI LOGGATI
            </Text>
            {sortedMembers.length > 0 ? (
              <View
                style={[
                  styles.countPill,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.countPillText, { color: colors.text }]}>
                  {sortedMembers.length}
                </Text>
              </View>
            ) : null}
          </View>

          <Pressable
            onPress={handleManualRefresh}
            disabled={refreshing}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Aggiorna utenti loggati"
            style={({ pressed }) => [
              styles.refreshButton,
              { opacity: pressed ? 0.65 : 1 },
            ]}
          >
            {refreshing ? (
              <ActivityIndicator size="small" color={colors.accentCta} />
            ) : (
              <Text
                style={[styles.refreshButtonText, { color: colors.accentCta }]}
              >
                Aggiorna
              </Text>
            )}
          </Pressable>
        </View>

        {loading && sortedMembers.length === 0 ? (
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
              Nessun utente connesso
            </Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedText }]}>
              Inserisci il PIN del gruppo e il tuo nome nella scheda Muro &amp;
              Backup per apparire nella lista del gruppo.
            </Text>
            <Pressable
              onPress={handleGoToWall}
              accessibilityRole="button"
              accessibilityLabel="Configura PIN in Muro"
              style={({ pressed }) => [
                styles.ctaPillButton,
                {
                  backgroundColor: colors.accentCta,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <Text style={styles.ctaPillButtonText}>Configura PIN in Muro</Text>
              <ChevronRightIcon size={16} color="#FFFFFF" />
            </Pressable>
          </View>
        ) : (
          <>
            <View
              style={[
                styles.groupCardWrapper,
                { backgroundColor: colors.card, borderColor: colors.border },
                isLight && styles.cardShadowLight,
              ]}
            >
              <View style={styles.groupCardInner}>
                {sortedMembers.map((member, index) => {
                  const isAdmin = member.role === 'admin';
                  const isMe =
                    Boolean(cloudSettings?.deviceId) &&
                    member.deviceId === cloudSettings?.deviceId;
                  const accentColor = isAdmin ? ACCENT_CRIMSON : ACCENT_SKY;
                  const roleTintBg = isAdmin
                    ? 'rgba(236, 28, 62, 0.13)'
                    : 'rgba(14, 165, 233, 0.13)';
                  const roleTintBorder = isAdmin
                    ? 'rgba(236, 28, 62, 0.32)'
                    : 'rgba(14, 165, 233, 0.32)';
                  const roleBadgeLabel = isAdmin ? 'Admin' : 'Amico';
                  const lastSeen = formatRelativeLastSeen(member.lastSeenAt);

                  return (
                    <React.Fragment key={member.deviceId}>
                      {index > 0 ? (
                        <View
                          style={[
                            styles.rowDivider,
                            { backgroundColor: colors.divider },
                          ]}
                        />
                      ) : null}
                      <View
                        style={styles.memberRow}
                        accessible
                        accessibilityLabel={`${member.displayName}${isMe ? ', Tu' : ''}, ${CLOUD_ROLE_LABELS[member.role]}, ${lastSeen.label}`}
                      >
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

                        <View style={styles.memberInfo}>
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
                      </View>
                    </React.Fragment>
                  );
                })}
              </View>
            </View>

            {isViewer ? (
              <View
                style={[
                  styles.viewerPromptCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                  isLight && styles.cardShadowLight,
                ]}
              >
                <View style={styles.viewerPromptTextCol}>
                  <Text
                    style={[styles.viewerPromptTitle, { color: colors.text }]}
                  >
                    Accesso in sola lettura
                  </Text>
                  <Text
                    style={[
                      styles.viewerPromptSubtitle,
                      { color: colors.mutedText },
                    ]}
                  >
                    Inserisci il PIN del gruppo per apparire tra gli utenti
                    loggati e creare tracciati.
                  </Text>
                </View>
                <Pressable
                  onPress={handleGoToWall}
                  accessibilityRole="button"
                  accessibilityLabel="Configura PIN in Muro"
                  style={({ pressed }) => [
                    styles.viewerPromptButton,
                    {
                      backgroundColor: colors.accentCta,
                      opacity: pressed ? 0.88 : 1,
                    },
                  ]}
                >
                  <Text style={styles.viewerPromptButtonText}>
                    Configura PIN in Muro
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </>
        )}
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
    paddingTop: 10,
    paddingBottom: 28,
    gap: 22,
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
  ctaPillButton: {
    marginTop: 6,
    height: 42,
    borderRadius: 21,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  ctaPillButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  memberRow: {
    minHeight: 62,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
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
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 66,
  },
  viewerPromptCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  viewerPromptTextCol: {
    gap: 3,
  },
  viewerPromptTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  viewerPromptSubtitle: {
    fontSize: 12,
    lineHeight: 17,
  },
  viewerPromptButton: {
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  viewerPromptButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
});
