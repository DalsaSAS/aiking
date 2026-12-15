import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { Hold, NormalizedPoint, RouteStep, Wall } from '@/types/climbing';
import {
  computeWallHoldScale,
  findHoldAtPoint,
  simplifyPolygonRDP,
} from '@/utils/geometry';

import { HoldOverlay } from './hold-overlay';

export type CanvasMode = 'view' | 'map_holds' | 'edit_route';
export type CanvasTool = 'navigate' | 'circle' | 'lasso' | 'tap_hold';

export interface WallCanvasProps {
  wall: Wall;
  holds: Hold[];
  steps?: RouteStep[];
  mode: CanvasMode;
  tool: CanvasTool;
  dimmingEnabled?: boolean;
  selectedHoldId?: string | null;
  selectedStepOrder?: number | null;
  onTapPoint?: (point: NormalizedPoint) => void;
  onTapHold?: (hold: Hold) => void;
  onCompleteLasso?: (points: NormalizedPoint[]) => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 6;

function clampNumber(value: number, min: number, max: number): number {
  'worklet';
  return Math.min(max, Math.max(min, value));
}

function clampTranslation(
  tx: number,
  ty: number,
  currentScale: number,
  rw: number,
  rh: number,
  cw: number,
  ch: number
): { x: number; y: number } {
  'worklet';
  const maxTx = Math.max(0, (rw * currentScale - cw) / 2);
  const maxTy = Math.max(0, (rh * currentScale - ch) / 2);
  return {
    x: clampNumber(tx, -maxTx, maxTx),
    y: clampNumber(ty, -maxTy, maxTy),
  };
}

function toStageNormalizedPoint(
  ex: number,
  ey: number,
  offsetX: number,
  offsetY: number,
  rw: number,
  rh: number,
  tx: number,
  ty: number,
  currentScale: number,
  clampOutside: boolean
): NormalizedPoint | null {
  'worklet';
  if (rw <= 0 || rh <= 0 || currentScale <= 0) {
    return null;
  }
  const lx = (ex - offsetX - tx - rw / 2) / currentScale + rw / 2;
  const ly = (ey - offsetY - ty - rh / 2) / currentScale + rh / 2;

  if (!clampOutside && (lx < 0 || lx > rw || ly < 0 || ly > rh)) {
    return null;
  }

  return {
    x: clampNumber(lx / rw, 0, 1),
    y: clampNumber(ly / rh, 0, 1),
  };
}

export function WallCanvas({
  wall,
  holds,
  steps = [],
  mode,
  tool,
  dimmingEnabled = false,
  selectedHoldId = null,
  selectedStepOrder = null,
  onTapPoint,
  onTapHold,
  onCompleteLasso,
}: WallCanvasProps) {
  const reducedMotion = useReducedMotion();
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const holdScale = useMemo(() => computeWallHoldScale(holds), [holds]);

  const stageMetrics = useMemo(() => {
    const cw = containerSize.width;
    const ch = containerSize.height;
    if (cw <= 0 || ch <= 0) {
      return { cw: 0, ch: 0, rw: 0, rh: 0, offsetX: 0, offsetY: 0 };
    }

    const imageAspect =
      wall.imageWidth > 0 && wall.imageHeight > 0
        ? wall.imageWidth / wall.imageHeight
        : cw / ch;
    const containerAspect = cw / ch;

    const rw = imageAspect > containerAspect ? cw : ch * imageAspect;
    const rh = imageAspect > containerAspect ? cw / imageAspect : ch;

    return {
      cw,
      ch,
      rw,
      rh,
      offsetX: (cw - rw) / 2,
      offsetY: (ch - rh) / 2,
    };
  }, [containerSize.height, containerSize.width, wall.imageHeight, wall.imageWidth]);

  const scale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);

  const savedScale = useSharedValue(1);
  const savedTranslateX = useSharedValue(0);
  const savedTranslateY = useSharedValue(0);
  const pinchFocalX = useSharedValue(0);
  const pinchFocalY = useSharedValue(0);

  const cwSv = useSharedValue(0);
  const chSv = useSharedValue(0);
  const rwSv = useSharedValue(0);
  const rhSv = useSharedValue(0);
  const offsetXSv = useSharedValue(0);
  const offsetYSv = useSharedValue(0);

  const lassoPointsSv = useSharedValue<NormalizedPoint[]>([]);
  const activeLassoPathSv = useSharedValue<string>('M 0 0');
  const lassoMinStepSqSv = useSharedValue<number>(
    holdScale.lassoMinStep * holdScale.lassoMinStep
  );

  useEffect(() => {
    lassoMinStepSqSv.set(holdScale.lassoMinStep * holdScale.lassoMinStep);
  }, [holdScale.lassoMinStep, lassoMinStepSqSv]);

