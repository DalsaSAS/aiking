import { describe, expect, it } from '@jest/globals';
import {
  DEFAULT_INTERVAL_TIMER_CONFIG,
  advanceTimerSnapshot,
  clampTimerConfig,
  computeRemainingWorkoutMs,
  createInitialTimerSnapshot,
  formatTimerClock,
  getTotalWorkoutDurationMs,
  startTimerSnapshot,
  type IntervalTimerConfig,
} from './interval-timer';

describe('interval-timer helpers', () => {
  it('clamps config values to limits and applies defaults', () => {
    expect(clampTimerConfig({})).toEqual(DEFAULT_INTERVAL_TIMER_CONFIG);
    expect(
      clampTimerConfig({
        prepSec: -10,
        workSec: 9999,
        restSec: -5,
        sets: 0,
        muted: true,
      })
    ).toEqual({
      prepSec: 0,
      workSec: 600,
      restSec: 0,
      sets: 1,
      muted: true,
    });
    expect(
      clampTimerConfig({
        prepSec: 120,
        workSec: 2,
        restSec: 650,
        sets: 100,
      })
    ).toEqual({
      prepSec: 60,
      workSec: 5,
      restSec: 600,
      sets: 50,
      muted: false,
    });
    expect(
      clampTimerConfig({
        prepSec: Number.NaN,
        workSec: 29.6,
        restSec: 14.2,
        sets: 3.4,
      })
    ).toEqual({
      prepSec: 5,
      workSec: 30,
      restSec: 14,
      sets: 3,
      muted: false,
    });
  });

  it('formats milliseconds rounding up to MM:SS', () => {
    expect(formatTimerClock(0)).toBe('00:00');
    expect(formatTimerClock(-500)).toBe('00:00');
    expect(formatTimerClock(1)).toBe('00:01');
    expect(formatTimerClock(29100)).toBe('00:30');
    expect(formatTimerClock(30000)).toBe('00:30');
    expect(formatTimerClock(60000)).toBe('01:00');
    expect(formatTimerClock(65001)).toBe('01:06');
    expect(formatTimerClock(600000)).toBe('10:00');
  });

  it('computes total workout duration with no trailing rest', () => {
    expect(getTotalWorkoutDurationMs(DEFAULT_INTERVAL_TIMER_CONFIG)).toBe(
      (5 + 6 * 30 + 5 * 15) * 1000
    );
    expect(
      getTotalWorkoutDurationMs({
        prepSec: 0,
        workSec: 30,
        restSec: 20,
        sets: 1,
        muted: false,
      })
    ).toBe(30000);
    expect(
      getTotalWorkoutDurationMs({
        prepSec: 5,
        workSec: 10,
        restSec: 0,
        sets: 4,
        muted: false,
      })
    ).toBe(45000);
  });

  it('computes remaining workout time accurately across phases', () => {
    const cfg: IntervalTimerConfig = {
      prepSec: 5,
      workSec: 30,
      restSec: 15,
      sets: 3,
      muted: false,
    };
    const total = getTotalWorkoutDurationMs(cfg); // 5 + 90 + 30 = 125s

    expect(
      computeRemainingWorkoutMs(
        { phase: 'idle', currentSet: 0, remainingMs: total },
        cfg
      )
    ).toBe(125000);
    expect(
      computeRemainingWorkoutMs(
        { phase: 'prep', currentSet: 1, remainingMs: 2000 },
        cfg
      )
    ).toBe(122000);
    expect(
      computeRemainingWorkoutMs(
        { phase: 'work', currentSet: 1, remainingMs: 10000 },
        cfg
      )
    ).toBe(100000); // 10 + 2*(30+15) = 100
    expect(
      computeRemainingWorkoutMs(
        { phase: 'rest', currentSet: 1, remainingMs: 5000 },
        cfg
      )
    ).toBe(80000); // 5 + 2*30 + 1*15 = 80
    expect(
      computeRemainingWorkoutMs(
        { phase: 'rest', currentSet: 2, remainingMs: 5000 },
        cfg
      )
    ).toBe(35000); // 5 + 30 = 35
    expect(
      computeRemainingWorkoutMs(
        { phase: 'work', currentSet: 3, remainingMs: 4000 },
        cfg
      )
    ).toBe(4000);
    expect(
      computeRemainingWorkoutMs(
        { phase: 'done', currentSet: 3, remainingMs: 0 },
        cfg
      )
    ).toBe(0);
  });

  it('starts in prep when prepSec > 0 and directly in work when prepSec === 0', () => {
    const withPrep = startTimerSnapshot({
      prepSec: 5,
      workSec: 30,
      restSec: 15,
      sets: 3,
      muted: false,
    });
    expect(withPrep.cue).toBe('countdown');
    expect(withPrep.snapshot.phase).toBe('prep');
    expect(withPrep.snapshot.currentSet).toBe(1);
    expect(withPrep.snapshot.remainingMs).toBe(5000);
    expect(withPrep.snapshot.totalRemainingMs).toBe(125000);

    const noPrep = startTimerSnapshot({
      prepSec: 0,
      workSec: 20,
      restSec: 10,
      sets: 2,
      muted: false,
    });
    expect(noPrep.cue).toBe('work_start');
    expect(noPrep.snapshot.phase).toBe('work');
    expect(noPrep.snapshot.currentSet).toBe(1);
    expect(noPrep.snapshot.remainingMs).toBe(20000);
    expect(noPrep.snapshot.totalRemainingMs).toBe(50000);
  });

  it('emits 3-2-1 countdown cues exactly once per second boundary', () => {
    const cfg: IntervalTimerConfig = {
      prepSec: 5,
      workSec: 10,
      restSec: 5,
      sets: 2,
      muted: false,
    };
    let snap = startTimerSnapshot(cfg).snapshot;
    const cues: string[] = [];

    for (let i = 0; i < 45; i += 1) {
      const step = advanceTimerSnapshot(snap, 100, cfg);
      snap = step.snapshot;
      cues.push(...step.cues);
    }
    // 45 * 100ms = 4.5s elapsed -> remaining 500ms in prep
    expect(snap.phase).toBe('prep');
    expect(snap.remainingMs).toBe(500);
    expect(cues).toEqual(['countdown', 'countdown', 'countdown']);

    // Finish prep -> transitions to work
    const finishPrep = advanceTimerSnapshot(snap, 500, cfg);
    expect(finishPrep.snapshot.phase).toBe('work');
    expect(finishPrep.snapshot.currentSet).toBe(1);
    expect(finishPrep.cues).toEqual(['work_start']);
  });

  it('skips rest when restSec === 0 and finishes after last set without trailing rest', () => {
    const cfg: IntervalTimerConfig = {
      prepSec: 0,
      workSec: 10,
      restSec: 0,
      sets: 2,
      muted: false,
    };
    let snap = startTimerSnapshot(cfg).snapshot;

    const toSet2 = advanceTimerSnapshot(snap, 10000, cfg);
    expect(toSet2.snapshot.phase).toBe('work');
    expect(toSet2.snapshot.currentSet).toBe(2);
    expect(toSet2.snapshot.remainingMs).toBe(10000);
    expect(toSet2.cues).toEqual(['work_start']);

    const finish = advanceTimerSnapshot(toSet2.snapshot, 10000, cfg);
    expect(finish.snapshot.phase).toBe('done');
    expect(finish.snapshot.remainingMs).toBe(0);
    expect(finish.snapshot.totalRemainingMs).toBe(0);
    expect(finish.cues).toEqual(['complete']);
  });

  it('progresses work -> rest -> work -> done with no trailing rest', () => {
    const cfg: IntervalTimerConfig = {
      prepSec: 0,
      workSec: 10,
      restSec: 5,
      sets: 2,
      muted: false,
    };
    let snap = startTimerSnapshot(cfg).snapshot;

    const toRest = advanceTimerSnapshot(snap, 10000, cfg);
    expect(toRest.snapshot.phase).toBe('rest');
    expect(toRest.snapshot.currentSet).toBe(1);
    expect(toRest.snapshot.remainingMs).toBe(5000);
    expect(toRest.snapshot.totalRemainingMs).toBe(15000);
    expect(toRest.cues).toEqual(['rest_start']);

    const toWork2 = advanceTimerSnapshot(toRest.snapshot, 5000, cfg);
    expect(toWork2.snapshot.phase).toBe('work');
    expect(toWork2.snapshot.currentSet).toBe(2);
    expect(toWork2.snapshot.remainingMs).toBe(10000);
    expect(toWork2.snapshot.totalRemainingMs).toBe(10000);
    expect(toWork2.cues).toEqual(['work_start']);

    const done = advanceTimerSnapshot(toWork2.snapshot, 10000, cfg);
    expect(done.snapshot.phase).toBe('done');
    expect(done.snapshot.currentSet).toBe(2);
    expect(done.snapshot.remainingMs).toBe(0);
    expect(done.snapshot.totalRemainingMs).toBe(0);
    expect(done.cues).toEqual(['complete']);
  });

  it('handles large elapsedMs jumps across multiple phases cleanly', () => {
    const cfg: IntervalTimerConfig = {
      prepSec: 5,
      workSec: 10,
      restSec: 5,
      sets: 2,
      muted: false,
    };
    const start = startTimerSnapshot(cfg).snapshot;

    // Jump 22s: 5s prep + 10s work1 + 5s rest1 + 2s into work2 (8s left)
    const mid = advanceTimerSnapshot(start, 22000, cfg);
    expect(mid.snapshot.phase).toBe('work');
    expect(mid.snapshot.currentSet).toBe(2);
    expect(mid.snapshot.remainingMs).toBe(8000);
    expect(mid.snapshot.totalRemainingMs).toBe(8000);
    expect(mid.cues).toEqual(['work_start', 'rest_start', 'work_start']);

    // Jump way past completion
    const end = advanceTimerSnapshot(mid.snapshot, 999000, cfg);
    expect(end.snapshot.phase).toBe('done');
    expect(end.snapshot.currentSet).toBe(2);
    expect(end.snapshot.remainingMs).toBe(0);
    expect(end.snapshot.totalRemainingMs).toBe(0);
    expect(end.cues).toEqual(['complete']);
  });

  it('ignores non-positive elapsedMs and idle/done snapshots', () => {
    const cfg = DEFAULT_INTERVAL_TIMER_CONFIG;
    const idle = createInitialTimerSnapshot(cfg);
    expect(advanceTimerSnapshot(idle, 1000, cfg)).toEqual({
      snapshot: idle,
      cues: [],
    });

    const active = startTimerSnapshot(cfg).snapshot;
    expect(advanceTimerSnapshot(active, 0, cfg)).toEqual({
      snapshot: active,
      cues: [],
    });
    expect(advanceTimerSnapshot(active, -250, cfg)).toEqual({
      snapshot: active,
      cues: [],
    });
  });
});
