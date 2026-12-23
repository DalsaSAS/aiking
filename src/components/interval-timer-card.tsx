import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import {
  getIntervalTimerConfig,
  saveIntervalTimerConfig,
} from '@/db/repository';
import {
  PauseIcon,
  PlayIcon,
  ResetIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from '@/screens/shared/icons';
import { useThemeColors } from '@/theme';
import {
  advanceTimerSnapshot,
  clampTimerConfig,
  createInitialTimerSnapshot,
  DEFAULT_INTERVAL_TIMER_CONFIG,
  formatTimerClock,
  getTotalWorkoutDurationMs,
  INTERVAL_TIMER_LIMITS,
  type IntervalTimerConfig,
  type IntervalTimerSnapshot,
  startTimerSnapshot,
  type TimerPhase,
} from '@/utils/interval-timer';
import { playTimerCue, unlockTimerAudio } from '@/utils/timer-sound';

const KEEP_AWAKE_TAG = 'bclimb-timer';
const RING_SIZE = 186;
const RING_STROKE = 11;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

type NumericConfigKey = 'prepSec' | 'workSec' | 'restSec' | 'sets';

const PHASE_META: Record<
  TimerPhase,
  { label: string; color: string; tint: string; border: string }
> = {
  idle: {
    label: 'PRONTO',
    color: '#EC1C3E',
    tint: 'rgba(236, 28, 62, 0.13)',
    border: 'rgba(236, 28, 62, 0.34)',
  },
  prep: {
    label: 'PREPARAZIONE',
    color: '#F59E0B',
    tint: 'rgba(245, 158, 11, 0.15)',
    border: 'rgba(245, 158, 11, 0.38)',
  },
  work: {
    label: 'LAVORO',
    color: '#EC1C3E',
    tint: 'rgba(236, 28, 62, 0.15)',
    border: 'rgba(236, 28, 62, 0.4)',
  },
  rest: {
    label: 'RIPOSO',
    color: '#0EA5E9',
    tint: 'rgba(14, 165, 233, 0.15)',
    border: 'rgba(14, 165, 233, 0.4)',
  },
  done: {
    label: 'COMPLETATO',
    color: '#10B981',
    tint: 'rgba(16, 185, 129, 0.15)',
    border: 'rgba(16, 185, 129, 0.4)',
  },
};

interface ParamMeta {
  key: NumericConfigKey;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}

const PARAM_ITEMS: readonly ParamMeta[] = [
  {
    key: 'prepSec',
    label: 'Preparazione',
    unit: 's',
    ...INTERVAL_TIMER_LIMITS.prepSec,
  },
  {
    key: 'workSec',
    label: 'Lavoro',
    unit: 's',
    ...INTERVAL_TIMER_LIMITS.workSec,
  },
  {
    key: 'restSec',
    label: 'Riposo',
    unit: 's',
    ...INTERVAL_TIMER_LIMITS.restSec,
  },
  {
    key: 'sets',
    label: 'Set',
    unit: '',
    ...INTERVAL_TIMER_LIMITS.sets,
  },
];

function setKeepAwakeActive(active: boolean): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const keepAwake = require('expo-keep-awake') as {
      activateKeepAwakeAsync?: (tag?: string) => Promise<void> | void;
      deactivateKeepAwake?: (tag?: string) => Promise<void> | void;
    };
    if (active) {
      const maybePromise = keepAwake.activateKeepAwakeAsync?.(KEEP_AWAKE_TAG);
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } else {
      const maybePromise = keepAwake.deactivateKeepAwake?.(KEEP_AWAKE_TAG);
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    }
  } catch {
    // Optional native module may be unavailable on older builds.
  }
}

