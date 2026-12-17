import * as Haptics from 'expo-haptics';
import { Link, type Href } from 'expo-router';
import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { FOOT_RULE_LABELS, ROUTE_TYPE_LABELS } from '@/constants';
import {
  BoulderIcon,
  CheckIcon,
  GiroIcon,
  HeartIcon,
} from '@/screens/shared/icons';
import { useThemeColors } from '@/theme';
import type { FontGrade, Route } from '@/types/climbing';
import { formatRouteGrade, getGradeRangeColor } from '@/utils/font-grades';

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

function getSetterInitials(setterName?: string): string | null {
  const trimmed = setterName?.trim();
  if (!trimmed) {
    return null;
  }
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = Array.from(parts[0])[0] ?? '';
    const second = Array.from(parts[1])[0] ?? '';
    const initials = `${first}${second}`.toUpperCase();
    return initials || null;
  }
  const letters = Array.from(parts[0] ?? '').slice(0, 2).join('').toUpperCase();
  return letters || null;
}

function formatShortItalianDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  const day = parsed.getDate();
  const month = ITALIAN_SHORT_MONTHS[parsed.getMonth()];
  return `${day} ${month}`;
}

export interface RouteCardProps {
  route: Route;
  stepCount?: number;
  filterGrade?: FontGrade | null;
  filterSetter?: string | null;
  filterQuery?: string;
  onToggleCompleted: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onEdit: (id: string) => void;
  onShareJson: (id: string) => void;
  onDelete: (id: string) => void;
}

