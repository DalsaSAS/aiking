import React, { useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedProps,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { G, Path, Text as SvgText } from 'react-native-svg';

import {
  DIMMING_OVERLAY_OPACITY,
  MATCH_RULE_SYMBOLS,
  STEP_LIMB_TAGS,
  WALL_LEFT_ID,
  WALL_SECONDARY_ID,
} from '@/constants';
import { HOLD_ROLE_COLORS } from '@/theme';
import type {
  Hold,
  HoldGeometry,
  NormalizedPoint,
  RouteStep,
  StepRole,
} from '@/types/climbing';
import {
  computeWallHoldScale,
  freehandPointsToSvgPath,
  geometryToSvgPath,
  getGeometryCentroid,
  groupStepsByHoldId,
  layoutHoldBadges,
  type RectBox,
} from '@/utils/geometry';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const SELECTED_RING_COLOR = '#FACC15';
const LASSO_STROKE_COLOR = '#38BDF8';

export type HoldOverlayMode = 'view' | 'map_holds' | 'edit_route';

export interface WallStageRect {
  x: number;
  width: number;
  height: number;
}

export interface HoldOverlayProps {
  width: number;
  height: number;
  leftRect?: WallStageRect | null;
  primaryRect?: WallStageRect;
  secondaryRect?: WallStageRect | null;
  holds: readonly Hold[];
  steps?: readonly RouteStep[];
  mode?: HoldOverlayMode;
  dimmingEnabled?: boolean;
  selectedHoldId?: string | null;
  selectedStepOrder?: number | null;
  strokeScale?: number;
  activeLassoPoints?: readonly NormalizedPoint[];
  activeLassoSvgPath?: string;
  activeLassoPath?: SharedValue<string>;
}

interface BadgeSpec {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  color: string;
  highlighted: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toClosedFreehandPath(
  points: readonly NormalizedPoint[],
  width: number,
  height: number,
  offsetX = 0
): string {
  const base = freehandPointsToSvgPath(points, width, height, offsetX, 0);
  if (!base) {
    return '';
  }
  return points.length >= 3 ? `${base} Z` : base;
}

function resolvePrimaryRole(
  holdSteps: readonly RouteStep[],
  selectedStepOrder?: number | null
): StepRole {
  if (selectedStepOrder != null) {
    const selected = holdSteps.find((s) => s.stepOrder === selectedStepOrder);
    if (selected) {
      return selected.role;
    }
  }
  return holdSteps[0]?.role ?? 'hand';
}

function buildBadgeLabel(holdSteps: readonly RouteStep[]): string {
  const tokens: string[] = [];
  for (const step of holdSteps) {
    if (step.role === 'finish' && step.topGrade) {
      tokens.push(step.topGrade);
    } else if (step.stepOrder > 0) {
      tokens.push(String(step.stepOrder));
    }
  }
  const orderText = tokens.join(' · ');
  const extras: string[] = [];

  for (const step of holdSteps) {
    const limbTag = STEP_LIMB_TAGS[step.limb];
    const matchSym = MATCH_RULE_SYMBOLS[step.matchRule];
    if (limbTag && !extras.includes(limbTag)) {
      extras.push(limbTag);
    }
    if (matchSym && !extras.includes(matchSym)) {
      extras.push(matchSym);
    }
  }

  const extrasText = extras.join(' ');
  if (orderText && extrasText) {
    return `${orderText} ${extrasText}`;
  }
  return orderText || extrasText;
}

function getGeometryRect(
  geometry: HoldGeometry,
  width: number,
  height: number,
  offsetX = 0
): RectBox {
  const centroid = getGeometryCentroid(geometry);
  const cx = offsetX + centroid.x * width;
  const cy = centroid.y * height;

  if (geometry.type === 'circle') {
    const rx = geometry.r * width;
    const ry = geometry.r * height;
    return {
      left: cx - rx,
      top: cy - ry,
      right: cx + rx,
      bottom: cy + ry,
    };
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of geometry.points) {
    const px = offsetX + point.x * width;
    const py = point.y * height;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { left: cx, top: cy, right: cx, bottom: cy };
  }

  return { left: minX, top: minY, right: maxX, bottom: maxY };
}

function measureBadgeSize(
  label: string,
  scale: number
): { width: number; height: number } {
  const height = 8.2 * scale;
  const charWidth = 3.7 * scale;
  const width = Math.max(8 * scale, label.length * charWidth + 3 * scale);
  return { width, height };
}

const AnimatedLassoLayer = React.memo(function AnimatedLassoLayer({
  activeLassoPath,
  haloWidth,
  strokeWidth,
}: {
  activeLassoPath: SharedValue<string>;
  haloWidth: number;
  strokeWidth: number;
}) {
  const animatedProps = useAnimatedProps(() => {
    const d = activeLassoPath.get();
    return {
      d: d || 'M 0 0',
    };
  });

  return (
    <>
      <AnimatedPath
        animatedProps={animatedProps}
        fill="none"
        stroke={HOLD_ROLE_COLORS.halo}
        strokeWidth={haloWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <AnimatedPath
        animatedProps={animatedProps}
        fill="none"
        stroke={LASSO_STROKE_COLOR}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  );
});

export const HoldOverlay = React.memo(function HoldOverlay({
  width,
  height,
  leftRect = null,
  primaryRect: primaryRectProp,
  secondaryRect = null,
  holds,
  steps = [],
  mode = 'view',
  dimmingEnabled = false,
  selectedHoldId = null,
  selectedStepOrder = null,
  strokeScale,
  activeLassoPoints,
  activeLassoSvgPath,
  activeLassoPath,
}: HoldOverlayProps) {
  const showAllHolds = mode === 'map_holds' || mode === 'edit_route';
  const primaryRect = useMemo<WallStageRect>(
    () => primaryRectProp ?? { x: 0, width, height },
    [height, primaryRectProp, width]
  );
  const resolveWallRect = useCallback(
    (wallId?: number): WallStageRect | null => {
      if (wallId === WALL_LEFT_ID) {
        return leftRect;
      }
      if (wallId === WALL_SECONDARY_ID) {
        return secondaryRect;
      }
      return primaryRect;
    },
    [leftRect, primaryRect, secondaryRect]
  );
  const badgeScale = useMemo(
    () =>
      primaryRect.width > 0
        ? clamp(primaryRect.width / 380, 0.8, 1.25)
        : 1,
    [primaryRect.width]
  );
  const effectiveStrokeScale = useMemo(() => {
    const baseFactor = strokeScale ?? computeWallHoldScale(holds).strokeFactor;
    const widthFactor =
      primaryRect.width > 0 ? clamp(primaryRect.width / 380, 0.75, 1.35) : 1;
    return clamp(baseFactor * widthFactor, 0.38, 1.35);
  }, [holds, primaryRect.width, strokeScale]);

  const holdMap = useMemo(() => {
    const map = new Map<string, Hold>();
    for (const hold of holds) {
      map.set(hold.id, hold);
    }
    return map;
  }, [holds]);

  const groupedSteps = useMemo(() => groupStepsByHoldId(steps), [steps]);

  const freehandSteps = useMemo(
    () =>
      steps.filter(
        (step) =>
          !step.holdId && step.freehandPath && step.freehandPath.length >= 2
      ),
    [steps]
  );

  const dimmingPath = useMemo(() => {
    if (!dimmingEnabled || width <= 0 || height <= 0) {
      return '';
    }

    const segments: string[] = [`M 0 0 H ${width} V ${height} H 0 Z`];

    for (const holdId of Object.keys(groupedSteps)) {
      const hold = holdMap.get(holdId);
      if (!hold) continue;
      const rect = resolveWallRect(hold.wallId);
      if (!rect) continue;
      const hole = geometryToSvgPath(
        hold.geometry,
        rect.width,
        rect.height,
        rect.x,
        0
      );
      if (hole) segments.push(hole);
    }

    if (selectedHoldId && !groupedSteps[selectedHoldId]) {
      const selectedHold = holdMap.get(selectedHoldId);
      if (selectedHold) {
        const rect = resolveWallRect(selectedHold.wallId);
        if (rect) {
          const hole = geometryToSvgPath(
            selectedHold.geometry,
            rect.width,
            rect.height,
            rect.x,
            0
          );
          if (hole) segments.push(hole);
        }
      }
    }

    for (const step of freehandSteps) {
      if (step.freehandPath && step.freehandPath.length >= 3) {
        const rect = resolveWallRect(step.wallId);
        if (!rect) continue;
        const hole = toClosedFreehandPath(
          step.freehandPath,
          rect.width,
          rect.height,
          rect.x
        );
        if (hole) segments.push(hole);
      }
    }

    return segments.join(' ');
  }, [
    dimmingEnabled,
    freehandSteps,
    groupedSteps,
    height,
    holdMap,
    resolveWallRect,
    selectedHoldId,
    width,
  ]);

  const unselectedMappedHolds = useMemo(() => {
    if (!showAllHolds || width <= 0 || height <= 0) {
      return [];
    }

    return holds
      .filter((hold) => !groupedSteps[hold.id] && hold.id !== selectedHoldId)
      .map((hold) => {
        const rect = resolveWallRect(hold.wallId);
        if (!rect) {
          return { id: hold.id, path: '' };
        }
        return {
          id: hold.id,
          path: geometryToSvgPath(hold.geometry, rect.width, rect.height, rect.x, 0),
        };
      })
      .filter((item) => item.path.length > 0);
  }, [
    groupedSteps,
    height,
    holds,
    resolveWallRect,
    selectedHoldId,
    showAllHolds,
    width,
  ]);

  const activeHoldItems = useMemo(() => {
    if (width <= 0 || height <= 0) {
      return [];
    }

    const items: Array<{
      holdId: string;
      path: string;
      color: string;
      isSelected: boolean;
      bounds: RectBox;
      label: string;
    }> = [];

    for (const [holdId, holdSteps] of Object.entries(groupedSteps)) {
      const hold = holdMap.get(holdId);
      if (!hold || holdSteps.length === 0) continue;

      const rect = resolveWallRect(hold.wallId);
      if (!rect) continue;
      const path = geometryToSvgPath(
        hold.geometry,
        rect.width,
        rect.height,
        rect.x,
        0
      );
      if (!path) continue;

      const role = resolvePrimaryRole(holdSteps, selectedStepOrder);
      const color = HOLD_ROLE_COLORS[role];
      const isSelected =
        holdId === selectedHoldId ||
        (selectedStepOrder != null &&
          selectedStepOrder > 0 &&
          holdSteps.some((s) => s.stepOrder === selectedStepOrder));

      const bounds = getGeometryRect(
        hold.geometry,
        rect.width,
        rect.height,
        rect.x
      );
      const label = buildBadgeLabel(holdSteps);

      items.push({ holdId, path, color, isSelected, bounds, label });
    }

    return items;
  }, [
    groupedSteps,
    height,
    holdMap,
    resolveWallRect,
    selectedHoldId,
    selectedStepOrder,
    width,
  ]);

  const freehandItems = useMemo(() => {
    if (width <= 0 || height <= 0) {
      return [];
    }

    return freehandSteps
      .map((step) => {
        const points = step.freehandPath!;
        const rect = resolveWallRect(step.wallId);
        if (!rect) return null;
        const path = toClosedFreehandPath(
          points,
          rect.width,
          rect.height,
          rect.x
        );
        if (!path) return null;

        const color = HOLD_ROLE_COLORS[step.role];
        const isSelected =
          selectedStepOrder != null &&
          selectedStepOrder > 0 &&
          step.stepOrder === selectedStepOrder;
        const bounds = getGeometryRect(
          { type: 'polygon', points },
          rect.width,
          rect.height,
          rect.x
        );
        const label = buildBadgeLabel([step]);

        return {
          id: step.id,
          path,
          color,
          isSelected,
          bounds,
          label,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [
    freehandSteps,
    height,
    resolveWallRect,
    selectedStepOrder,
    width,
  ]);

  const allBadges = useMemo<BadgeSpec[]>(() => {
    if (width <= 0 || height <= 0) {
      return [];
    }

    const obstacles: RectBox[] = [
      ...activeHoldItems.map((item) => item.bounds),
      ...freehandItems.map((item) => item.bounds),
    ];

    const draftBadges: Array<{
      key: string;
      anchorBounds: RectBox;
      width: number;
      height: number;
      label: string;
      color: string;
      highlighted: boolean;
    }> = [];

    for (const item of activeHoldItems) {
      if (!item.label) continue;
      const size = measureBadgeSize(item.label, badgeScale);
      draftBadges.push({
        key: `badge-${item.holdId}`,
        anchorBounds: item.bounds,
        width: size.width,
        height: size.height,
        label: item.label,
        color: item.color,
        highlighted: item.isSelected,
      });
    }

    for (const item of freehandItems) {
      if (!item.label) continue;
      const size = measureBadgeSize(item.label, badgeScale);
      draftBadges.push({
        key: `freehand-badge-${item.id}`,
        anchorBounds: item.bounds,
        width: size.width,
        height: size.height,
        label: item.label,
        color: item.color,
        highlighted: item.isSelected,
      });
    }

    const laidOut = layoutHoldBadges(
      draftBadges,
      obstacles,
      width,
      height,
      1.1 * badgeScale,
      2 * badgeScale
    );

    const posMap = new Map(laidOut.map((pos) => [pos.key, pos]));
    return draftBadges.map((b) => {
      const pos = posMap.get(b.key);
      return {
        key: b.key,
        x: pos?.x ?? (b.anchorBounds.left + b.anchorBounds.right) / 2,
        y: pos?.y ?? b.anchorBounds.top,
        width: b.width,
        height: b.height,
        label: b.label,
        color: b.color,
        highlighted: b.highlighted,
      };
    });
  }, [activeHoldItems, badgeScale, freehandItems, height, width]);

  const selectedUnassignedHoldPath = useMemo(() => {
    if (
      !selectedHoldId ||
      groupedSteps[selectedHoldId] ||
      width <= 0 ||
      height <= 0
    ) {
      return '';
    }
    const hold = holdMap.get(selectedHoldId);
    if (!hold) return '';
    const rect = resolveWallRect(hold.wallId);
    if (!rect) return '';
    return geometryToSvgPath(hold.geometry, rect.width, rect.height, rect.x, 0);
  }, [
    groupedSteps,
    height,
    holdMap,
    resolveWallRect,
    selectedHoldId,
    width,
  ]);

  const staticLassoSvgPath = useMemo(() => {
    if (activeLassoSvgPath) {
      return activeLassoSvgPath;
    }
    if (!activeLassoPoints || activeLassoPoints.length === 0) {
      return '';
    }
    return freehandPointsToSvgPath(activeLassoPoints, width, height);
  }, [activeLassoPoints, activeLassoSvgPath, height, width]);

  if (width <= 0 || height <= 0) {
    return null;
  }

  const fontSize = 6.2 * badgeScale;
  const unselectedHaloWidth = Math.max(1.1, 2.4 * effectiveStrokeScale);
  const unselectedStrokeWidth = Math.max(0.6, 1.2 * effectiveStrokeScale);
  const unselectedDash = `${(3.2 * effectiveStrokeScale).toFixed(1)} ${(3.2 * effectiveStrokeScale).toFixed(1)}`;
  const selectedHaloWidth = Math.max(1.2, 2.6 * effectiveStrokeScale);
  const selectedStrokeWidth = Math.max(0.7, 1.3 * effectiveStrokeScale);
  const activeRingWidth = Math.max(2.0, 2.8 * effectiveStrokeScale);
  const activeHaloWidth = Math.max(1.3, 1.9 * effectiveStrokeScale);
  const activeStrokeWidth = Math.max(0.85, 1.25 * effectiveStrokeScale);
  const lassoHaloWidth = unselectedHaloWidth;
  const lassoStrokeWidth = unselectedStrokeWidth;

  return (
    <View style={[styles.container, { width, height }]} pointerEvents="none">
      <Svg width={width} height={height}>
        {dimmingPath ? (
          <Path
            d={dimmingPath}
            fill={HOLD_ROLE_COLORS.halo}
            fillOpacity={DIMMING_OVERLAY_OPACITY}
            fillRule="evenodd"
          />
        ) : null}

        {unselectedMappedHolds.map((item) => (
          <G key={`unselected-${item.id}`}>
            <Path
              d={item.path}
              fill="rgba(255, 255, 255, 0.06)"
              stroke={HOLD_ROLE_COLORS.halo}
              strokeOpacity={0.55}
              strokeWidth={unselectedHaloWidth}
              strokeDasharray={mode === 'map_holds' ? undefined : unselectedDash}
            />
            <Path
              d={item.path}
              fill="none"
              stroke={mode === 'map_holds' ? LASSO_STROKE_COLOR : HOLD_ROLE_COLORS.haloLight}
              strokeOpacity={mode === 'map_holds' ? 0.85 : 0.65}
              strokeWidth={unselectedStrokeWidth}
              strokeDasharray={mode === 'map_holds' ? undefined : unselectedDash}
            />
          </G>
        ))}

        {selectedUnassignedHoldPath ? (
          <G>
            <Path
              d={selectedUnassignedHoldPath}
              fill="rgba(250, 204, 21, 0.16)"
              stroke={HOLD_ROLE_COLORS.halo}
              strokeWidth={selectedHaloWidth}
            />
            <Path
              d={selectedUnassignedHoldPath}
              fill="none"
              stroke={SELECTED_RING_COLOR}
              strokeWidth={selectedStrokeWidth}
            />
          </G>
        ) : null}

        {activeHoldItems.map((item) => (
          <G key={`active-${item.holdId}`}>
            {item.isSelected ? (
              <Path
                d={item.path}
                fill="none"
                stroke={SELECTED_RING_COLOR}
                strokeOpacity={0.95}
                strokeWidth={activeRingWidth}
              />
            ) : null}
            <Path
              d={item.path}
              fill="none"
              stroke={HOLD_ROLE_COLORS.halo}
              strokeWidth={item.isSelected ? activeHaloWidth * 1.1 : activeHaloWidth}
            />
            <Path
              d={item.path}
              fill="none"
              stroke={item.color}
              strokeWidth={item.isSelected ? activeStrokeWidth * 1.15 : activeStrokeWidth}
            />
          </G>
        ))}

        {freehandItems.map((item) => (
          <G key={`freehand-${item.id}`}>
            {item.isSelected ? (
              <Path
                d={item.path}
                fill="none"
                stroke={SELECTED_RING_COLOR}
                strokeOpacity={0.95}
                strokeWidth={activeRingWidth}
              />
            ) : null}
            <Path
              d={item.path}
              fill="none"
              stroke={HOLD_ROLE_COLORS.halo}
              strokeWidth={activeHaloWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Path
              d={item.path}
              fill="none"
              stroke={item.color}
              strokeWidth={activeStrokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </G>
        ))}

        {staticLassoSvgPath ? (
          <G>
            <Path
              d={staticLassoSvgPath}
              fill="none"
              stroke={HOLD_ROLE_COLORS.halo}
              strokeWidth={lassoHaloWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Path
              d={staticLassoSvgPath}
              fill="none"
              stroke={LASSO_STROKE_COLOR}
              strokeWidth={lassoStrokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </G>
        ) : null}

        {activeLassoPath ? (
          <AnimatedLassoLayer
            activeLassoPath={activeLassoPath}
            haloWidth={lassoHaloWidth}
            strokeWidth={lassoStrokeWidth}
          />
        ) : null}

        {allBadges.map((badge) => {
          const textY = badge.y + fontSize * 0.35;
          const textColor = badge.highlighted
            ? SELECTED_RING_COLOR
            : HOLD_ROLE_COLORS.haloLight;
          return (
            <G key={badge.key}>
              <SvgText
                x={badge.x}
                y={textY}
                fill="none"
                stroke={HOLD_ROLE_COLORS.halo}
                strokeWidth={Math.max(1.6, 2.2 * badgeScale)}
                strokeLinejoin="round"
                fontSize={fontSize}
                fontWeight="800"
                textAnchor="middle"
              >
                {badge.label}
              </SvgText>
              <SvgText
                x={badge.x}
                y={textY}
                fill={textColor}
                fontSize={fontSize}
                fontWeight="800"
                textAnchor="middle"
              >
                {badge.label}
              </SvgText>
            </G>
          );
        })}
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
});
