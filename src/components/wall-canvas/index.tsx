import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type LayoutChangeEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { WALL_LEFT_ID, WALL_PRIMARY_ID, WALL_SECONDARY_ID } from '@/constants';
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
  leftWall?: Wall | null;
  secondaryWall?: Wall | null;
  holds: Hold[];
  steps?: RouteStep[];
  mode: CanvasMode;
  tool: CanvasTool;
  dimmingEnabled?: boolean;
  selectedHoldId?: string | null;
  selectedStepOrder?: number | null;
  onTapPoint?: (point: NormalizedPoint, wallId: number) => void;
  onTapHold?: (hold: Hold) => void;
  onCompleteLasso?: (points: NormalizedPoint[], wallId: number) => void;
  onSwipeNext?: () => void;
  onSwipePrev?: () => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 6;
const WALL_GAP_PX = 3;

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

function toStagePixelPoint(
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
): { x: number; y: number } | null {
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
    x: clampNumber(lx, 0, rw),
    y: clampNumber(ly, 0, rh),
  };
}

export function WallCanvas({
  wall,
  leftWall = null,
  secondaryWall = null,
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
  onSwipeNext,
  onSwipePrev,
}: WallCanvasProps) {
  const reducedMotion = useReducedMotion();
  const containerRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [webLassoPath, setWebLassoPath] = useState('');
  const [webZoomScale, setWebZoomScale] = useState(1);
  const holdScale = useMemo(() => computeWallHoldScale(holds), [holds]);
  const hasLeft = Boolean(leftWall?.imageUri);
  const hasSecondary = Boolean(secondaryWall?.imageUri);

  const stageMetrics = useMemo(() => {
    const cw = containerSize.width;
    const ch = containerSize.height;
    if (cw <= 0 || ch <= 0) {
      return {
        cw: 0,
        ch: 0,
        rw: 0,
        rh: 0,
        offsetX: 0,
        offsetY: 0,
        wLeft: 0,
        gapLeft: 0,
        x1: 0,
        w1: 0,
        gapRight: 0,
        x2: 0,
        w2: 0,
      };
    }

    const aspect1 =
      wall.imageWidth > 0 && wall.imageHeight > 0
        ? wall.imageWidth / wall.imageHeight
        : cw / ch;

    const aspectLeft =
      hasLeft && leftWall
        ? leftWall.imageWidth > 0 && leftWall.imageHeight > 0
          ? leftWall.imageWidth / leftWall.imageHeight
          : 0.25
        : 0;
    const aspect2 =
      hasSecondary && secondaryWall
        ? secondaryWall.imageWidth > 0 && secondaryWall.imageHeight > 0
          ? secondaryWall.imageWidth / secondaryWall.imageHeight
          : 0.25
        : 0;

    const gapLeft = hasLeft ? WALL_GAP_PX : 0;
    const gapRight = hasSecondary ? WALL_GAP_PX : 0;
    const totalAspect = aspectLeft + aspect1 + aspect2;
    const availW = Math.max(10, cw - gapLeft - gapRight);
    const rh = Math.min(ch, availW / totalAspect);
    const wLeft = hasLeft ? rh * aspectLeft : 0;
    const w1 = rh * aspect1;
    const w2 = hasSecondary ? rh * aspect2 : 0;
    const x1 = wLeft + gapLeft;
    const x2 = x1 + w1 + gapRight;
    const rw = wLeft + gapLeft + w1 + gapRight + w2;

    return {
      cw,
      ch,
      rw,
      rh,
      offsetX: (cw - rw) / 2,
      offsetY: (ch - rh) / 2,
      wLeft,
      gapLeft,
      x1,
      w1,
      gapRight,
      x2,
      w2,
    };
  }, [
    containerSize.height,
    containerSize.width,
    hasLeft,
    hasSecondary,
    leftWall,
    secondaryWall,
    wall.imageHeight,
    wall.imageWidth,
  ]);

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
  const wLeftSv = useSharedValue(0);
  const gapLeftSv = useSharedValue(0);
  const x1Sv = useSharedValue(0);
  const w1Sv = useSharedValue(0);
  const gapRightSv = useSharedValue(0);
  const x2Sv = useSharedValue(0);
  const w2Sv = useSharedValue(0);
  const offsetXSv = useSharedValue(0);
  const offsetYSv = useSharedValue(0);

  const lassoPointsSv = useSharedValue<NormalizedPoint[]>([]);
  const lassoWallIdSv = useSharedValue<number>(WALL_PRIMARY_ID);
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
    wLeftSv.set(stageMetrics.wLeft);
    gapLeftSv.set(stageMetrics.gapLeft);
    x1Sv.set(stageMetrics.x1);
    w1Sv.set(stageMetrics.w1);
    gapRightSv.set(stageMetrics.gapRight);
    x2Sv.set(stageMetrics.x2);
    w2Sv.set(stageMetrics.w2);
    offsetXSv.set(stageMetrics.offsetX);
    offsetYSv.set(stageMetrics.offsetY);
  }, [
    chSv,
    cwSv,
    gapLeftSv,
    gapRightSv,
    offsetXSv,
    offsetYSv,
    rhSv,
    rwSv,
    stageMetrics.ch,
    stageMetrics.cw,
    stageMetrics.gapLeft,
    stageMetrics.gapRight,
    stageMetrics.offsetX,
    stageMetrics.offsetY,
    stageMetrics.rh,
    stageMetrics.rw,
    stageMetrics.w1,
    stageMetrics.w2,
    stageMetrics.wLeft,
    stageMetrics.x1,
    stageMetrics.x2,
    w1Sv,
    w2Sv,
    wLeftSv,
    x1Sv,
    x2Sv,
  ]);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setContainerSize((prev) =>
      prev.width === width && prev.height === height ? prev : { width, height }
    );
  }, []);

  const handleTapOnJS = useCallback(
    (stagePt: { x: number; y: number }) => {
      if (
        tool !== 'circle' &&
        tool !== 'tap_hold' &&
        mode !== 'view' &&
        !(mode === 'map_holds' && tool === 'navigate')
      ) {
        return;
      }

      const { wLeft, gapLeft, x1, w1, gapRight, x2, w2, rh } = stageMetrics;
      if (w1 <= 0 || rh <= 0) {
        return;
      }

      let targetWallId = WALL_PRIMARY_ID;
      let panelX = x1;
      let panelW = w1;
      if (hasLeft && wLeft > 0 && stagePt.x < wLeft + gapLeft * 0.5) {
        targetWallId = WALL_LEFT_ID;
        panelX = 0;
        panelW = wLeft;
      } else if (hasSecondary && w2 > 0 && stagePt.x >= x1 + w1 + gapRight * 0.5) {
        targetWallId = WALL_SECONDARY_ID;
        panelX = x2;
        panelW = w2;
      }

      const normPoint: NormalizedPoint = {
        x: clampNumber((stagePt.x - panelX) / panelW, 0, 1),
        y: clampNumber(stagePt.y / rh, 0, 1),
      };

      const wallHolds = holds.filter((h) => h.wallId === targetWallId);
      const hitHold = findHoldAtPoint(normPoint, wallHolds);
      if (hitHold && onTapHold) {
        void Haptics.selectionAsync();
        onTapHold(hitHold);
        return;
      }

      if (onTapPoint) {
        void Haptics.selectionAsync();
        onTapPoint(normPoint, targetWallId);
      }
    },
    [hasLeft, hasSecondary, holds, mode, onTapHold, onTapPoint, stageMetrics, tool]
  );

  const handleLassoOnJS = useCallback(
    (rawPoints: NormalizedPoint[], wallId: number) => {
      if (rawPoints.length < 3) {
        return;
      }
      const simplified = simplifyPolygonRDP(rawPoints, holdScale.lassoEpsilon);
      if (simplified.length < 3) {
        return;
      }
      void Haptics.selectionAsync();
      onCompleteLasso?.(simplified, wallId);
    },
    [holdScale.lassoEpsilon, onCompleteLasso]
  );

  // On Web, use native DOM Pointer Events for freehand lasso drawing so both mouse and touch
  // work reliably without browser image-drag interference or SVG useAnimatedProps glitches.
  useEffect(() => {
    if (Platform.OS !== 'web' || tool !== 'lasso') {
      setWebLassoPath('');
      return;
    }

    const el = containerRef.current as unknown as HTMLElement | null;
    if (!el || typeof el.addEventListener !== 'function') {
      return;
    }

    let activePointerId: number | null = null;
    let activeWallId = WALL_PRIMARY_ID;
    let points: NormalizedPoint[] = [];
    let currentSvgPath = '';
    const minStepSq = holdScale.lassoMinStep * holdScale.lassoMinStep;

    const getPanelForWall = (wallId: number): { panelX: number; panelW: number } => {
      if (wallId === WALL_LEFT_ID && stageMetrics.wLeft > 0) {
        return { panelX: 0, panelW: stageMetrics.wLeft };
      }
      if (wallId === WALL_SECONDARY_ID && stageMetrics.w2 > 0) {
        return { panelX: stageMetrics.x2, panelW: stageMetrics.w2 };
      }
      return { panelX: stageMetrics.x1, panelW: stageMetrics.w1 };
    };

    const getStagePoint = (e: PointerEvent): { x: number; y: number } | null => {
      const rect = el.getBoundingClientRect();
      const ex = e.clientX - rect.left;
      const ey = e.clientY - rect.top;
      return toStagePixelPoint(
        ex,
        ey,
        stageMetrics.offsetX,
        stageMetrics.offsetY,
        stageMetrics.rw,
        stageMetrics.rh,
        translateX.get(),
        translateY.get(),
        scale.get(),
        true
      );
    };

    const resetSession = () => {
      activePointerId = null;
      points = [];
      currentSvgPath = '';
      setWebLassoPath('');
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) {
        return;
      }
      if (activePointerId !== null) {
        return;
      }
      const stagePt = getStagePoint(e);
      if (!stagePt || stageMetrics.rh <= 0) {
        return;
      }

      e.preventDefault();
      try {
        el.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }

      let wallId = WALL_PRIMARY_ID;
      let panelX = stageMetrics.x1;
      let panelW = stageMetrics.w1;
      if (
        hasLeft &&
        stageMetrics.wLeft > 0 &&
        stagePt.x < stageMetrics.wLeft + stageMetrics.gapLeft * 0.5
      ) {
        wallId = WALL_LEFT_ID;
        panelX = 0;
        panelW = stageMetrics.wLeft;
      } else if (
        hasSecondary &&
        stageMetrics.w2 > 0 &&
        stagePt.x >= stageMetrics.x1 + stageMetrics.w1 + stageMetrics.gapRight * 0.5
      ) {
        wallId = WALL_SECONDARY_ID;
        panelX = stageMetrics.x2;
        panelW = stageMetrics.w2;
      }
      if (panelW <= 0) {
        return;
      }

      const normPt: NormalizedPoint = {
        x: clampNumber((stagePt.x - panelX) / panelW, 0, 1),
        y: clampNumber(stagePt.y / stageMetrics.rh, 0, 1),
      };

      activePointerId = e.pointerId;
      activeWallId = wallId;
      points = [normPt];
      currentSvgPath = `M ${panelX + normPt.x * panelW} ${normPt.y * stageMetrics.rh}`;
      setWebLassoPath(currentSvgPath);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (activePointerId !== e.pointerId) {
        return;
      }
      const stagePt = getStagePoint(e);
      if (!stagePt || stageMetrics.rh <= 0) {
        return;
      }
      e.preventDefault();

      const { panelX, panelW } = getPanelForWall(activeWallId);
      if (panelW <= 0) {
        return;
      }

      const pt: NormalizedPoint = {
        x: clampNumber((stagePt.x - panelX) / panelW, 0, 1),
        y: clampNumber(stagePt.y / stageMetrics.rh, 0, 1),
      };
      const last = points[points.length - 1];
      if (last) {
        const dx = pt.x - last.x;
        const dy = pt.y - last.y;
        if (dx * dx + dy * dy < minStepSq) {
          return;
        }
      }

      points.push(pt);
      const drawX = panelX + pt.x * panelW;
      const drawY = pt.y * stageMetrics.rh;
      currentSvgPath = currentSvgPath
        ? `${currentSvgPath} L ${drawX} ${drawY}`
        : `M ${drawX} ${drawY}`;
      setWebLassoPath(currentSvgPath);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (activePointerId !== e.pointerId) {
        return;
      }
      try {
        el.releasePointerCapture?.(e.pointerId);
      } catch {
        // Ignore
      }
      const captured = points;
      const targetWallId = activeWallId;
      resetSession();
      if (captured.length >= 3) {
        handleLassoOnJS(captured, targetWallId);
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (activePointerId === e.pointerId) {
        resetSession();
      }
    };

    el.addEventListener('pointerdown', onPointerDown, { passive: false });
    el.addEventListener('pointermove', onPointerMove, { passive: false });
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerCancel);

    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerCancel);
      resetSession();
    };
  }, [
    handleLassoOnJS,
    hasLeft,
    hasSecondary,
    holdScale.lassoMinStep,
    scale,
    stageMetrics,
    tool,
    translateX,
    translateY,
  ]);

  const handleSwipeNextOnJS = useCallback(() => {
    if (!onSwipeNext) return;
    void Haptics.selectionAsync();
    onSwipeNext();
  }, [onSwipeNext]);

  const handleSwipePrevOnJS = useCallback(() => {
    if (!onSwipePrev) return;
    void Haptics.selectionAsync();
    onSwipePrev();
  }, [onSwipePrev]);

  const applyWebZoomAtPoint = useCallback(
    (rawNextScale: number, focalX?: number, focalY?: number) => {
      const { cw, ch, rw, rh, offsetX, offsetY } = stageMetrics;
      if (rw <= 0 || rh <= 0) {
        return;
      }
      const prevScale = scale.get();
      const nextScale = clampNumber(rawNextScale, MIN_SCALE, MAX_SCALE);
      if (nextScale <= 1.001) {
        scale.set(1);
        translateX.set(0);
        translateY.set(0);
        setWebZoomScale(1);
        return;
      }

      const stageCx = offsetX + rw / 2;
      const stageCy = offsetY + rh / 2;
      const fx = focalX ?? stageCx;
      const fy = focalY ?? stageCy;
      const dx = fx - stageCx;
      const dy = fy - stageCy;

      const rawTx =
        dx - ((dx - translateX.get()) / Math.max(prevScale, 0.001)) * nextScale;
      const rawTy =
        dy - ((dy - translateY.get()) / Math.max(prevScale, 0.001)) * nextScale;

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
      setWebZoomScale(Math.round(nextScale * 10) / 10);
    },
    [scale, stageMetrics, translateX, translateY]
  );

  // On Web, intercept wheel / trackpad pinch / Safari gesture events so ONLY the wall zooms
  // while the browser viewport and selection modals stay at crisp 100% scale.
  useEffect(() => {
    if (Platform.OS !== 'web') {
      return;
    }
    const el = containerRef.current as unknown as HTMLElement | null;
    if (!el || typeof el.addEventListener !== 'function') {
      return;
    }

    const onWheel = (e: WheelEvent) => {
      if (stageMetrics.rw <= 0 || stageMetrics.rh <= 0) {
        return;
      }
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const fx = e.clientX - rect.left;
      const fy = e.clientY - rect.top;
      const sensitivity = e.ctrlKey ? 0.012 : 0.0018;
      const factor = Math.exp(-e.deltaY * sensitivity);
      applyWebZoomAtPoint(scale.get() * factor, fx, fy);
    };

    const preventSafariGesture = (e: Event) => {
      e.preventDefault();
    };

    let pinchStartDist = 0;
    let pinchStartScale = 1;
    let pinchStartTx = 0;
    let pinchStartTy = 0;
    let pinchStartFx = 0;
    let pinchStartFy = 0;

    const getTouchPair = (touches: TouchList) => {
      const a = touches[0];
      const b = touches[1];
      const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
      const rect = el.getBoundingClientRect();
      return {
        dist,
        fx: (a.clientX + b.clientX) / 2 - rect.left,
        fy: (a.clientY + b.clientY) / 2 - rect.top,
      };
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        const pair = getTouchPair(e.touches);
        pinchStartDist = Math.max(1, pair.dist);
        pinchStartScale = scale.get();
        pinchStartTx = translateX.get();
        pinchStartTy = translateY.get();
        pinchStartFx = pair.fx;
        pinchStartFy = pair.fy;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartDist > 0) {
        e.preventDefault();
        const { cw, ch, rw, rh, offsetX, offsetY } = stageMetrics;
        if (rw <= 0 || rh <= 0) return;
        const pair = getTouchPair(e.touches);
        const nextScale = clampNumber(
          pinchStartScale * (pair.dist / pinchStartDist),
          MIN_SCALE,
          MAX_SCALE
        );
        const stageCx = offsetX + rw / 2;
        const stageCy = offsetY + rh / 2;
        const dx0 = pinchStartFx - stageCx;
        const dy0 = pinchStartFy - stageCy;
        const dx = pair.fx - stageCx;
        const dy = pair.fy - stageCy;
        const rawTx =
          dx - ((dx0 - pinchStartTx) / Math.max(pinchStartScale, 0.001)) * nextScale;
        const rawTy =
          dy - ((dy0 - pinchStartTy) / Math.max(pinchStartScale, 0.001)) * nextScale;
        const clamped = clampTranslation(rawTx, rawTy, nextScale, rw, rh, cw, ch);
        scale.set(nextScale);
        translateX.set(clamped.x);
        translateY.set(clamped.y);
        setWebZoomScale(Math.round(nextScale * 10) / 10);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStartDist = 0;
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', preventSafariGesture, { passive: false });
    el.addEventListener('gesturechange', preventSafariGesture, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);

    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', preventSafariGesture);
      el.removeEventListener('gesturechange', preventSafariGesture);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
    };
  }, [applyWebZoomAtPoint, scale, stageMetrics, translateX, translateY]);

  const pinchGesture = useMemo(
    () =>
      Gesture.Pinch()
        .enabled(Platform.OS !== 'web')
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
    const base = Gesture.Pan()
      .enabled(!(Platform.OS === 'web' && isLasso))
      .minDistance(isLasso ? 2 : 4);
    if (isLasso) {
      base.maxPointers(1);
    }

    return base
      .onStart((e) => {
        if (isLasso) {
          const rw = rwSv.get();
          const rh = rhSv.get();
          const stagePt = toStagePixelPoint(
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
          if (!stagePt) return;

          const wLeft = wLeftSv.get();
          const gapLeft = gapLeftSv.get();
          const x1 = x1Sv.get();
          const w1 = w1Sv.get();
          const gapRight = gapRightSv.get();
          const x2 = x2Sv.get();
          const w2 = w2Sv.get();

          let wallId = WALL_PRIMARY_ID;
          let panelX = x1;
          let panelW = w1;
          if (wLeft > 0 && stagePt.x < wLeft + gapLeft * 0.5) {
            wallId = WALL_LEFT_ID;
            panelX = 0;
            panelW = wLeft;
          } else if (w2 > 0 && stagePt.x >= x1 + w1 + gapRight * 0.5) {
            wallId = WALL_SECONDARY_ID;
            panelX = x2;
            panelW = w2;
          }
          if (panelW <= 0 || rh <= 0) return;

          const normPt: NormalizedPoint = {
            x: clampNumber((stagePt.x - panelX) / panelW, 0, 1),
            y: clampNumber(stagePt.y / rh, 0, 1),
          };
          lassoWallIdSv.set(wallId);
          lassoPointsSv.set([normPt]);
          activeLassoPathSv.set(
            `M ${panelX + normPt.x * panelW} ${normPt.y * rh}`
          );
        } else {
          savedTranslateX.set(translateX.get());
          savedTranslateY.set(translateY.get());
        }
      })
      .onUpdate((e) => {
        if (isLasso) {
          const rw = rwSv.get();
          const rh = rhSv.get();
          const stagePt = toStagePixelPoint(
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
          if (!stagePt) return;

          const wLeft = wLeftSv.get();
          const x1 = x1Sv.get();
          const w1 = w1Sv.get();
          const x2 = x2Sv.get();
          const w2 = w2Sv.get();
          const activeWallId = lassoWallIdSv.get();

          let panelX = x1;
          let panelW = w1;
          if (activeWallId === WALL_LEFT_ID && wLeft > 0) {
            panelX = 0;
            panelW = wLeft;
          } else if (activeWallId === WALL_SECONDARY_ID && w2 > 0) {
            panelX = x2;
            panelW = w2;
          }
          if (panelW <= 0 || rh <= 0) return;

          const pt: NormalizedPoint = {
            x: clampNumber((stagePt.x - panelX) / panelW, 0, 1),
            y: clampNumber(stagePt.y / rh, 0, 1),
          };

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
          const drawX = panelX + pt.x * panelW;
          const drawY = pt.y * rh;
          const cmd =
            prevPath && prevPath !== 'M 0 0'
              ? `${prevPath} L ${drawX} ${drawY}`
              : `M ${drawX} ${drawY}`;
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
      .onEnd((e) => {
        if (isLasso) {
          const captured = lassoPointsSv.get();
          const targetWallId = lassoWallIdSv.get();
          lassoPointsSv.set([]);
          activeLassoPathSv.set('M 0 0');
          if (captured.length >= 3) {
            scheduleOnRN(handleLassoOnJS, captured, targetWallId);
          }
          return;
        }

        if (mode === 'view' && scale.get() <= 1.05) {
          const dx = e.translationX;
          const dy = e.translationY;
          const vx = e.velocityX;
          const isHorizontal = Math.abs(dx) > Math.abs(dy) * 1.35;
          if (
            isHorizontal &&
            (Math.abs(dx) > 65 || (Math.abs(dx) > 28 && Math.abs(vx) > 450))
          ) {
            if (dx < 0) {
              scheduleOnRN(handleSwipeNextOnJS);
            } else {
              scheduleOnRN(handleSwipePrevOnJS);
            }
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
    gapLeftSv,
    gapRightSv,
    handleLassoOnJS,
    handleSwipeNextOnJS,
    handleSwipePrevOnJS,
    lassoMinStepSqSv,
    lassoPointsSv,
    lassoWallIdSv,
    mode,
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
    w1Sv,
    w2Sv,
    wLeftSv,
    x1Sv,
    x2Sv,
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
          if (Platform.OS === 'web') {
            scheduleOnRN(setWebZoomScale, 1);
          }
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
          const stagePt = toStagePixelPoint(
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
          if (!stagePt) return;
          scheduleOnRN(handleTapOnJS, stagePt);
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

  const webContainerStyle = useMemo<ViewStyle | undefined>(() => {
    if (Platform.OS !== 'web') {
      return undefined;
    }
    return {
      touchAction: 'none',
      userSelect: 'none',
      cursor: tool === 'lasso' ? 'crosshair' : undefined,
    } as unknown as ViewStyle;
  }, [tool]);

  return (
    <View style={styles.root}>
      <GestureDetector gesture={composedGesture}>
        <View
          ref={containerRef}
          style={[styles.container, webContainerStyle]}
          onLayout={handleLayout}
        >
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
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                {hasLeft && leftWall && stageMetrics.wLeft > 0 ? (
                  <Image
                    source={{ uri: leftWall.imageUri }}
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      width: stageMetrics.wLeft,
                      height: stageMetrics.rh,
                    }}
                    contentFit="fill"
                    transition={120}
                  />
                ) : null}
                <Image
                  source={{ uri: wall.imageUri }}
                  style={{
                    position: 'absolute',
                    left: stageMetrics.x1,
                    top: 0,
                    width: stageMetrics.w1,
                    height: stageMetrics.rh,
                  }}
                  contentFit="fill"
                  transition={120}
                />
                {hasSecondary && secondaryWall && stageMetrics.w2 > 0 ? (
                  <Image
                    source={{ uri: secondaryWall.imageUri }}
                    style={{
                      position: 'absolute',
                      left: stageMetrics.x2,
                      top: 0,
                      width: stageMetrics.w2,
                      height: stageMetrics.rh,
                    }}
                    contentFit="fill"
                    transition={120}
                  />
                ) : null}
              </View>
              <HoldOverlay
                width={stageMetrics.rw}
                height={stageMetrics.rh}
                leftRect={
                  hasLeft && stageMetrics.wLeft > 0
                    ? {
                        x: 0,
                        width: stageMetrics.wLeft,
                        height: stageMetrics.rh,
                      }
                    : null
                }
                primaryRect={{
                  x: stageMetrics.x1,
                  width: stageMetrics.w1,
                  height: stageMetrics.rh,
                }}
                secondaryRect={
                  hasSecondary && stageMetrics.w2 > 0
                    ? {
                        x: stageMetrics.x2,
                        width: stageMetrics.w2,
                        height: stageMetrics.rh,
                      }
                    : null
                }
                holds={holds}
                steps={steps}
                mode={mode}
                dimmingEnabled={dimmingEnabled}
                selectedHoldId={selectedHoldId}
                selectedStepOrder={selectedStepOrder}
                strokeScale={holdScale.strokeFactor}
                activeLassoSvgPath={
                  Platform.OS === 'web' ? webLassoPath : undefined
                }
                activeLassoPath={
                  Platform.OS === 'web' ? undefined : activeLassoPathSv
                }
              />
            </Animated.View>
          ) : null}
        </View>
      </GestureDetector>

      {Platform.OS === 'web' && stageMetrics.rw > 0 ? (
        <View style={styles.webZoomDock} pointerEvents="box-none">
          <Pressable
            onPress={() => applyWebZoomAtPoint(scale.get() / 1.35)}
            disabled={webZoomScale <= 1}
            accessibilityRole="button"
            accessibilityLabel="Riduci zoom muro"
            style={({ pressed }) => [
              styles.webZoomBtn,
              webZoomScale <= 1 && styles.webZoomBtnDisabled,
              pressed && styles.webZoomBtnPressed,
            ]}
          >
            <Text style={styles.webZoomBtnText}>−</Text>
          </Pressable>
          {webZoomScale > 1 ? (
            <Pressable
              onPress={() => applyWebZoomAtPoint(1)}
              accessibilityRole="button"
              accessibilityLabel="Ripristina zoom muro"
              style={({ pressed }) => [
                styles.webZoomResetBtn,
                pressed && styles.webZoomBtnPressed,
              ]}
            >
              <Text style={styles.webZoomResetText}>
                {webZoomScale.toFixed(1)}×
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => applyWebZoomAtPoint(scale.get() * 1.35)}
            disabled={webZoomScale >= MAX_SCALE}
            accessibilityRole="button"
            accessibilityLabel="Aumenta zoom muro"
            style={({ pressed }) => [
              styles.webZoomBtn,
              webZoomScale >= MAX_SCALE && styles.webZoomBtnDisabled,
              pressed && styles.webZoomBtnPressed,
            ]}
          >
            <Text style={styles.webZoomBtnText}>+</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    position: 'relative',
  },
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
  webZoomDock: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15, 18, 26, 0.78)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderRadius: 999,
    padding: 4,
  },
  webZoomBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  webZoomBtnDisabled: {
    opacity: 0.35,
  },
  webZoomBtnPressed: {
    opacity: 0.72,
  },
  webZoomBtnText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 20,
  },
  webZoomResetBtn: {
    height: 32,
    paddingHorizontal: 8,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  webZoomResetText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
});
