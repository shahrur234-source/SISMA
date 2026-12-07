export type NotificationSoundPreset = 'sisma' | 'tegas' | 'lembut' | 'modern';

export const CUSTOM_SISMA_SOUND_URL = '/sisma-notif.mp3?v=2';

export interface NotificationSoundPrefs {
  enabled: boolean;
  preset: NotificationSoundPreset;
  volume: number; // 0.1 - 1.0
}

export interface NotificationSoundOption {
  id: NotificationSoundPreset;
  label: string;
  description: string;
}

export const NOTIFICATION_SOUND_OPTIONS: NotificationSoundOption[] = [
  {
    id: 'sisma',
    label: 'Suara SISMA',
    description: 'Nada suara khas "SISMA" sebagai notifikasi pemberitahuan utama aplikasi.',
  },
  {
    id: 'tegas',
    label: 'Nada Tegas',
    description: 'Jelas, cerah, dan mudah terdengar untuk notifikasi QRIS, aduan, & reset sandi (2 dtk).',
  },
  {
    id: 'modern',
    label: 'Chime Modern',
    description: 'Nada ding-dong harmonis yang bersih dan rapi (2 dtk).',
  },
  {
    id: 'lembut',
    label: 'Lonceng Lembut',
    description: 'Hangat dan tenang, nyaman untuk suasana majlis (2 dtk).',
  },
];

const STORAGE_KEY = 'sisma_notification_sound_v2';

const DEFAULT_PREFS: NotificationSoundPrefs = {
  enabled: true,
  preset: 'sisma',
  volume: 0.9,
};

let sharedAudioCtx: AudioContext | null = null;
let decodedSismaBuffer: AudioBuffer | null = null;
let decodingPromise: Promise<AudioBuffer | null> | null = null;
let sharedHtmlAudio: HTMLAudioElement | null = null;
let unlockBound = false;

function getSharedHtmlAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedHtmlAudio) {
    sharedHtmlAudio = new Audio(CUSTOM_SISMA_SOUND_URL);
    sharedHtmlAudio.preload = 'auto';
  }
  return sharedHtmlAudio;
}

async function loadSismaAudioBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
  if (decodedSismaBuffer) return decodedSismaBuffer;
  if (decodingPromise) return decodingPromise;
  decodingPromise = (async () => {
    try {
      const res = await fetch(CUSTOM_SISMA_SOUND_URL);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      decodedSismaBuffer = await ctx.decodeAudioData(arr.slice(0));
      return decodedSismaBuffer;
    } catch {
      return null;
    } finally {
      decodingPromise = null;
    }
  })();
  return decodingPromise;
}

let activeBufferSource: AudioBufferSourceNode | null = null;
let lastPlayedAt = 0;

function configureAmbientAudioSession(): void {
  try {
    const nav = navigator as unknown as { audioSession?: { type?: string } };
    if (nav?.audioSession && nav.audioSession.type !== 'ambient') {
      nav.audioSession.type = 'ambient';
    }
  } catch {
    // Ignore on browsers without Audio Session API
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    configureAmbientAudioSession();
    try {
      // Gunakan buffer 'playback' agar suara jernih dan tidak tersendat di HP Android
      sharedAudioCtx = new Ctx({ latencyHint: 'playback' });
    } catch {
      sharedAudioCtx = new Ctx();
    }
  }
  return sharedAudioCtx;
}

export function setupNotificationAudioUnlock(): () => void {
  if (typeof window === 'undefined' || unlockBound) {
    return () => {};
  }
  unlockBound = true;
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if (!decodedSismaBuffer && !decodingPromise) {
        void loadSismaAudioBuffer(ctx);
      }
    }
    const audioEl = getSharedHtmlAudio();
    if (audioEl && audioEl.readyState === 0) {
      try {
        audioEl.load();
      } catch {
        // ignore preload error
      }
    }
  };
  const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'click'];
  for (const ev of events) {
    window.addEventListener(ev, unlock, { passive: true });
  }
  return () => {
    unlockBound = false;
    for (const ev of events) {
      window.removeEventListener(ev, unlock);
    }
  };
}

