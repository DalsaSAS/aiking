import { Link, type Href } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FOOT_RULE_LABELS, ROUTE_TYPE_LABELS } from '@/constants';
import { useThemeColors } from '@/theme';
import type { FontGrade, Route } from '@/types/climbing';
import { formatRouteGrade } from '@/utils/font-grades';

export interface RouteCardProps {
  route: Route;
  stepCount?: number;
  filterGrade?: FontGrade | null;
  filterSetter?: string | null;
  filterQuery?: string;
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

  const stepLabel =
    stepCount != null
      ? `${stepCount} ${stepCount === 1 ? 'presa' : 'prese'}`
      : null;

  const gradeLabel = formatRouteGrade(route.gradeFont, route.secondaryGradeFont);

  return (
    <Link href={href} asChild>
      <Link.Trigger>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Apri ${route.name}, grado ${gradeLabel}`}
          style={({ pressed }) => [
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
            },
            pressed && styles.cardPressed,
          ]}
        >
          <View style={styles.topRow}>
            <View style={styles.titleColumn}>
              <Text
                style={[styles.title, { color: colors.text }]}
                numberOfLines={1}
              >
                {route.name}
              </Text>
              <Text
                style={[styles.meta, { color: colors.mutedText }]}
                numberOfLines={1}
              >
                {ROUTE_TYPE_LABELS[route.type]} ·{' '}
                {FOOT_RULE_LABELS[route.footRule]}
                {stepLabel ? ` · ${stepLabel}` : ''}
                {route.setterName ? ` · ${route.setterName}` : ''}
              </Text>
            </View>

            <View
              style={[
                styles.gradeBadge,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.primary,
                },
              ]}
            >
              <Text style={[styles.gradeText, { color: colors.primary }]}>
                {gradeLabel}
              </Text>
            </View>
          </View>

          {route.notes ? (
            <Text
              style={[styles.notes, { color: colors.mutedText }]}
              numberOfLines={2}
            >
              {route.notes}
            </Text>
          ) : null}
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
  card: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 6,
  },
  cardPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.985 }],
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  titleColumn: {
    flex: 1,
    gap: 3,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  meta: {
    fontSize: 13,
    fontWeight: '500',
  },
  gradeBadge: {
    minWidth: 48,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradeText: {
    fontSize: 14,
    fontWeight: '800',
  },
  notes: {
    fontSize: 13,
    lineHeight: 18,
  },
});
