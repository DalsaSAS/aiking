export type TimerPhase = 'idle' | 'prep' | 'work' | 'rest' | 'done';

export interface IntervalTimerConfig {
  prepSec: number;
  workSec: number;
  restSec: number;
  sets: number;
  muted: boolean;
}

export interface IntervalTimerSnapshot {
  phase: TimerPhase;
  currentSet: number;
  remainingMs: number;
  phaseDurationMs: number;
  totalRemainingMs: number;
}

export type TimerSoundCue =
  | 'countdown'
  | 'work_start'
  | 'rest_start'
  | 'complete';

export const DEFAULT_INTERVAL_TIMER_CONFIG: IntervalTimerConfig = {
  prepSec: 5,
  workSec: 30,
  restSec: 15,
  sets: 6,
  muted: false,
};

export const INTERVAL_TIMER_LIMITS = {
  prepSec: { min: 0, max: 60, step: 1 },
  workSec: { min: 5, max: 600, step: 5 },
  restSec: { min: 0, max: 600, step: 5 },
  sets: { min: 1, max: 50, step: 1 },
} as const;

const COUNTDOWN_THRESHOLDS = [3, 2, 1] as const;

function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function clampTimerConfig(
  config: Partial<IntervalTimerConfig>
): IntervalTimerConfig {
  return {
    prepSec: clampInt(
      config.prepSec,
      INTERVAL_TIMER_LIMITS.prepSec.min,
      INTERVAL_TIMER_LIMITS.prepSec.max,
      DEFAULT_INTERVAL_TIMER_CONFIG.prepSec
    ),
    workSec: clampInt(
      config.workSec,
      INTERVAL_TIMER_LIMITS.workSec.min,
      INTERVAL_TIMER_LIMITS.workSec.max,
      DEFAULT_INTERVAL_TIMER_CONFIG.workSec
    ),
    restSec: clampInt(
      config.restSec,
      INTERVAL_TIMER_LIMITS.restSec.min,
      INTERVAL_TIMER_LIMITS.restSec.max,
      DEFAULT_INTERVAL_TIMER_CONFIG.restSec
    ),
    sets: clampInt(
      config.sets,
      INTERVAL_TIMER_LIMITS.sets.min,
      INTERVAL_TIMER_LIMITS.sets.max,
      DEFAULT_INTERVAL_TIMER_CONFIG.sets
    ),
    muted:
      typeof config.muted === 'boolean'
        ? config.muted
        : DEFAULT_INTERVAL_TIMER_CONFIG.muted,
  };
}

