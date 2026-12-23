import { Platform } from 'react-native';
import type { TimerSoundCue } from './interval-timer';

interface NativeAudioPlayerLike {
  play: () => void;
  seekTo?: (seconds: number) => Promise<void> | void;
  remove?: () => void;
}

interface ExpoAudioModuleLike {
  createAudioPlayer?: (source: unknown) => NativeAudioPlayerLike;
  setAudioModeAsync?: (mode: Record<string, unknown>) => Promise<void>;
}

interface HapticsModuleLike {
  selectionAsync?: () => Promise<void>;
  impactAsync?: (style: unknown) => Promise<void>;
  notificationAsync?: (type: unknown) => Promise<void>;
  ImpactFeedbackStyle?: { Light?: unknown; Medium?: unknown };
  NotificationFeedbackType?: { Success?: unknown };
}

interface WebAudioSlot {
  el: HTMLAudioElement;
  unlocked: boolean;
  playGen: number;
}

const SOUND_ASSETS: Record<TimerSoundCue, () => unknown> = {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  countdown: () => require('../../assets/sounds/countdown.wav'),
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  work_start: () => require('../../assets/sounds/work-start.wav'),
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  rest_start: () => require('../../assets/sounds/rest-start.wav'),
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  complete: () => require('../../assets/sounds/complete.wav'),
};

const ALL_CUES: readonly TimerSoundCue[] = [
  'countdown',
  'work_start',
  'rest_start',
  'complete',
];

let cachedExpoAudio: ExpoAudioModuleLike | null | undefined;
let cachedHaptics: HapticsModuleLike | null | undefined;
let nativePlayers: Partial<Record<TimerSoundCue, NativeAudioPlayerLike>> | null =
  null;
let nativeAudioModeConfigured = false;
let webAudioContext: AudioContext | null = null;
let webAudioSessionConfigured = false;
let webAudioUnlocked = false;
let webAudioSlots: Partial<Record<TimerSoundCue, WebAudioSlot>> | null = null;

function resolveWebAssetUrl(mod: unknown): string | null {
  if (typeof mod === 'string' && mod.length > 0) {
    return mod;
  }
  if (mod && typeof mod === 'object') {
    const rec = mod as { uri?: unknown; default?: unknown };
    if (typeof rec.uri === 'string' && rec.uri.length > 0) {
      return rec.uri;
    }
    if (typeof rec.default === 'string' && rec.default.length > 0) {
      return rec.default;
    }
  }
  return null;
}

