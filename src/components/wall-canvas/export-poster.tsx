import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { FOOT_RULE_LABELS, ROUTE_TYPE_LABELS } from '@/constants';
import { HOLD_ROLE_COLORS } from '@/theme';
import type { Hold, RouteWithSteps, Wall } from '@/types/climbing';

import { HoldOverlay } from './hold-overlay';

export interface ExportPosterProps {
  wall: Wall;
  holds: Hold[];
  route: RouteWithSteps;
  dimmingEnabled?: boolean;
}

const POSTER_WIDTH = 720;

const LEGEND_ITEMS: ReadonlyArray<{
  key: string;
  label: string;
  color?: string;
  symbol?: string;
}> = [
  { key: 'start', label: 'Partenza', color: HOLD_ROLE_COLORS.start },
  { key: 'hand', label: 'Intermedia', color: HOLD_ROLE_COLORS.hand },
  { key: 'finish', label: 'Fine', color: HOLD_ROLE_COLORS.finish },
  { key: 'foot_only', label: 'Solo Piede', color: HOLD_ROLE_COLORS.foot_only },
  { key: 'match', label: 'Accoppio', symbol: '=' },
  { key: 'no_match', label: 'No Accoppio', symbol: '≠' },
];

export const ExportPoster = React.forwardRef<
  React.ComponentRef<typeof View>,
  ExportPosterProps
>(({ wall, holds, route, dimmingEnabled = true }, ref) => {
    const aspectRatio =
      wall.imageWidth > 0 && wall.imageHeight > 0
        ? wall.imageHeight / wall.imageWidth
        : 4 / 3;
    const imageHeight = Math.round(POSTER_WIDTH * aspectRatio);

    return (
      <View
        ref={ref}
        collapsable={false}
        style={[styles.poster, { width: POSTER_WIDTH }]}
      >
        <View
          style={[
            styles.imageStage,
            { width: POSTER_WIDTH, height: imageHeight },
          ]}
        >
          <Image
            source={{ uri: wall.imageUri }}
            style={styles.image}
            resizeMode="contain"
            fadeDuration={0}
          />
          <HoldOverlay
            width={POSTER_WIDTH}
            height={imageHeight}
            holds={holds}
            steps={route.steps}
            mode="view"
            dimmingEnabled={dimmingEnabled}
          />
        </View>

        <View style={styles.banner}>
          <View style={styles.headerRow}>
            <View style={styles.titleBlock}>
              <Text style={styles.routeName} numberOfLines={2}>
                {route.name}
              </Text>
              <Text style={styles.metaText}>
                {ROUTE_TYPE_LABELS[route.type]} ·{' '}
                {FOOT_RULE_LABELS[route.footRule]}
              </Text>
            </View>
            <View style={styles.gradePill}>
              <Text style={styles.gradeText}>{route.gradeFont}</Text>
            </View>
          </View>

          {route.notes ? (
            <Text style={styles.notesText} numberOfLines={3}>
              {route.notes}
            </Text>
          ) : null}

          <View style={styles.legendRow}>
            {LEGEND_ITEMS.map((item) => (
              <View key={item.key} style={styles.legendItem}>
                {item.color ? (
                  <View
                    style={[styles.legendDot, { backgroundColor: item.color }]}
                  />
                ) : (
                  <Text style={styles.legendSymbol}>{item.symbol}</Text>
                )}
                <Text style={styles.legendLabel}>{item.label}</Text>
              </View>
            ))}
          </View>
        </View>
      </View>
    );
  }
);

ExportPoster.displayName = 'ExportPoster';

const styles = StyleSheet.create({
  poster: {
    backgroundColor: '#0B0F17',
    overflow: 'hidden',
  },
  imageStage: {
    position: 'relative',
    backgroundColor: '#0B0F17',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  banner: {
    backgroundColor: '#0B0F17',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderTopColor: '#273248',
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  titleBlock: {
    flex: 1,
    gap: 4,
  },
  routeName: {
    color: '#F8FAFC',
    fontSize: 22,
    fontWeight: '700',
  },
  metaText: {
    color: '#94A3B8',
    fontSize: 14,
    fontWeight: '500',
  },
  gradePill: {
    backgroundColor: '#38BDF8',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
  gradeText: {
    color: '#0B0F17',
    fontSize: 18,
    fontWeight: '800',
  },
  notesText: {
    color: '#CBD5E1',
    fontSize: 13,
    lineHeight: 18,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#1C2536',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendSymbol: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '800',
  },
  legendLabel: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '600',
  },
});