export function formatTimerClock(ms: number): string {
  const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const totalSeconds = Math.ceil(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function getTotalWorkoutDurationMs(config: IntervalTimerConfig): number {
  const safe = clampTimerConfig(config);
  const totalSec =
    safe.prepSec +
    safe.sets * safe.workSec +
    Math.max(0, safe.sets - 1) * safe.restSec;
  return totalSec * 1000;
}

export function computeRemainingWorkoutMs(
  snapshot: { phase: TimerPhase; currentSet: number; remainingMs: number },
  config: IntervalTimerConfig
): number {
  const safe = clampTimerConfig(config);
  const rem = Number.isFinite(snapshot.remainingMs)
    ? Math.max(0, snapshot.remainingMs)
    : 0;

  if (snapshot.phase === 'idle') {
    return getTotalWorkoutDurationMs(safe);
  }
  if (snapshot.phase === 'done') {
    return 0;
  }
  if (snapshot.phase === 'prep') {
    const workoutBodyMs =
      (safe.sets * safe.workSec + Math.max(0, safe.sets - 1) * safe.restSec) *
      1000;
    return rem + workoutBodyMs;
  }

  const clampedSet = Math.min(safe.sets, Math.max(1, snapshot.currentSet));
  const futureSets = Math.max(0, safe.sets - clampedSet);

  if (snapshot.phase === 'work') {
    return rem + futureSets * (safe.workSec + safe.restSec) * 1000;
  }

  // phase === 'rest'
  const futureRestSets = Math.max(0, futureSets - 1);
  return rem + (futureSets * safe.workSec + futureRestSets * safe.restSec) * 1000;
}

export function createInitialTimerSnapshot(
  config: IntervalTimerConfig
): IntervalTimerSnapshot {
  const totalMs = getTotalWorkoutDurationMs(config);
  return {
    phase: 'idle',
    currentSet: 0,
    remainingMs: totalMs,
    phaseDurationMs: totalMs,
    totalRemainingMs: totalMs,
  };
}

export function startTimerSnapshot(config: IntervalTimerConfig): {
  snapshot: IntervalTimerSnapshot;
  cue: TimerSoundCue;
} {
  const safe = clampTimerConfig(config);
  const isPrep = safe.prepSec > 0;
  const phase: TimerPhase = isPrep ? 'prep' : 'work';
  const phaseDurationMs = (isPrep ? safe.prepSec : safe.workSec) * 1000;
  const snapshot: IntervalTimerSnapshot = {
    phase,
    currentSet: 1,
    remainingMs: phaseDurationMs,
    phaseDurationMs,
    totalRemainingMs: computeRemainingWorkoutMs(
      { phase, currentSet: 1, remainingMs: phaseDurationMs },
      safe
    ),
  };

  return {
    snapshot,
    cue: isPrep ? 'countdown' : 'work_start',
  };
}

export function advanceTimerSnapshot(
  prev: IntervalTimerSnapshot,
  elapsedMs: number,
  config: IntervalTimerConfig
): { snapshot: IntervalTimerSnapshot; cues: TimerSoundCue[] } {
  const safe = clampTimerConfig(config);

  if (
    prev.phase === 'idle' ||
    prev.phase === 'done' ||
    !Number.isFinite(elapsedMs) ||
    elapsedMs <= 0
  ) {
    return {
      snapshot: {
        ...prev,
        totalRemainingMs: computeRemainingWorkoutMs(prev, safe),
      },
      cues: [],
    };
  }

  let phase: TimerPhase = prev.phase;
  let currentSet = Math.min(safe.sets, Math.max(1, prev.currentSet));
  let remainingMs = Math.max(0, prev.remainingMs);
  let phaseDurationMs = Math.max(0, prev.phaseDurationMs);
  let budget = elapsedMs;
  const cues: TimerSoundCue[] = [];

  while (budget > 0 && phase !== 'done') {
    if (budget < remainingMs) {
      const prevSec = Math.ceil(remainingMs / 1000);
      remainingMs -= budget;
      const nextSec = Math.ceil(remainingMs / 1000);
      budget = 0;

      if (phase === 'prep' || phase === 'work' || phase === 'rest') {
        for (const threshold of COUNTDOWN_THRESHOLDS) {
          if (prevSec > threshold && nextSec === threshold) {
            cues.push('countdown');
            break;
          }
        }
      }
      break;
    }

    budget -= remainingMs;

    if (phase === 'prep') {
      phase = 'work';
      currentSet = 1;
      phaseDurationMs = safe.workSec * 1000;
      remainingMs = phaseDurationMs;
      cues.push('work_start');
    } else if (phase === 'work') {
      if (currentSet >= safe.sets) {
        phase = 'done';
        remainingMs = 0;
        phaseDurationMs = 0;
        budget = 0;
        cues.push('complete');
      } else if (safe.restSec > 0) {
        phase = 'rest';
        phaseDurationMs = safe.restSec * 1000;
        remainingMs = phaseDurationMs;
        cues.push('rest_start');
      } else {
        phase = 'work';
        currentSet += 1;
        phaseDurationMs = safe.workSec * 1000;
        remainingMs = phaseDurationMs;
        cues.push('work_start');
      }
    } else {
      // phase === 'rest'
      phase = 'work';
      currentSet += 1;
      phaseDurationMs = safe.workSec * 1000;
      remainingMs = phaseDurationMs;
      cues.push('work_start');
    }
  }

  const snapshot: IntervalTimerSnapshot = {
    phase,
    currentSet,
    remainingMs,
    phaseDurationMs,
    totalRemainingMs: computeRemainingWorkoutMs(
      { phase, currentSet, remainingMs },
      safe
    ),
  };

  return { snapshot, cues };
}
