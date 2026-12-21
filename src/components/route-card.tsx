import * as Haptics from 'expo-haptics';
import { Link, type Href } from 'expo-router';
import React from 'react';
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type AlertButton,
  type GestureResponderEvent,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { FOOT_RULE_LABELS, ROUTE_TYPE_LABELS } from '@/constants';
import {
  BoulderIcon,
  CheckIcon,
  HeartIcon,
  RockWallIcon,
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
  onAddToList?: (id: string) => void;
  onRemoveFromList?: (id: string) => void;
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
  onAddToList,
  onRemoveFromList,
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

  const handleRemoveFromList = (event: GestureResponderEvent) => {
    event.stopPropagation();
    if (!onRemoveFromList) {
      return;
    }
    void Haptics.selectionAsync();
    onRemoveFromList(route.id);
  };

  const handleOpenContextMenu = () => {
    void Haptics.selectionAsync();
    const buttons: AlertButton[] = [
      { text: 'Modifica', onPress: () => onEdit(route.id) },
    ];
    if (onAddToList) {
      buttons.push({
        text: 'Aggiungi a lista...',
        onPress: () => onAddToList(route.id),
      });
    }
    if (onRemoveFromList) {
      buttons.push({
        text: 'Rimuovi dalla lista',
        style: 'destructive',
        onPress: () => onRemoveFromList(route.id),
      });
    }
    buttons.push(
      { text: 'Condividi JSON', onPress: () => onShareJson(route.id) },
      {
        text: 'Elimina',
        style: 'destructive',
        onPress: () => onDelete(route.id),
      },
      { text: 'Annulla', style: 'cancel' }
    );
    Alert.alert('Opzioni tracciato', route.name, buttons);
  };

  return (
    <Link href={href} asChild>
      <Link.Trigger>
        <Pressable
          onLongPress={Platform.OS === 'ios' ? undefined : handleOpenContextMenu}
          accessibilityRole="button"
          accessibilityLabel={`Apri ${route.name}, grado ${gradeLabel}`}
        >
          <View
            style={[
              styles.cardShadowWrapper,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
              },
              colors.scheme === 'light' && styles.cardShadowLight,
            ]}
          >
            <View
              style={[styles.cardInner, { backgroundColor: colors.card }]}
            >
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
                  {route.type === 'giro' ? (
                    <RockWallIcon size={20} color={gradeColor} />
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

                <View style={styles.footerRight}>
                  {createdDateLabel ? (
                    <Text
                      style={[styles.footerDate, { color: colors.mutedText }]}
                      numberOfLines={1}
                    >
                      {createdDateLabel}
                    </Text>
                  ) : null}
                  {onRemoveFromList ? (
                    <Pressable
                      onPress={handleRemoveFromList}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Rimuovi ${route.name} dalla lista`}
                      style={({ pressed }) => [
                        styles.removeFromListPill,
                        {
                          backgroundColor: `${colors.danger}1A`,
                          borderColor: `${colors.danger}44`,
                        },
                        pressed && styles.iconButtonPressed,
                      ]}
                    >
                      <Text
                        style={[
                          styles.removeFromListText,
                          { color: colors.danger },
                        ]}
                      >
                        Rimuovi
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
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
          </View>
        </Pressable>
      </Link.Trigger>

      <Link.Preview />

      <Link.Menu>
        <Link.MenuAction icon="pencil" onPress={() => onEdit(route.id)}>
          Modifica
        </Link.MenuAction>
        {onAddToList ? (
          <Link.MenuAction
            icon="text.badge.plus"
            onPress={() => onAddToList(route.id)}
          >
            Aggiungi a lista...
          </Link.MenuAction>
        ) : null}
        {onRemoveFromList ? (
          <Link.MenuAction
            icon="minus.circle"
            destructive
            onPress={() => onRemoveFromList(route.id)}
          >
            Rimuovi dalla lista
          </Link.MenuAction>
        ) : null}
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
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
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
  footerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  footerDate: {
    fontSize: 13,
    fontWeight: '500',
  },
  removeFromListPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  removeFromListText: {
    fontSize: 11,
    fontWeight: '700',
  },
  gradeStripe: {
    width: 11,
    alignSelf: 'stretch',
  },
});