export function IntervalTimerCard() {
  const colors = useThemeColors();
  const isLight = colors.scheme === 'light';

  const [config, setConfig] = useState<IntervalTimerConfig>(
    DEFAULT_INTERVAL_TIMER_CONFIG
  );
  const [snapshot, setSnapshot] = useState<IntervalTimerSnapshot>(() =>
    createInitialTimerSnapshot(DEFAULT_INTERVAL_TIMER_CONFIG)
  );
  const [isRunning, setIsRunning] = useState(false);
  const [editingKey, setEditingKey] = useState<NumericConfigKey | null>(null);
  const [editingDraft, setEditingDraft] = useState('');

  const configRef = useRef<IntervalTimerConfig>(DEFAULT_INTERVAL_TIMER_CONFIG);
  const snapshotRef = useRef<IntervalTimerSnapshot>(snapshot);
  const lastTickMsRef = useRef<number>(0);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  const commitSnapshot = useCallback((next: IntervalTimerSnapshot) => {
    snapshotRef.current = next;
    setSnapshot(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getIntervalTimerConfig()
      .then((saved) => {
        if (cancelled) {
          return;
        }
        const clamped = clampTimerConfig(saved);
        configRef.current = clamped;
        setConfig(clamped);
        commitSnapshot(createInitialTimerSnapshot(clamped));
      })
      .catch(() => {
        // Keep defaults if local storage read fails.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setKeepAwakeActive(isRunning);
    return () => {
      setKeepAwakeActive(false);
    };
  }, [isRunning]);

  useEffect(() => {
    if (!isRunning) {
      return;
    }
    lastTickMsRef.current = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const elapsedMs = Math.max(0, now - lastTickMsRef.current);
      lastTickMsRef.current = now;
      if (elapsedMs === 0) {
        return;
      }

      const activeConfig = configRef.current;
      const currentSnapshot = snapshotRef.current;
      if (
        currentSnapshot.phase === 'idle' ||
        currentSnapshot.phase === 'done'
      ) {
        return;
      }

      const next = advanceTimerSnapshot(
        currentSnapshot,
        elapsedMs,
        activeConfig
      );
      commitSnapshot(next.snapshot);

      for (const cue of next.cues) {
        playTimerCue(cue, activeConfig.muted);
      }
      if (next.snapshot.phase === 'done') {
        setIsRunning(false);
      }
    }, 100);

    return () => {
      clearInterval(timer);
    };
  }, [commitSnapshot, isRunning]);

  const persistConfig = useCallback((nextConfig: IntervalTimerConfig) => {
    configRef.current = nextConfig;
    setConfig(nextConfig);
    void saveIntervalTimerConfig(nextConfig).catch(() => {
      // Non-fatal persistence error; keep UI state responsive.
    });
  }, []);

  const applyNumericConfigUpdate = useCallback(
    (key: NumericConfigKey, nextValue: number) => {
      if (isRunning) {
        return;
      }
      const nextConfig = clampTimerConfig({
        ...configRef.current,
        [key]: nextValue,
      });
      persistConfig(nextConfig);
      commitSnapshot(createInitialTimerSnapshot(nextConfig));
    },
    [commitSnapshot, isRunning, persistConfig]
  );

  const commitEditingDraft = useCallback(() => {
    if (!editingKey) {
      return;
    }
    const targetKey = editingKey;
    const raw = editingDraft.trim();
    setEditingKey(null);
    setEditingDraft('');
    if (raw.length === 0) {
      return;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) {
      return;
    }
    applyNumericConfigUpdate(targetKey, parsed);
  }, [applyNumericConfigUpdate, editingDraft, editingKey]);

  const handleStepParam = useCallback(
    (meta: ParamMeta, direction: -1 | 1) => {
      if (isRunning) {
        return;
      }
      if (editingKey === meta.key) {
        setEditingKey(null);
        setEditingDraft('');
      }
      const currentValue = configRef.current[meta.key];
      const nextValue = Math.min(
        meta.max,
        Math.max(meta.min, currentValue + direction * meta.step)
      );
      if (nextValue === currentValue) {
        return;
      }
      void Haptics.selectionAsync();
      applyNumericConfigUpdate(meta.key, nextValue);
    },
    [applyNumericConfigUpdate, editingKey, isRunning]
  );

  const handleToggleMute = useCallback(() => {
    void Haptics.selectionAsync();
    const nextConfig = clampTimerConfig({
      ...configRef.current,
      muted: !configRef.current.muted,
    });
    persistConfig(nextConfig);
  }, [persistConfig]);

  const handleStart = useCallback(() => {
    if (editingKey) {
      setEditingKey(null);
      setEditingDraft('');
    }
    const started = startTimerSnapshot(configRef.current);
    unlockTimerAudio(configRef.current.muted ? undefined : started.cue);
    commitSnapshot(started.snapshot);
    lastTickMsRef.current = Date.now();
    setIsRunning(true);
    playTimerCue(started.cue, configRef.current.muted);
  }, [commitSnapshot, editingKey]);

  const handlePause = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setIsRunning(false);
  }, []);

  const handleResume = useCallback(() => {
    unlockTimerAudio();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    lastTickMsRef.current = Date.now();
    setIsRunning(true);
  }, []);

  const handleReset = useCallback(() => {
    void Haptics.selectionAsync();
    setIsRunning(false);
    commitSnapshot(createInitialTimerSnapshot(configRef.current));
  }, [commitSnapshot]);

  const phaseMeta = PHASE_META[snapshot.phase];
  const isIdle = snapshot.phase === 'idle';
  const isDone = snapshot.phase === 'done';
  const isPaused = !isRunning && !isIdle && !isDone;

  const totalWorkoutMs = getTotalWorkoutDurationMs(config);
  const displayMs = isIdle
    ? config.prepSec > 0
      ? config.prepSec * 1000
      : config.workSec * 1000
    : snapshot.remainingMs;

  let progressRatio = 1;
  if (isDone) {
    progressRatio = 0;
  } else if (!isIdle && snapshot.phaseDurationMs > 0) {
    progressRatio = Math.max(
      0,
      Math.min(1, snapshot.remainingMs / snapshot.phaseDurationMs)
    );
  }
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progressRatio);

  const trackColor = isLight ? '#E6EAF2' : '#232B3A';
  const subLabel = isDone
    ? 'Completato!'
    : isIdle
      ? config.prepSec > 0
        ? `Tot. ${formatTimerClock(totalWorkoutMs)}`
        : `Lavoro · ${config.sets} set`
      : `Tot. ${formatTimerClock(snapshot.totalRemainingMs)}`;

  const statusPillLabel = isIdle
    ? `Tot. ${formatTimerClock(totalWorkoutMs)}`
    : `Set ${Math.max(1, snapshot.currentSet)} / ${config.sets}`;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
        },
        isLight && styles.cardShadowLight,
      ]}
    >
      {/* Top header row */}
      <View style={styles.headerRow}>
        <View style={styles.badgesGroup}>
          <View
            style={[
              styles.phaseBadge,
              {
                backgroundColor: phaseMeta.tint,
                borderColor: phaseMeta.border,
              },
            ]}
          >
            <View
              style={[styles.phaseDot, { backgroundColor: phaseMeta.color }]}
            />
            <Text style={[styles.phaseBadgeText, { color: phaseMeta.color }]}>
              {phaseMeta.label}
            </Text>
          </View>

          <View
            style={[
              styles.setPill,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[styles.setPillText, { color: colors.text }]}>
              {statusPillLabel}
            </Text>
          </View>
        </View>

        <Pressable
          onPress={handleToggleMute}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={
            config.muted ? 'Attiva audio timer' : 'Disattiva audio timer'
          }
          accessibilityState={{ selected: config.muted }}
          style={({ pressed }) => [
            styles.muteButton,
            {
              backgroundColor: config.muted
                ? 'rgba(236, 28, 62, 0.12)'
                : colors.surface,
              borderColor: config.muted
                ? 'rgba(236, 28, 62, 0.34)'
                : colors.border,
              opacity: pressed ? 0.72 : 1,
            },
          ]}
        >
          {config.muted ? (
            <VolumeOffIcon size={17} color="#EC1C3E" />
          ) : (
            <VolumeOnIcon size={17} color={colors.text} />
          )}
        </Pressable>
      </View>

      {/* Circular SVG Progress Ring */}
      <View style={styles.ringSection}>
        <View style={styles.ringWrapper}>
          <Svg width={RING_SIZE} height={RING_SIZE}>
            <Circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              stroke={trackColor}
              strokeWidth={RING_STROKE}
              fill="none"
            />
            <Circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              stroke={phaseMeta.color}
              strokeWidth={RING_STROKE}
              fill="none"
              strokeLinecap="round"
              strokeDasharray={`${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`}
              strokeDashoffset={strokeDashoffset}
              rotation={-90}
              origin={`${RING_SIZE / 2}, ${RING_SIZE / 2}`}
            />
          </Svg>

          <View style={styles.ringCenter} pointerEvents="none">
            <Text
              style={[
                styles.countdownText,
                { color: isDone ? phaseMeta.color : colors.text },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
            >
              {formatTimerClock(displayMs)}
            </Text>
            <Text style={[styles.ringSubLabel, { color: colors.mutedText }]}>
              {subLabel}
            </Text>
          </View>
        </View>
      </View>

      {/* Controls row */}
      <View style={styles.controlsRow}>
        {isIdle ? (
          <Pressable
            onPress={handleStart}
            accessibilityRole="button"
            accessibilityLabel="Avvia timer"
            style={({ pressed }) => [
              styles.primaryButton,
              styles.fullWidthButton,
              {
                backgroundColor: PHASE_META.work.color,
                opacity: pressed ? 0.86 : 1,
              },
            ]}
          >
            <PlayIcon size={17} color="#FFFFFF" />
            <Text style={styles.primaryButtonText}>Avvia</Text>
          </Pressable>
        ) : isRunning ? (
          <>
            <Pressable
              onPress={handlePause}
              accessibilityRole="button"
              accessibilityLabel="Metti in pausa timer"
              style={({ pressed }) => [
                styles.primaryButton,
                styles.flexPrimaryButton,
                {
                  backgroundColor: phaseMeta.color,
                  opacity: pressed ? 0.86 : 1,
                },
              ]}
            >
              <PauseIcon size={17} color="#FFFFFF" />
              <Text style={styles.primaryButtonText}>Pausa</Text>
            </Pressable>
            <Pressable
              onPress={handleReset}
              accessibilityRole="button"
              accessibilityLabel="Azzera timer"
              style={({ pressed }) => [
                styles.secondaryButton,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <ResetIcon size={17} color={colors.text} />
              <Text
                style={[styles.secondaryButtonText, { color: colors.text }]}
              >
                Azzera
              </Text>
            </Pressable>
          </>
        ) : isPaused ? (
          <>
            <Pressable
              onPress={handleResume}
              accessibilityRole="button"
              accessibilityLabel="Riprendi timer"
              style={({ pressed }) => [
                styles.primaryButton,
                styles.flexPrimaryButton,
                {
                  backgroundColor: phaseMeta.color,
                  opacity: pressed ? 0.86 : 1,
                },
              ]}
            >
              <PlayIcon size={17} color="#FFFFFF" />
              <Text style={styles.primaryButtonText}>Riprendi</Text>
            </Pressable>
            <Pressable
              onPress={handleReset}
              accessibilityRole="button"
              accessibilityLabel="Azzera timer"
              style={({ pressed }) => [
                styles.secondaryButton,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <ResetIcon size={17} color={colors.text} />
              <Text
                style={[styles.secondaryButtonText, { color: colors.text }]}
              >
                Azzera
              </Text>
            </Pressable>
          </>
        ) : (
          <>
            <Pressable
              onPress={handleStart}
              accessibilityRole="button"
              accessibilityLabel="Ricomincia timer"
              style={({ pressed }) => [
                styles.primaryButton,
                styles.flexPrimaryButton,
                {
                  backgroundColor: PHASE_META.done.color,
                  opacity: pressed ? 0.86 : 1,
                },
              ]}
            >
              <ResetIcon size={17} color="#FFFFFF" />
              <Text style={styles.primaryButtonText}>Ricomincia</Text>
            </Pressable>
            <Pressable
              onPress={handleReset}
              accessibilityRole="button"
              accessibilityLabel="Azzera timer"
              style={({ pressed }) => [
                styles.secondaryButton,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Text
                style={[styles.secondaryButtonText, { color: colors.text }]}
              >
                Azzera
              </Text>
            </Pressable>
          </>
        )}
      </View>

      {/* 2x2 Programmable Parameters Grid */}
      <View
        style={[
          styles.paramsGrid,
          isRunning && styles.paramsGridDisabled,
        ]}
        pointerEvents={isRunning ? 'none' : 'auto'}
      >
        {[PARAM_ITEMS.slice(0, 2), PARAM_ITEMS.slice(2, 4)].map(
          (row, rowIdx) => (
            <View key={rowIdx} style={styles.paramsRow}>
              {row.map((meta) => {
                const value = config[meta.key];
                const isEditing = editingKey === meta.key && !isRunning;
                const canDecrement = value > meta.min;
                const canIncrement = value < meta.max;

                return (
                  <View
                    key={meta.key}
                    style={[
                      styles.paramTile,
                      {
                        backgroundColor: colors.surface,
                        borderColor: isEditing
                          ? colors.accentCta
                          : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.paramLabel, { color: colors.mutedText }]}
                      numberOfLines={1}
                    >
                      {meta.label}
                    </Text>

                    <View style={styles.paramControls}>
                      <Pressable
                        disabled={isRunning || !canDecrement}
                        onPress={() => handleStepParam(meta, -1)}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`Diminuisci ${meta.label}`}
                        style={({ pressed }) => [
                          styles.stepButton,
                          {
                            backgroundColor: colors.card,
                            borderColor: colors.border,
                            opacity: !canDecrement
                              ? 0.35
                              : pressed
                                ? 0.7
                                : 1,
                          },
                        ]}
                      >
                        <Text
                          style={[styles.stepButtonText, { color: colors.text }]}
                        >
                          −
                        </Text>
                      </Pressable>

                      {isEditing ? (
                        <TextInput
                          value={editingDraft}
                          onChangeText={(text) => {
                            setEditingDraft(text.replace(/[^0-9]/g, ''));
                          }}
                          autoFocus
                          selectTextOnFocus
                          keyboardType="number-pad"
                          returnKeyType="done"
                          maxLength={3}
                          onBlur={commitEditingDraft}
                          onSubmitEditing={commitEditingDraft}
                          accessibilityLabel={`Valore ${meta.label}`}
                          style={[
                            styles.paramInput,
                            { color: colors.text, borderColor: colors.border },
                          ]}
                        />
                      ) : (
                        <Pressable
                          disabled={isRunning}
                          onPress={() => {
                            void Haptics.selectionAsync();
                            setEditingKey(meta.key);
                            setEditingDraft(String(value));
                          }}
                          hitSlop={4}
                          accessibilityRole="button"
                          accessibilityLabel={`Modifica ${meta.label}: ${value}${meta.unit}`}
                          style={styles.paramValueButton}
                        >
                          <Text
                            style={[styles.paramValueText, { color: colors.text }]}
                            numberOfLines={1}
                          >
                            {value}
                            {meta.unit ? (
                              <Text
                                style={[
                                  styles.paramUnitText,
                                  { color: colors.mutedText },
                                ]}
                              >
                                {meta.unit}
                              </Text>
                            ) : null}
                          </Text>
                        </Pressable>
                      )}

                      <Pressable
                        disabled={isRunning || !canIncrement}
                        onPress={() => handleStepParam(meta, 1)}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`Aumenta ${meta.label}`}
                        style={({ pressed }) => [
                          styles.stepButton,
                          {
                            backgroundColor: colors.card,
                            borderColor: colors.border,
                            opacity: !canIncrement
                              ? 0.35
                              : pressed
                                ? 0.7
                                : 1,
                          },
                        ]}
                      >
                        <Text
                          style={[styles.stepButtonText, { color: colors.text }]}
                        >
                          +
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          )
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  cardShadowLight: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badgesGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    flex: 1,
  },
  phaseBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  phaseDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  phaseBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  setPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  setPillText: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  muteButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringSection: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  ringWrapper: {
    width: RING_SIZE,
    height: RING_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    gap: 2,
  },
  countdownText: {
    fontSize: 46,
    fontWeight: '900',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  ringSubLabel: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  primaryButton: {
    height: 46,
    borderRadius: 23,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
  },
  fullWidthButton: {
    flex: 1,
  },
  flexPrimaryButton: {
    flex: 1.4,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  secondaryButton: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 14,
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  paramsGrid: {
    gap: 8,
  },
  paramsGridDisabled: {
    opacity: 0.48,
  },
  paramsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  paramTile: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 9,
    gap: 7,
  },
  paramLabel: {
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: 0.2,
  },
  paramControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  stepButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonText: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 20,
  },
  paramValueButton: {
    flex: 1,
    minWidth: 40,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paramValueText: {
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  paramUnitText: {
    fontSize: 12,
    fontWeight: '700',
  },
  paramInput: {
    flex: 1,
    minWidth: 44,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 4,
    paddingVertical: 0,
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
});
