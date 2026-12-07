export type NotificationSoundPreset = 'sisma' | 'custom';

export const CUSTOM_SISMA_SOUND_URL = '/sisma-notif.mp3?v=2';
export const MAX_CUSTOM_SOUND_BYTES = 5 * 1024 * 1024; // 5 MB

export interface NotificationSoundPrefs {
  enabled: boolean;
  preset: NotificationSoundPreset;
  volume: number; // 0.1 - 1.0
  customName?: string;
}

const STORAGE_KEY = 'sisma_notification_sound_v3';
const IDB_NAME = 'sisma_custom_notif_db';
const IDB_STORE = 'sounds';
const IDB_KEY = 'custom_notification_audio';

const DEFAULT_PREFS: NotificationSoundPrefs = {
  enabled: true,
  preset: 'sisma',
  volume: 0.9,
  customName: undefined,
};

let sharedAudioCtx: AudioContext | null = null;
let decodedSismaBuffer: AudioBuffer | null = null;
let decodingSismaPromise: Promise<AudioBuffer | null> | null = null;
let decodedCustomBuffer: AudioBuffer | null = null;
let decodingCustomPromise: Promise<AudioBuffer | null> | null = null;
let cachedCustomObjectUrl: string | null = null;
let activeBufferSource: AudioBufferSourceNode | null = null;
let activeHtmlAudio: HTMLAudioElement | null = null;
let sharedSismaHtmlAudio: HTMLAudioElement | null = null;
let lastPlayedAt = 0;
let unlockBound = false;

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
      sharedAudioCtx = new Ctx({ latencyHint: 'playback' });
    } catch {
      sharedAudioCtx = new Ctx();
    }
  }
  return sharedAudioCtx;
}

function openSoundDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Penyimpanan audio tidak didukung di browser ini.'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan audio.'));
  });
}

async function readCustomSoundBlob(): Promise<Blob | null> {
  try {
    const db = await openSoundDb();
    return await new Promise<Blob | null>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const getReq = store.get(IDB_KEY);
      getReq.onsuccess = () => {
        const val = getReq.result;
        resolve(val instanceof Blob ? val : null);
      };
      getReq.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    });
  } catch {
    return null;
  }
}

async function writeCustomSoundBlob(blob: Blob): Promise<void> {
  const db = await openSoundDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(blob, IDB_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Gagal menyimpan file audio.'));
    };
  });
}

async function deleteCustomSoundBlob(): Promise<void> {
  try {
    const db = await openSoundDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // ignore cleanup error
  }
}

function revokeCustomObjectUrl(): void {
  if (cachedCustomObjectUrl) {
    try {
      URL.revokeObjectURL(cachedCustomObjectUrl);
    } catch {
      // ignore
    }
    cachedCustomObjectUrl = null;
  }
}

export async function saveCustomNotificationSound(file: File): Promise<NotificationSoundPrefs> {
  if (file.size > MAX_CUSTOM_SOUND_BYTES) {
    throw new Error('Ukuran file audio terlalu besar. Maksimal 5 MB.');
  }
  const isAudioMime = !file.type || file.type.startsWith('audio/') || file.type === 'video/mpeg';
  const hasAudioExt = /\.(mp3|wav|ogg|m4a|aac|flac|opus|mpeg|webm)$/i.test(file.name);
  if (!isAudioMime && !hasAudioExt) {
    throw new Error('Format file tidak didukung. Pilih file audio (MP3, WAV, M4A, OGG).');
  }

  const blob = new Blob([await file.arrayBuffer()], {
    type: file.type && file.type.startsWith('audio/') ? file.type : 'audio/mpeg',
  });
  await writeCustomSoundBlob(blob);

  // Reset cached decoded buffer & object URL so next play immediately uses the new file
  decodedCustomBuffer = null;
  decodingCustomPromise = null;
  revokeCustomObjectUrl();

  const ctx = getAudioContext();
  if (ctx) {
    try {
      const arr = await blob.arrayBuffer();
      decodedCustomBuffer = await ctx.decodeAudioData(arr.slice(0));
    } catch {
      // HTMLAudio fallback will still play formats Web Audio cannot decode
      decodedCustomBuffer = null;
    }
  }

  const prev = getNotificationSoundPrefs();
  const next: NotificationSoundPrefs = {
    ...prev,
    enabled: true,
    preset: 'custom',
    customName: file.name.trim() || 'Notifikasi Kustom',
  };
  saveNotificationSoundPrefs(next);
  return next;
}

export async function removeCustomNotificationSound(): Promise<NotificationSoundPrefs> {
  stopActiveNotificationSound();
  await deleteCustomSoundBlob();
  decodedCustomBuffer = null;
  decodingCustomPromise = null;
  revokeCustomObjectUrl();

  const prev = getNotificationSoundPrefs();
  const next: NotificationSoundPrefs = {
    ...prev,
    preset: 'sisma',
    customName: undefined,
  };
  saveNotificationSoundPrefs(next);
  return next;
}

export async function getCustomSoundDownloadUrl(): Promise<{ url: string; fileName: string } | null> {
  const blob = await readCustomSoundBlob();
  if (!blob) return null;
  revokeCustomObjectUrl();
  cachedCustomObjectUrl = URL.createObjectURL(blob);
  const prefs = getNotificationSoundPrefs();
  return {
    url: cachedCustomObjectUrl,
    fileName: prefs.customName || 'Notifikasi-Kustom-SISMA.mp3',
  };
}

function getSharedSismaHtmlAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedSismaHtmlAudio) {
    sharedSismaHtmlAudio = new Audio(CUSTOM_SISMA_SOUND_URL);
    sharedSismaHtmlAudio.preload = 'auto';
  }
  return sharedSismaHtmlAudio;
}

async function loadSismaAudioBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
  if (decodedSismaBuffer) return decodedSismaBuffer;
  if (decodingSismaPromise) return decodingSismaPromise;
  decodingSismaPromise = (async () => {
    try {
      const res = await fetch(CUSTOM_SISMA_SOUND_URL);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      decodedSismaBuffer = await ctx.decodeAudioData(arr.slice(0));
      return decodedSismaBuffer;
    } catch {
      return null;
    } finally {
      decodingSismaPromise = null;
    }
  })();
  return decodingSismaPromise;
}

async function loadCustomAudioBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
  if (decodedCustomBuffer) return decodedCustomBuffer;
  if (decodingCustomPromise) return decodingCustomPromise;
  decodingCustomPromise = (async () => {
    try {
      const blob = await readCustomSoundBlob();
      if (!blob) return null;
      const arr = await blob.arrayBuffer();
      decodedCustomBuffer = await ctx.decodeAudioData(arr.slice(0));
      return decodedCustomBuffer;
    } catch {
      return null;
    } finally {
      decodingCustomPromise = null;
    }
  })();
  return decodingCustomPromise;
}

export function stopActiveNotificationSound(): void {
  if (activeBufferSource) {
    try {
      activeBufferSource.stop();
      activeBufferSource.disconnect();
    } catch {
      // ignore already-stopped source
    }
    activeBufferSource = null;
  }
  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.pause();
      activeHtmlAudio.currentTime = 0;
    } catch {
      // ignore
    }
    activeHtmlAudio = null;
  }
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
      if (!decodedSismaBuffer && !decodingSismaPromise) {
        void loadSismaAudioBuffer(ctx);
      }
      const prefs = getNotificationSoundPrefs();
      if (prefs.preset === 'custom' && !decodedCustomBuffer && !decodingCustomPromise) {
        void loadCustomAudioBuffer(ctx);
      }
    }
    const audioEl = getSharedSismaHtmlAudio();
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
    const customName =
      typeof parsed.customName === 'string' && parsed.customName.trim()
        ? parsed.customName.trim()
        : undefined;
    const preset: NotificationSoundPreset =
      parsed.preset === 'custom' && customName ? 'custom' : 'sisma';
    const volume =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.min(1, Math.max(0.1, parsed.volume))
        : DEFAULT_PREFS.volume;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_PREFS.enabled,
      preset,
      volume,
      customName,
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

function playDecodedBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  masterVolume: number,
  justResumed: boolean
): boolean {
  stopActiveNotificationSound();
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

export async function playNotificationSound(
  presetOverride?: NotificationSoundPreset,
  forcePlay = false,
  volumeOverride?: number
): Promise<boolean> {
  const prefs = getNotificationSoundPrefs();
  if (!forcePlay && !prefs.enabled) return false;

  const nowMs = Date.now();
  if (!forcePlay && nowMs - lastPlayedAt < 500) {
    return false;
  }
  lastPlayedAt = nowMs;

  const preset = presetOverride ?? prefs.preset;
  const masterVolume =
    typeof volumeOverride === 'number'
      ? Math.min(1, Math.max(0.05, volumeOverride))
      : prefs.volume;

  configureAmbientAudioSession();

  const ctx = getAudioContext();
  let justResumed = false;
  if (ctx && ctx.state === 'suspended') {
    try {
      await ctx.resume();
      justResumed = true;
    } catch {
      // continue to HTMLAudio fallback
    }
  }

  // Jika memilih suara kustom dari file manager
  if (preset === 'custom') {
    if (ctx && ctx.state === 'running') {
      const customBuf = await loadCustomAudioBuffer(ctx);
      if (customBuf) {
        return playDecodedBuffer(ctx, customBuf, masterVolume, justResumed);
      }
    }
    const blob = await readCustomSoundBlob();
    if (blob) {
      try {
        stopActiveNotificationSound();
        if (!cachedCustomObjectUrl) {
          cachedCustomObjectUrl = URL.createObjectURL(blob);
        }
        const el = new Audio(cachedCustomObjectUrl);
        el.volume = masterVolume;
        activeHtmlAudio = el;
        el.onended = () => {
          if (activeHtmlAudio === el) activeHtmlAudio = null;
        };
        await el.play();
        return true;
      } catch {
        // lanjut fallback ke Suara SISMA di bawah jika gagal
      }
    }
  }

  // Putar Suara SISMA (default)
  if (ctx && ctx.state === 'running') {
    const sismaBuf = await loadSismaAudioBuffer(ctx);
    if (sismaBuf) {
      return playDecodedBuffer(ctx, sismaBuf, masterVolume, justResumed);
    }
  }

  const audioEl = getSharedSismaHtmlAudio();
  if (audioEl) {
    try {
      stopActiveNotificationSound();
      audioEl.muted = false;
      audioEl.volume = masterVolume;
      activeHtmlAudio = audioEl;
      await audioEl.play();
      return true;
    } catch {
      // coba instance baru
    }
  }

  try {
    stopActiveNotificationSound();
    const freshAudio = new Audio(CUSTOM_SISMA_SOUND_URL);
    freshAudio.volume = masterVolume;
    activeHtmlAudio = freshAudio;
    await freshAudio.play();
    return true;
  } catch {
    return false;
  }
}