export function getNotificationSoundPrefs(): NotificationSoundPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotificationSoundPrefs>;
    const preset: NotificationSoundPreset =
      parsed.preset === 'sisma' ||
      parsed.preset === 'tegas' ||
      parsed.preset === 'lembut' ||
      parsed.preset === 'modern'
        ? parsed.preset
        : DEFAULT_PREFS.preset;
    const volume =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.min(1, Math.max(0.1, parsed.volume))
        : DEFAULT_PREFS.volume;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_PREFS.enabled,
      preset,
      volume,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveNotificationSoundPrefs(next: NotificationSoundPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

interface ToneNote {
  freq: number;
  start: number; // seconds offset
  duration: number; // seconds
  gain: number;
  type: OscillatorType;
  harmonicFreq?: number;
  harmonicGain?: number;
}

function getNotesForPreset(preset: NotificationSoundPreset): ToneNote[] {
  if (preset === 'tegas') {
    // Crisp, clear, authoritative 2.0-second alert pattern (two assertive chimes + bright tail)
    return [
      { freq: 783.99, start: 0.0, duration: 0.22, gain: 0.42, type: 'triangle', harmonicFreq: 1567.98, harmonicGain: 0.14 }, // G5
      { freq: 1046.5, start: 0.16, duration: 0.28, gain: 0.48, type: 'triangle', harmonicFreq: 2093.0, harmonicGain: 0.16 }, // C6
      { freq: 1318.51, start: 0.36, duration: 0.45, gain: 0.46, type: 'triangle', harmonicFreq: 2637.02, harmonicGain: 0.12 }, // E6
      // Crisp second confirmation hit for instant attention
      { freq: 1046.5, start: 0.92, duration: 0.24, gain: 0.4, type: 'triangle', harmonicFreq: 2093.0, harmonicGain: 0.12 }, // C6
      { freq: 1567.98, start: 1.1, duration: 0.88, gain: 0.45, type: 'sine', harmonicFreq: 3135.96, harmonicGain: 0.1 }, // G6 resonant tail to ~1.98s
    ];
  }
  if (preset === 'modern') {
    // Clean modern ding-dong chime (~2.0s)
    return [
      { freq: 880.0, start: 0.0, duration: 0.42, gain: 0.38, type: 'sine', harmonicFreq: 1760.0, harmonicGain: 0.1 }, // A5
      { freq: 659.25, start: 0.34, duration: 0.55, gain: 0.35, type: 'sine', harmonicFreq: 1318.51, harmonicGain: 0.08 }, // E5
      { freq: 880.0, start: 0.95, duration: 0.35, gain: 0.36, type: 'sine', harmonicFreq: 1760.0, harmonicGain: 0.09 }, // A5
      { freq: 1108.73, start: 1.22, duration: 0.78, gain: 0.38, type: 'sine', harmonicFreq: 2217.46, harmonicGain: 0.08 }, // C#6 -> ~2.0s
    ];
  }
  // 'lembut' — warm harmonic bell (~2.0s)
  return [
    { freq: 523.25, start: 0.0, duration: 0.75, gain: 0.3, type: 'sine', harmonicFreq: 1046.5, harmonicGain: 0.08 }, // C5
    { freq: 659.25, start: 0.28, duration: 0.8, gain: 0.28, type: 'sine', harmonicFreq: 1318.51, harmonicGain: 0.07 }, // E5
    { freq: 783.99, start: 0.56, duration: 0.9, gain: 0.28, type: 'sine', harmonicFreq: 1567.98, harmonicGain: 0.07 }, // G5
    { freq: 1046.5, start: 0.9, duration: 1.1, gain: 0.32, type: 'sine', harmonicFreq: 2093.0, harmonicGain: 0.06 }, // C6 -> ~2.0s
  ];
}

export async function playNotificationSound(
  presetOverride?: NotificationSoundPreset,
  forcePlay = false,
  volumeOverride?: number
): Promise<boolean> {
  const prefs = getNotificationSoundPrefs();
  if (!forcePlay && !prefs.enabled) return false;

  const preset = presetOverride ?? prefs.preset;
  const masterVolume =
    typeof volumeOverride === 'number'
      ? Math.min(1, Math.max(0.05, volumeOverride))
      : prefs.volume;

  const nowMs = Date.now();
  if (!forcePlay && nowMs - lastPlayedAt < 500) {
    return false;
  }
  lastPlayedAt = nowMs;

  if (preset === 'sisma') {
    configureAmbientAudioSession();
    // 1. Putar via Web Audio AudioBuffer dengan buffer playback & fade-in halus agar bebas klik/tersendat
    const ctx = getAudioContext();
    if (ctx) {
      let justResumed = false;
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
          justResumed = true;
        } catch {
          // continue to HTMLAudio fallback
        }
      }
      if (ctx.state === 'running') {
        const buffer = await loadSismaAudioBuffer(ctx);
        if (buffer) {
          if (activeBufferSource) {
            try {
              activeBufferSource.stop();
              activeBufferSource.disconnect();
            } catch {
              // ignore already-stopped source
            }
            activeBufferSource = null;
          }
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          const gainNode = ctx.createGain();
          const startAt = ctx.currentTime + (justResumed ? 0.08 : 0.025);
          gainNode.gain.setValueAtTime(0.0001, startAt);
          gainNode.gain.linearRampToValueAtTime(masterVolume, startAt + 0.015);
          source.connect(gainNode);
          gainNode.connect(ctx.destination);
          source.onended = () => {
            if (activeBufferSource === source) activeBufferSource = null;
            try {
              source.disconnect();
              gainNode.disconnect();
            } catch {
              // ignore
            }
          };
          activeBufferSource = source;
          source.start(startAt);
          return true;
        }
      }
    }

    // 2. Coba putar via HTMLAudioElement yang sudah di-unlock
    const audioEl = getSharedHtmlAudio();
    if (audioEl) {
      try {
        audioEl.muted = false;
        audioEl.pause();
        audioEl.currentTime = 0;
        audioEl.volume = masterVolume;
        await audioEl.play();
        return true;
      } catch {
        // coba instance Audio baru di bawah
      }
    }

    // 3. Fallback instance Audio baru (penting saat dipanggil langsung dari klik tombol)
    try {
      const freshAudio = new Audio(CUSTOM_SISMA_SOUND_URL);
      freshAudio.volume = masterVolume;
      await freshAudio.play();
      return true;
    } catch {
      return false;
    }
  }

  const ctx = getAudioContext();
  if (!ctx) return false;

  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  if (ctx.state !== 'running') return false;

  const now = ctx.currentTime + 0.02;
  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(masterVolume, now);
  masterGain.connect(ctx.destination);

  const notes = getNotesForPreset(preset);
  for (const n of notes) {
    const startAt = now + n.start;
    const endAt = startAt + n.duration;

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = n.type;
    osc.frequency.setValueAtTime(n.freq, startAt);

    env.gain.setValueAtTime(0.0001, startAt);
    env.gain.linearRampToValueAtTime(n.gain, startAt + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, endAt);

    osc.connect(env);
    env.connect(masterGain);
    osc.start(startAt);
    osc.stop(endAt + 0.03);

    if (n.harmonicFreq && n.harmonicGain) {
      const hOsc = ctx.createOscillator();
      const hEnv = ctx.createGain();
      hOsc.type = 'sine';
      hOsc.frequency.setValueAtTime(n.harmonicFreq, startAt);

      hEnv.gain.setValueAtTime(0.0001, startAt);
      hEnv.gain.linearRampToValueAtTime(n.harmonicGain, startAt + 0.01);
      hEnv.gain.exponentialRampToValueAtTime(0.0001, startAt + n.duration * 0.65);

      hOsc.connect(hEnv);
      hEnv.connect(masterGain);
      hOsc.start(startAt);
      hOsc.stop(startAt + n.duration * 0.68);
    }
  }

  return true;
}