function getWebAudioSlots(): Partial<Record<TimerSoundCue, WebAudioSlot>> | null {
  if (Platform.OS !== 'web') {
    return null;
  }
  if (webAudioSlots) {
    return webAudioSlots;
  }
  if (typeof Audio !== 'function') {
    return null;
  }
  const slots: Partial<Record<TimerSoundCue, WebAudioSlot>> = {};
  for (const cue of ALL_CUES) {
    try {
      const url = resolveWebAssetUrl(SOUND_ASSETS[cue]());
      if (!url) {
        continue;
      }
      const el = new Audio(url);
      el.preload = 'auto';
      (el as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      el.setAttribute?.('playsinline', '');
      slots[cue] = { el, unlocked: false, playGen: 0 };
    } catch {
      // Ignore individual element init errors; Web Audio fallback handles it.
    }
  }
  webAudioSlots = slots;
  return webAudioSlots;
}

function ensureWebAudioSessionPlayback(): void {
  if (Platform.OS !== 'web' || webAudioSessionConfigured) {
    return;
  }
  try {
    const nav = (globalThis as unknown as {
      navigator?: { audioSession?: { type?: string } };
    }).navigator;
    if (nav?.audioSession && 'type' in nav.audioSession) {
      nav.audioSession.type = 'playback';
      webAudioSessionConfigured = true;
    }
  } catch {
    // Ignore unsupported audioSession environments.
  }
}

function primeWebAudioContext(ctx: AudioContext): void {
  if (webAudioUnlocked) {
    return;
  }
  try {
    const buffer = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
    if (ctx.state === 'running') {
      webAudioUnlocked = true;
    }
  } catch {
    // Ignore silent buffer unlock errors.
  }
}

function getExpoAudio(): ExpoAudioModuleLike | null {
  if (Platform.OS === 'web') {
    return null;
  }
  if (cachedExpoAudio !== undefined) {
    return cachedExpoAudio;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedExpoAudio = require('expo-audio') as ExpoAudioModuleLike;
  } catch {
    cachedExpoAudio = null;
  }
  return cachedExpoAudio;
}

function getHaptics(): HapticsModuleLike | null {
  if (Platform.OS === 'web') {
    return null;
  }
  if (cachedHaptics !== undefined) {
    return cachedHaptics;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedHaptics = require('expo-haptics') as HapticsModuleLike;
  } catch {
    cachedHaptics = null;
  }
  return cachedHaptics;
}

function getWebAudioContext(): AudioContext | null {
  if (Platform.OS !== 'web') {
    return null;
  }
  try {
    if (webAudioContext && webAudioContext.state !== 'closed') {
      return webAudioContext;
    }
    const win = globalThis as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const AudioCtx = win.AudioContext ?? win.webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    webAudioContext = new AudioCtx();
    return webAudioContext;
  } catch {
    return null;
  }
}

function scheduleWebTone(
  ctx: AudioContext,
  frequency: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain = 0.22
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const start = ctx.currentTime + startOffsetSec;
  const end = start + durationSec;
  const attack = Math.min(0.012, durationSec * 0.25);
  const release = Math.min(0.035, durationSec * 0.45);

  osc.type = 'sine';
  osc.frequency.setValueAtTime(frequency, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + attack);
  gain.gain.setValueAtTime(peakGain, Math.max(start + attack, end - release));
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(start);
  osc.stop(end + 0.01);
}

function playWebOscillatorCue(cue: TimerSoundCue): void {
  ensureWebAudioSessionPlayback();
  const ctx = getWebAudioContext();
  if (!ctx) {
    return;
  }

  const dispatch = () => {
    try {
      primeWebAudioContext(ctx);
      switch (cue) {
        case 'countdown':
          scheduleWebTone(ctx, 880, 0, 0.12, 0.2);
          break;
        case 'work_start':
          scheduleWebTone(ctx, 1046, 0, 0.09, 0.24);
          scheduleWebTone(ctx, 1318, 0.105, 0.18, 0.24);
          break;
        case 'rest_start':
          scheduleWebTone(ctx, 784, 0, 0.09, 0.2);
          scheduleWebTone(ctx, 523, 0.105, 0.2, 0.2);
          break;
        case 'complete':
          scheduleWebTone(ctx, 523.25, 0, 0.14, 0.22);
          scheduleWebTone(ctx, 659.25, 0.13, 0.14, 0.22);
          scheduleWebTone(ctx, 783.99, 0.26, 0.28, 0.24);
          break;
      }
    } catch {
      // Ignore browser audio errors
    }
  };

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().then(dispatch, () => {});
      return;
    }
    dispatch();
  } catch {
    // Ignore browser audio errors
  }
}

function playWebCue(cue: TimerSoundCue): void {
  ensureWebAudioSessionPlayback();
  const slots = getWebAudioSlots();
  const slot = slots?.[cue];
  if (!slot) {
    playWebOscillatorCue(cue);
    return;
  }

  try {
    slot.playGen += 1;
    slot.el.muted = false;
    slot.el.volume = 1;
    try {
      slot.el.currentTime = 0;
    } catch {
      // Ignore seek error before metadata loads.
    }
    const playResult = slot.el.play();
    if (playResult && typeof playResult.then === 'function') {
      void playResult.then(
        () => {
          slot.unlocked = true;
        },
        () => {
          playWebOscillatorCue(cue);
        }
      );
    } else {
      slot.unlocked = true;
    }
  } catch {
    playWebOscillatorCue(cue);
  }
}

function ensureNativeAudioReady(): Partial<
  Record<TimerSoundCue, NativeAudioPlayerLike>