export const RouteCard = React.memo(function RouteCard({
  route,
  stepCount,
  filterGrade,
  filterSetter,
  filterQuery,
  onToggleCompleted,
  onToggleFavorite,
  onEdit,
  onShareJson,
  onDelete,
}: RouteCardProps) {
  const colors = useThemeColors();
  const queryParts: string[] = [`id=${encodeURIComponent(route.id)}`];
  if (filterGrade) {
    queryParts.push(`grade=${encodeURIComponent(filterGrade)}`);
  }
  if (filterSetter) {
    queryParts.push(`setter=${encodeURIComponent(filterSetter)}`);
  }
  if (filterQuery && filterQuery.trim().length > 0) {
    queryParts.push(`q=${encodeURIComponent(filterQuery.trim())}`);
  }
  const href = `/route-viewer?${queryParts.join('&')}` as Href;

  const gradeColor = getGradeRangeColor(
    route.gradeFont,
    route.secondaryGradeFont
  );
  const gradeLabel = formatRouteGrade(
    route.gradeFont,
    route.secondaryGradeFont
  );
  const setterInitials = getSetterInitials(route.setterName);
  const subtitle = route.setterName?.trim() || ROUTE_TYPE_LABELS[route.type];
  const stepLabel =
    stepCount != null
      ? `${stepCount} ${stepCount === 1 ? 'presa' : 'prese'}`
      : null;
  const createdDateLabel = formatShortItalianDate(route.createdAt);
  const isCompleted = Boolean(route.isCompleted);
  const isFavorite = Boolean(route.isFavorite);

  const handleToggleCompleted = (event: GestureResponderEvent) => {
    event.stopPropagation();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onToggleCompleted(route.id);
  };

  const handleToggleFavorite = (event: GestureResponderEvent) => {
    event.stopPropagation();
    void Haptics.selectionAsync();
    onToggleFavorite(route.id);
  };

  return (
    <Link href={href} asChild>
      <Link.Trigger>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Apri ${route.name}, grado ${gradeLabel}`}
          style={({ pressed }) => [
            styles.cardShadowWrapper,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
            },
            colors.scheme === 'light' && styles.cardShadowLight,
            pressed && styles.cardPressed,
          ]}
        >
          <View style={styles.cardInner}>
            <View style={styles.mainContent}>
              <View style={styles.topRow}>
                <View
                  style={[
                    styles.avatar,
                    {
                      backgroundColor: `${gradeColor}1F`,
                      borderColor: gradeColor,
                    },
                  ]}
                >
                  {setterInitials ? (
                    <Text
                      style={[styles.avatarInitials, { color: gradeColor }]}
                      numberOfLines={1}
                    >
                      {setterInitials}
                    </Text>
                  ) : route.type === 'giro' ? (
                    <GiroIcon size={20} color={gradeColor} />
                  ) : (
                    <BoulderIcon size={20} color={gradeColor} />
                  )}
                </View>

                <View
                  style={[
                    styles.connectorLine,
                    { backgroundColor: colors.divider },
                  ]}
                />

                <Pressable
                  onPress={handleToggleCompleted}
                  hitSlop={10}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: isCompleted }}
                  accessibilityLabel={
                    isCompleted
                      ? `Segna ${route.name} come non chiuso`
                      : `Segna ${route.name} come chiuso`
                  }
                  style={({ pressed }) => [
                    styles.statusButton,
                    {
                      backgroundColor: isCompleted
                        ? gradeColor
                        : colors.statusIdle,
                    },
                    pressed && styles.iconButtonPressed,
                  ]}
                >
                  {isCompleted ? <CheckIcon size={14} color="#FFFFFF" /> : null}
                </Pressable>

                <Text
                  style={[
                    styles.gradeText,
                    {
                      color: gradeColor,
                      fontSize: gradeLabel.length > 3 ? 21 : 29,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {gradeLabel}
                </Text>
              </View>

              <View style={styles.middleBlock}>
                <Text
                  style={[styles.title, { color: colors.text }]}
                  numberOfLines={1}
                >
                  {route.name}
                </Text>
                <Text
                  style={[styles.subtitle, { color: colors.mutedText }]}
                  numberOfLines={1}
                >
                  {subtitle}
                </Text>
              </View>

              <View
                style={[styles.divider, { backgroundColor: colors.divider }]}
              />

              <View style={styles.footerRow}>
                <View style={styles.footerLeft}>
                  <Pressable
                    onPress={handleToggleFavorite}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isFavorite }}
                    accessibilityLabel={
                      isFavorite
                        ? `Rimuovi ${route.name} dai preferiti`
                        : `Aggiungi ${route.name} ai preferiti`
                    }
                    style={({ pressed }) => [
                      styles.favoriteButton,
                      pressed && styles.iconButtonPressed,
                    ]}
                  >
                    <HeartIcon
                      size={18}
                      filled={isFavorite}
                      color={isFavorite ? colors.accentCta : colors.mutedText}
                    />
                  </Pressable>

                  {stepLabel ? (
                    <Text
                      style={[styles.footerMeta, { color: colors.mutedText }]}
                      numberOfLines={1}
                    >
                      {stepLabel}
                    </Text>
                  ) : null}

                  <Text
                    style={[
                      styles.footerMeta,
                      styles.footRuleText,
                      { color: colors.mutedText },
                    ]}
                    numberOfLines={1}
                  >
                    {FOOT_RULE_LABELS[route.footRule]}
                  </Text>
                </View>

                {createdDateLabel ? (
                  <Text
                    style={[styles.footerDate, { color: colors.mutedText }]}
                    numberOfLines={1}
                  >
                    {createdDateLabel}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={styles.gradeStripe} pointerEvents="none">
              <Svg
                width="100%"
                height="100%"
                viewBox="0 0 12 160"
                preserveAspectRatio="none"
              >
                <Path
                  d="M2.2 0 L12 0 L12 160 L1.8 160 C2.6 146 0.6 135 2.0 120 C3.1 106 0.9 95 2.1 80 C3.0 66 0.8 53 2.2 38 C3.2 24 1.0 13 2.2 0 Z"
                  fill={gradeColor}
                />
              </Svg>
            </View>
          </View>
        </Pressable>
      </Link.Trigger>

      <Link.Preview />

      <Link.Menu>
        <Link.MenuAction icon="pencil" onPress={() => onEdit(route.id)}>
          Modifica
        </Link.MenuAction>
        <Link.MenuAction
          icon="square.and.arrow.up"
          onPress={() => onShareJson(route.id)}
        >
          Condividi JSON
        </Link.MenuAction>
        <Link.MenuAction
          icon="trash"
          destructive
          onPress={() => onDelete(route.id)}
        >
          Elimina
        </Link.MenuAction>
      </Link.Menu>
    </Link>
  );
});

const styles = StyleSheet.create({
  cardShadowWrapper: {
    borderRadius: 16,
    borderWidth: 1,
  },
  cardShadowLight: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  cardPressed: {
    opacity: 0.92,
    transform: [{ scale: 0.985 }],
  },
  cardInner: {
    flexDirection: 'row',
    borderRadius: 15,
    overflow: 'hidden',
  },
  mainContent: {
    flex: 1,
    paddingTop: 14,
    paddingBottom: 12,
    paddingLeft: 16,
    paddingRight: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  connectorLine: {
    flex: 1,
    height: 1.5,
  },
  statusButton: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.92 }],
  },
  gradeText: {
    fontWeight: '900',
    fontStyle: 'italic',
    letterSpacing: -0.8,
    minWidth: 52,
    textAlign: 'right',
    marginLeft: 12,
    paddingRight: 2,
  },
  middleBlock: {
    marginTop: 12,
    gap: 2,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 14,
    fontWeight: '500',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginTop: 12,
    marginBottom: 10,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  footerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    minWidth: 0,
  },
  favoriteButton: {
    minWidth: 24,
    minHeight: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerMeta: {
    fontSize: 13,
    fontWeight: '500',
  },
  footRuleText: {
    flexShrink: 1,
  },
  footerDate: {
    fontSize: 13,
    fontWeight: '500',
  },
  gradeStripe: {
    width: 11,
    alignSelf: 'stretch',
  },
});