  useEffect(() => {
    cwSv.set(stageMetrics.cw);
    chSv.set(stageMetrics.ch);
    rwSv.set(stageMetrics.rw);
    rhSv.set(stageMetrics.rh);
    offsetXSv.set(stageMetrics.offsetX);
    offsetYSv.set(stageMetrics.offsetY);
  }, [
    chSv,
    cwSv,
    offsetXSv,
    offsetYSv,
    rhSv,
    rwSv,
    stageMetrics.ch,
    stageMetrics.cw,
    stageMetrics.offsetX,
    stageMetrics.offsetY,
    stageMetrics.rh,
    stageMetrics.rw,
  ]);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setContainerSize((prev) =>
      prev.width === width && prev.height === height ? prev : { width, height }
    );
  }, []);

  const handleTapOnJS = useCallback(
    (point: NormalizedPoint) => {
      if (
        tool !== 'circle' &&
        tool !== 'tap_hold' &&
        mode !== 'view' &&
        !(mode === 'map_holds' && tool === 'navigate')
      ) {
        return;
      }

      const hitHold = findHoldAtPoint(point, holds);
      if (hitHold && onTapHold) {
        void Haptics.selectionAsync();
        onTapHold(hitHold);
        return;
      }

      if (onTapPoint) {
        void Haptics.selectionAsync();
        onTapPoint(point);
      }
    },
    [holds, mode, onTapHold, onTapPoint, tool]
  );

  const handleLassoOnJS = useCallback(
    (rawPoints: NormalizedPoint[]) => {
      if (rawPoints.length < 3) {
        return;
      }
      const simplified = simplifyPolygonRDP(rawPoints, holdScale.lassoEpsilon);
      if (simplified.length < 3) {
        return;
      }
      void Haptics.selectionAsync();
      onCompleteLasso?.(simplified);
    },
    [holdScale.lassoEpsilon, onCompleteLasso]
  );

  const pinchGesture = useMemo(
    () =>
      Gesture.Pinch()
        .onStart((e) => {
          savedScale.set(scale.get());
          savedTranslateX.set(translateX.get());
          savedTranslateY.set(translateY.get());
          pinchFocalX.set(e.focalX);
          pinchFocalY.set(e.focalY);
        })
        .onUpdate((e) => {
          const rw = rwSv.get();
          const rh = rhSv.get();
          const cw = cwSv.get();
          const ch = chSv.get();
          if (rw <= 0 || rh <= 0) return;

          const startScale = savedScale.get();
          const nextScale = clampNumber(
            startScale * e.scale,
            MIN_SCALE,
            MAX_SCALE
          );

          const stageCx = offsetXSv.get() + rw / 2;
          const stageCy = offsetYSv.get() + rh / 2;
          const dx0 = pinchFocalX.get() - stageCx;
          const dy0 = pinchFocalY.get() - stageCy;
          const dx = e.focalX - stageCx;
          const dy = e.focalY - stageCy;

          const rawTx =
            dx - ((dx0 - savedTranslateX.get()) / startScale) * nextScale;
          const rawTy =
            dy - ((dy0 - savedTranslateY.get()) / startScale) * nextScale;

          const clamped = clampTranslation(
            rawTx,
            rawTy,
            nextScale,
            rw,
            rh,
            cw,
            ch
          );

          scale.set(nextScale);
          translateX.set(clamped.x);
          translateY.set(clamped.y);
        }),
    [
      chSv,
      cwSv,
      offsetXSv,
      offsetYSv,
      pinchFocalX,
      pinchFocalY,
      rhSv,
      rwSv,
      savedScale,
      savedTranslateX,
      savedTranslateY,
      scale,
      translateX,
      translateY,
    ]
  );

  const panGesture = useMemo(() => {
    const isLasso = tool === 'lasso';
    const base = Gesture.Pan().minDistance(isLasso ? 2 : 4);
    if (isLasso) {
      base.maxPointers(1);
    }

    return base
      .onStart((e) => {
        if (isLasso) {
          const rw = rwSv.get();
          const rh = rhSv.get();
          const pt = toStageNormalizedPoint(
            e.x,
            e.y,
            offsetXSv.get(),
            offsetYSv.get(),
            rw,
            rh,
            translateX.get(),
            translateY.get(),
            scale.get(),
            true
          );
          if (!pt) return;
          lassoPointsSv.set([pt]);
          activeLassoPathSv.set(`M ${pt.x * rw} ${pt.y * rh}`);
        } else {
          savedTranslateX.set(translateX.get());
          savedTranslateY.set(translateY.get());
        }
      })
      .onUpdate((e) => {
        if (isLasso) {
          const rw = rwSv.get();
          const rh = rhSv.get();
          const pt = toStageNormalizedPoint(
            e.x,
            e.y,
            offsetXSv.get(),
            offsetYSv.get(),
            rw,
            rh,
            translateX.get(),
            translateY.get(),
            scale.get(),
            true
          );
          if (!pt) return;

          const currentPoints = lassoPointsSv.get();
          const last = currentPoints[currentPoints.length - 1];
          if (last) {
            const dx = pt.x - last.x;
            const dy = pt.y - last.y;
            if (dx * dx + dy * dy < lassoMinStepSqSv.get()) {
              return;
            }
          }

          lassoPointsSv.set([...currentPoints, pt]);
          const prevPath = activeLassoPathSv.get();
          const cmd =
            prevPath && prevPath !== 'M 0 0'
              ? `${prevPath} L ${pt.x * rw} ${pt.y * rh}`
              : `M ${pt.x * rw} ${pt.y * rh}`;
          activeLassoPathSv.set(cmd);
        } else {
          const clamped = clampTranslation(
            savedTranslateX.get() + e.translationX,
            savedTranslateY.get() + e.translationY,
            scale.get(),
            rwSv.get(),
            rhSv.get(),
            cwSv.get(),
            chSv.get()
          );
          translateX.set(clamped.x);
          translateY.set(clamped.y);
        }
      })
      .onEnd(() => {
        if (isLasso) {
          const captured = lassoPointsSv.get();
          lassoPointsSv.set([]);
          activeLassoPathSv.set('M 0 0');
          if (captured.length >= 3) {
            scheduleOnRN(handleLassoOnJS, captured);
          }
        }
      })
      .onFinalize(() => {
        if (isLasso) {
          lassoPointsSv.set([]);
          activeLassoPathSv.set('M 0 0');
        }
      });
  }, [
    activeLassoPathSv,
    chSv,
    cwSv,
    handleLassoOnJS,
    lassoMinStepSqSv,
    lassoPointsSv,
    offsetXSv,
    offsetYSv,
    rhSv,
    rwSv,
    savedTranslateX,
    savedTranslateY,
    scale,
    tool,
    translateX,
    translateY,
  ]);

  const doubleTapGesture = useMemo(
    () =>
      Gesture.Tap()
        .numberOfTaps(2)
        .maxDistance(16)
        .onEnd((_e, success) => {
          if (!success) return;
          const springConfig = {
            duration: 300,
            dampingRatio: 0.8,
            reduceMotion: reducedMotion
              ? ReduceMotion.Always
              : ReduceMotion.System,
          };
          scale.set(withSpring(1, springConfig));
          translateX.set(withSpring(0, springConfig));
          translateY.set(withSpring(0, springConfig));
        }),
    [reducedMotion, scale, translateX, translateY]
  );

  const singleTapGesture = useMemo(
    () =>
      Gesture.Tap()
        .numberOfTaps(1)
        .maxDistance(10)
        .onEnd((e, success) => {
          if (!success) return;
          const pt = toStageNormalizedPoint(
            e.x,
            e.y,
            offsetXSv.get(),
            offsetYSv.get(),
            rwSv.get(),
            rhSv.get(),
            translateX.get(),
            translateY.get(),
            scale.get(),
            false
          );
          if (!pt) return;
          scheduleOnRN(handleTapOnJS, pt);
        }),
    [
      handleTapOnJS,
      offsetXSv,
      offsetYSv,
      rhSv,
      rwSv,
      scale,
      translateX,
      translateY,
    ]
  );

  const composedGesture = useMemo(() => {
    const navigationGesture = Gesture.Simultaneous(pinchGesture, panGesture);
    const tapGestures = Gesture.Exclusive(doubleTapGesture, singleTapGesture);
    return Gesture.Simultaneous(navigationGesture, tapGestures);
  }, [doubleTapGesture, panGesture, pinchGesture, singleTapGesture]);

  const animatedStageStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.get() },
      { translateY: translateY.get() },
      { scale: scale.get() },
    ],
  }));

  return (
    <GestureDetector gesture={composedGesture}>
      <View style={styles.container} onLayout={handleLayout}>
        {stageMetrics.rw > 0 && stageMetrics.rh > 0 ? (
          <Animated.View
            style={[
              styles.stage,
              {
                width: stageMetrics.rw,
                height: stageMetrics.rh,
              },
              animatedStageStyle,
            ]}
          >
            <Image
              source={{ uri: wall.imageUri }}
              style={styles.image}
              contentFit="contain"
              transition={120}
            />
            <HoldOverlay
              width={stageMetrics.rw}
              height={stageMetrics.rh}
              holds={holds}
              steps={steps}
              mode={mode}
              dimmingEnabled={dimmingEnabled}
              selectedHoldId={selectedHoldId}
              selectedStepOrder={selectedStepOrder}
              strokeScale={holdScale.strokeFactor}
              activeLassoPath={activeLassoPathSv}
            />
          </Animated.View>
        ) : null}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  stage: {
    position: 'relative',
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
  },
});