> | null {
  const audio = getExpoAudio();
  if (!audio?.createAudioPlayer) {
    return null;
  }

  if (!nativeAudioModeConfigured && typeof audio.setAudioModeAsync === 'function') {
    nativeAudioModeConfigured = true;
    void audio
      .setAudioModeAsync({
        playsInSilentMode: true,
        interruptionMode: 'mixWithOthers',
      })
      .catch(() => {});
  }

  if (nativePlayers) {
    return nativePlayers;
  }

  try {
    nativePlayers = {
      countdown: audio.createAudioPlayer(
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require('../../assets/sounds/countdown.wav')
      ),
      work_start: audio.createAudioPlayer(
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require('../../assets/sounds/work-start.wav')
      ),
      rest_start: audio.createAudioPlayer(
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require('../../assets/sounds/rest-start.wav')
      ),
      complete: audio.createAudioPlayer(
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require('../../assets/sounds/complete.wav')
      ),
    };
  } catch {
    nativePlayers = {};
  }
  return nativePlayers;
}

function playNativeCue(cue: TimerSoundCue): void {
  const players = ensureNativeAudioReady();
  const player = players?.[cue];
  if (!player) {
    return;
  }

  const startPlayback = () => {
    try {
      player.play();
    } catch {
      // Ignore playback errors
    }
  };

  try {
    if (typeof player.seekTo === 'function') {
      Promise.resolve(player.seekTo(0)).then(startPlayback, startPlayback);
    } else {
      startPlayback();
    }
  } catch {
    startPlayback();
  }
}

function triggerHapticCue(cue: TimerSoundCue): void {
  const haptics = getHaptics();
  if (!haptics) {
    return;
  }
  try {
    switch (cue) {
      case 'countdown':
        void haptics.selectionAsync?.()?.catch(() => {});
        break;
      case 'work_start':
        void haptics
          .impactAsync?.(haptics.ImpactFeedbackStyle?.Medium ?? 'medium')
          ?.catch(() => {});
        break;
      case 'rest_start':
        void haptics
          .impactAsync?.(haptics.ImpactFeedbackStyle?.Light ?? 'light')
          ?.catch(() => {});
        break;
      case 'complete':
        void haptics
          .notificationAsync?.(
            haptics.NotificationFeedbackType?.Success ?? 'success'
          )
          ?.catch(() => {});
        break;
    }
  } catch {
    // Ignore haptic errors
  }
}

export function unlockTimerAudio(skipCue?: TimerSoundCue): void {
  if (Platform.OS === 'web') {
    ensureWebAudioSessionPlayback();

    const slots = getWebAudioSlots();
    if (slots) {
      for (const cue of ALL_CUES) {
        if (cue === skipCue) {
          continue;
        }
        const slot = slots[cue];
        if (!slot || slot.unlocked) {
          continue;
        }
        try {
          const gen = ++slot.playGen;
          slot.el.muted = true;
          const playResult = slot.el.play();
          if (playResult && typeof playResult.then === 'function') {
            void playResult.then(
              () => {
                slot.unlocked = true;
                if (slot.playGen === gen) {
                  slot.el.pause();
                  try {
                    slot.el.currentTime = 0;
                  } catch {
                    // Ignore seek error.
                  }
                  slot.el.muted = false;
                }
              },
              () => {
                if (slot.playGen === gen) {
                  slot.el.muted = false;
                }
              }
            );
          } else {
            slot.unlocked = true;
            slot.el.pause();
            slot.el.muted = false;
          }
        } catch {
          slot.el.muted = false;
        }
      }
    }

    const ctx = getWebAudioContext();
    if (!ctx) {
      return;
    }
    try {
      primeWebAudioContext(ctx);
      if (ctx.state === 'suspended') {
        void ctx.resume().then(
          () => {
            primeWebAudioContext(ctx);
          },
          () => {}
        );
      }
    } catch {
      // Ignore browser unlock errors.
    }
    return;
  }
  ensureNativeAudioReady();
}

export function playTimerCue(cue: TimerSoundCue, muted: boolean): void {
  triggerHapticCue(cue);
  if (muted) {
    return;
  }
  if (Platform.OS === 'web') {
    playWebCue(cue);
    return;
  }
  playNativeCue(cue);
}
