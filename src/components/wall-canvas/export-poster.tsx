import { Image } from 'expo-image';
import React, { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FOOT_RULE_LABELS, ROUTE_TYPE_LABELS } from '@/constants';
import { HOLD_ROLE_COLORS } from '@/theme';
import type { Hold, RouteWithSteps, Wall } from '@/types/climbing';
import { formatRouteGrade } from '@/utils/font-grades';

import { HoldOverlay } from './hold-overlay';

export interface ExportPosterProps {
  wall: Wall;
  leftWall?: Wall | null;
  secondaryWall?: Wall | null;
  holds: Hold[];
  route: RouteWithSteps;
  dimmingEnabled?: boolean;
  onImagesLoaded?: () => void;
}

const POSTER_WIDTH = 720;
const WALL_GAP_PX = 3;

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
  { key: 'kneebar', label: 'Kneebar', color: HOLD_ROLE_COLORS.kneebar },
  { key: 'match', label: 'Accoppio', symbol: '=' },
  { key: 'no_match', label: 'No Accoppio', symbol: '≠' },
];

export const ExportPoster = React.forwardRef<
  React.ComponentRef<typeof View>,
  ExportPosterProps
>(
  (
    {
      wall,
      leftWall = null,
      secondaryWall = null,
      holds,
      route,
      dimmingEnabled = true,
      onImagesLoaded,
    },
    ref
  ) => {
    const hasLeft = Boolean(leftWall?.imageUri);
    const hasSecondary = Boolean(secondaryWall?.imageUri);
    const expectedImages = 1 + (hasLeft ? 1 : 0) + (hasSecondary ? 1 : 0);
    const loadedKeysRef = useRef<Set<string>>(new Set());
    const notifiedRef = useRef(false);
    const onImagesLoadedRef = useRef(onImagesLoaded);
    onImagesLoadedRef.current = onImagesLoaded;

    const imageSignature = `${leftWall?.imageUri ?? ''}|${wall.imageUri}|${secondaryWall?.imageUri ?? ''}`;

    useEffect(() => {
      loadedKeysRef.current.clear();
      notifiedRef.current = false;
    }, [imageSignature]);

    const markImageSettled = useCallback(
      (key: string) => {
        if (notifiedRef.current) {
          return;
        }
        loadedKeysRef.current.add(key);
        if (loadedKeysRef.current.size >= expectedImages) {
          notifiedRef.current = true;
          onImagesLoadedRef.current?.();
        }
      },
      [expectedImages]
    );
    const aspectLeft =
      hasLeft && leftWall && leftWall.imageWidth > 0 && leftWall.imageHeight > 0
        ? leftWall.imageWidth / leftWall.imageHeight
        : 0;
    const aspect1 =
      wall.imageWidth > 0 && wall.imageHeight > 0
        ? wall.imageWidth / wall.imageHeight
        : 4 / 3;
    const aspect2 =
      hasSecondary && secondaryWall && secondaryWall.imageWidth > 0 && secondaryWall.imageHeight > 0
        ? secondaryWall.imageWidth / secondaryWall.imageHeight
        : 0;
    const gapLeft = hasLeft ? WALL_GAP_PX : 0;
    const gapRight = hasSecondary ? WALL_GAP_PX : 0;
    const totalAspect = aspectLeft + aspect1 + aspect2;
    const imageHeight = Math.round((POSTER_WIDTH - gapLeft - gapRight) / totalAspect);
    const wLeft = hasLeft ? Math.max(1, Math.round(imageHeight * aspectLeft)) : 0;
    const w1 = hasSecondary
      ? Math.max(1, Math.round(imageHeight * aspect1))
      : Math.max(1, POSTER_WIDTH - wLeft - gapLeft);
    const x1 = wLeft + gapLeft;
    const x2 = x1 + w1 + gapRight;
    const w2 = hasSecondary ? Math.max(1, POSTER_WIDTH - x2) : 0;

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
          {hasLeft && leftWall && wLeft > 0 ? (
            <Image
              source={{ uri: leftWall.imageUri }}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: wLeft,
                height: imageHeight,
              }}
              contentFit="fill"
              cachePolicy="memory-disk"
              priority="high"
              transition={0}
              onLoad={() => markImageSettled('left')}
              onError={() => markImageSettled('left')}
            />
          ) : null}
          <Image
            source={{ uri: wall.imageUri }}
            style={{
              position: 'absolute',
              left: x1,
              top: 0,
              width: w1,
              height: imageHeight,
            }}
            contentFit="fill"
            cachePolicy="memory-disk"
            priority="high"
            transition={0}
            onLoad={() => markImageSettled('primary')}
            onError={() => markImageSettled('primary')}
          />
          {hasSecondary && secondaryWall && w2 > 0 ? (
            <Image
              source={{ uri: secondaryWall.imageUri }}
              style={{
                position: 'absolute',
                left: x2,
                top: 0,
                width: w2,
                height: imageHeight,
              }}
              contentFit="fill"
              cachePolicy="memory-disk"
              priority="high"
              transition={0}
              onLoad={() => markImageSettled('secondary')}
              onError={() => markImageSettled('secondary')}
            />
          ) : null}
          <HoldOverlay
            width={POSTER_WIDTH}
            height={imageHeight}
            leftRect={
              hasLeft && wLeft > 0
                ? { x: 0, width: wLeft, height: imageHeight }
                : null
            }
            primaryRect={{ x: x1, width: w1, height: imageHeight }}
            secondaryRect={
              hasSecondary && w2 > 0
                ? { x: x2, width: w2, height: imageHeight }
                : null
            }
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
                {route.setterName ? ` · Tracciatore: ${route.setterName}` : ''}
              </Text>
            </View>
            <View style={styles.gradePill}>
              <Text style={styles.gradeText}>
                {formatRouteGrade(route.gradeFont, route.secondaryGradeFont)}
              </Text>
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
