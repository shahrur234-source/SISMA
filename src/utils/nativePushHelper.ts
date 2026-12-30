import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import { getDirectGasWebAppUrl, saveFcmTokenToSheets } from './sheetsApi';

export const NATIVE_CHANNEL_ID = 'sisma_channel';

interface SismaNativeCapabilitiesPlugin {
  getCapabilities: () => Promise<{ hasFirebase: boolean; hasNotificationPermission?: boolean }>;
  setStatusBarColor: (opts: { color: string }) => Promise<void>;
  getSafeAreaTop: () => Promise<{ topDp?: number }>;
  showNotification: (opts: {
    title: string;
    body: string;
    url?: string;
    announcementId?: string;
    reminderId?: string;
    tag?: string;
  }) => Promise<void>;
  syncSessionState: (opts: {
    isManager?: boolean;
    lastAnnId?: string;
    lastReminderId?: string;
    userEmail?: string;
    userName?: string;
    pendingTotal?: number;
    gasWebAppUrl?: string;
  }) => Promise<void>;
  getSyncState: () => Promise<{
    lastAnnId?: string;
    lastReminderId?: string;
    lastPending?: number;
  }>;
  ensureBackgroundService: () => Promise<{ started?: boolean }>;
  clearWebCache: () => Promise<void>;
  openExternalBrowser: (opts: { url: string }) => Promise<{ opened?: boolean }>;
  consumePendingAuthCallback: () => Promise<{ url?: string }>;
  openBiometricSettings: () => Promise<{ opened?: boolean }>;
  getBiometricStatus: () => Promise<{
    available?: boolean;
    enrolled?: boolean;
    hasStoredCredential?: boolean;
    credentialId?: string;
    email?: string;
    displayName?: string;
    code?: 'READY' | 'NONE_ENROLLED' | 'UNAVAILABLE';
  }>;
  authenticateBiometric: (opts?: {
    title?: string;
    subtitle?: string;
    negativeButtonText?: string;
  }) => Promise<{
    ok?: boolean;
    code?: string;
    message?: string;
  }>;
  authenticateAndReadBiometricSecret: (opts?: {
    title?: string;
    subtitle?: string;
    negativeButtonText?: string;
  }) => Promise<{
    ok?: boolean;
    code?: string;
    message?: string;
    credentialId?: string;
    secret?: string;
    email?: string;
    displayName?: string;
  }>;
  saveBiometricSecret: (opts: {
    credentialId: string;
    secret: string;
    email: string;
    displayName?: string;
  }) => Promise<{ saved?: boolean }>;
  clearBiometricSecret: () => Promise<{ cleared?: boolean }>;
  getAppInfo: () => Promise<{
    versionCode?: number;
    versionName?: string;
    packageName?: string;
  }>;
  downloadAndInstallApk: (opts: { url: string }) => Promise<{
    started?: boolean;
    installedPromptShown?: boolean;
    needsInstallPermission?: boolean;
    message?: string;
  }>;
  printPage: (opts: { jobName?: string }) => Promise<{
    started?: boolean;
    message?: string;
  }>;
  saveBase64File: (opts: {
    base64: string;
    filename: string;
    mimeType: string;
  }) => Promise<{
    saved?: boolean;
    filename?: string;
    location?: string;
    message?: string;
  }>;
  addListener: (
    eventName: 'apkDownloadProgress',
    listenerFunc: (data: { percent?: number; downloadedBytes?: number; totalBytes?: number }) => void
  ) => Promise<PluginListenerHandle>;
}

const SismaNative = registerPlugin<SismaNativeCapabilitiesPlugin>('SismaNative');

let nativeInitialized = false;
let latestFcmToken: string | null = null;
let latestNativeUser: { label?: string; email?: string; name?: string } = {};

async function postNativeTokenToServer(token: string): Promise<void> {
  if (!token) return;
  const payload = {
    token,
    platform: Capacitor.getPlatform(),
    label: latestNativeUser.label?.slice(0, 60),
    email: latestNativeUser.email?.trim().toLowerCase().slice(0, 160),
    name: latestNativeUser.name?.trim().slice(0, 120),
  };
  if (getDirectGasWebAppUrl()) {
    await saveFcmTokenToSheets(payload);
    return;
  }
  try {
    await fetch('/api/push/subscribe-native', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // ignore offline
  }
}

export function isNativeAndroidApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function isAnyNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

export function applyNativeStatusBarColor(color: string, restoreRoot = false): void {
  if (typeof document === 'undefined' || !color) return;
  let themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!themeMeta) {
    themeMeta = document.createElement('meta');
    themeMeta.name = 'theme-color';
    document.head.appendChild(themeMeta);
  }
  themeMeta.setAttribute('content', color);

  const navMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="msapplication-navbutton-color"]'
  );
  if (navMeta) {
    navMeta.setAttribute('content', color);
  }

  if (restoreRoot || (typeof window !== 'undefined' && window.innerWidth >= 1280)) {
    document.documentElement.style.backgroundColor = '';
  } else {
    document.documentElement.style.backgroundColor = color;
  }

  if (isNativeAndroidApp()) {
    void SismaNative.setStatusBarColor({ color }).catch(() => {});
  }
}

export function syncNativeSafeAreaTop(): void {
  if (typeof document === 'undefined' || !isNativeAndroidApp()) return;
  void SismaNative.getSafeAreaTop()
    .then((res) => {
      const topDp = typeof res?.topDp === 'number' && Number.isFinite(res.topDp) ? res.topDp : 0;
      if (topDp > 0) {
        document.documentElement.style.setProperty('--safe-top', `${Math.round(topDp)}px`);
      }
    })
    .catch(() => {});
}

async function hasBundledFirebaseConfig(): Promise<boolean> {
  try {
    const res = await SismaNative.getCapabilities();
    return Boolean(res?.hasFirebase);
  } catch {
    return false;
  }
}

export async function clearNativeWebCache(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  try {
    await SismaNative.clearWebCache();
  } catch {
    // Ignore on older APK binaries without clearWebCache
  }
}

export async function openExternalBrowser(url: string): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  try {
    const res = await SismaNative.openExternalBrowser({ url });
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function consumePendingNativeAuthCallback(): Promise<string> {
  if (!isNativeAndroidApp()) return '';
  try {
    const res = await SismaNative.consumePendingAuthCallback();
    return typeof res?.url === 'string' ? res.url.trim() : '';
  } catch {
    return '';
  }
}

export async function openDeviceBiometricSettings(): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  try {
    const res = await SismaNative.openBiometricSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export interface NativeBiometricStatus {
  pluginMissing: boolean;
  available: boolean;
  enrolled: boolean;
  hasStoredCredential: boolean;
  credentialId?: string;
  email?: string;
  displayName?: string;
  code: 'READY' | 'NONE_ENROLLED' | 'UNAVAILABLE' | 'PLUGIN_MISSING';
}

export async function getNativeBiometricStatus(): Promise<NativeBiometricStatus> {
  if (!isNativeAndroidApp()) {
    return {
      pluginMissing: true,
      available: false,
      enrolled: false,
      hasStoredCredential: false,
      code: 'UNAVAILABLE',
    };
  }
  try {
    const res = await SismaNative.getBiometricStatus();
    return {
      pluginMissing: false,
      available: Boolean(res?.available),
      enrolled: Boolean(res?.enrolled),
      hasStoredCredential: Boolean(res?.hasStoredCredential),
      credentialId: typeof res?.credentialId === 'string' && res.credentialId ? res.credentialId : undefined,
      email: typeof res?.email === 'string' && res.email ? res.email : undefined,
      displayName: typeof res?.displayName === 'string' && res.displayName ? res.displayName : undefined,
      code:
        res?.code === 'READY' || res?.code === 'NONE_ENROLLED'
          ? res.code
          : 'UNAVAILABLE',
    };
  } catch {
    return {
      pluginMissing: true,
      available: false,
      enrolled: false,
      hasStoredCredential: false,
      code: 'PLUGIN_MISSING',
    };
  }
}

export async function promptNativeBiometric(opts?: {
  title?: string;
  subtitle?: string;
  negativeButtonText?: string;
}): Promise<{ ok: boolean; code?: string; message?: string }> {
  if (!isNativeAndroidApp()) {
    return { ok: false, code: 'UNAVAILABLE' };
  }
  try {
    const res = await SismaNative.authenticateBiometric(opts);
    return {
      ok: Boolean(res?.ok),
      code: typeof res?.code === 'string' ? res.code : undefined,
      message: typeof res?.message === 'string' ? res.message : undefined,
    };
  } catch {
    return {
      ok: false,
      code: 'PLUGIN_MISSING',
      message: 'Fitur sidik jari membutuhkan pembaruan APK terbaru.',
    };
  }
}

export async function promptNativeBiometricAndReadSecret(opts?: {
  title?: string;
  subtitle?: string;
  negativeButtonText?: string;
}): Promise<{
  ok: boolean;
  code?: string;
  message?: string;
  credentialId?: string;
  secret?: string;
  email?: string;
  displayName?: string;
}> {
  if (!isNativeAndroidApp()) {
    return { ok: false, code: 'UNAVAILABLE' };
  }
  try {
    const res = await SismaNative.authenticateAndReadBiometricSecret(opts);
    return {
      ok: Boolean(res?.ok),
      code: typeof res?.code === 'string' ? res.code : undefined,
      message: typeof res?.message === 'string' ? res.message : undefined,
      credentialId: typeof res?.credentialId === 'string' ? res.credentialId : undefined,
      secret: typeof res?.secret === 'string' ? res.secret : undefined,
      email: typeof res?.email === 'string' ? res.email : undefined,
      displayName: typeof res?.displayName === 'string' ? res.displayName : undefined,
    };
  } catch {
    return {
      ok: false,
      code: 'PLUGIN_MISSING',
      message: 'Fitur sidik jari membutuhkan pembaruan APK terbaru.',
    };
  }
}

export async function saveNativeBiometricSecret(opts: {
  credentialId: string;
  secret: string;
  email: string;
  displayName?: string;
}): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  try {
    const res = await SismaNative.saveBiometricSecret(opts);
    return Boolean(res?.saved);
  } catch {
    return false;
  }
}

export async function clearNativeBiometricSecret(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  try {
    await SismaNative.clearBiometricSecret();
  } catch {
    // ignore on older APK
  }
}

export interface NativeAppInfo {
  pluginMissing: boolean;
  versionCode: number;
  versionName: string;
  packageName: string;
}

export async function getNativeAppInfo(): Promise<NativeAppInfo> {
  if (!isNativeAndroidApp()) {
    return { pluginMissing: true, versionCode: 0, versionName: '', packageName: '' };
  }
  try {
    const res = await SismaNative.getAppInfo();
    return {
      pluginMissing: false,
      versionCode: typeof res?.versionCode === 'number' ? res.versionCode : 0,
      versionName: typeof res?.versionName === 'string' ? res.versionName : '',
      packageName: typeof res?.packageName === 'string' ? res.packageName : '',
    };
  } catch {
    return { pluginMissing: true, versionCode: 0, versionName: '', packageName: '' };
  }
}

export async function downloadAndInstallNativeApk(url: string): Promise<{
  pluginMissing?: boolean;
  started: boolean;
  installedPromptShown?: boolean;
  needsInstallPermission?: boolean;
  message?: string;
}> {
  if (!isNativeAndroidApp()) {
    return { pluginMissing: true, started: false };
  }
  try {
    const res = await SismaNative.downloadAndInstallApk({ url });
    return {
      started: Boolean(res?.started),
      installedPromptShown: Boolean(res?.installedPromptShown),
      needsInstallPermission: Boolean(res?.needsInstallPermission),
      message: typeof res?.message === 'string' ? res.message : undefined,
    };
  } catch {
    return { pluginMissing: true, started: false };
  }
}

export async function onApkDownloadProgress(
  callback: (data: { percent: number; downloadedBytes: number; totalBytes: number }) => void
): Promise<(() => void) | null> {
  if (!isNativeAndroidApp()) return null;
  try {
    const handle = await SismaNative.addListener('apkDownloadProgress', (ev) => {
      callback({
        percent: typeof ev?.percent === 'number' ? ev.percent : 0,
        downloadedBytes: typeof ev?.downloadedBytes === 'number' ? ev.downloadedBytes : 0,
        totalBytes: typeof ev?.totalBytes === 'number' ? ev.totalBytes : 0,
      });
    });
    return () => {
      void handle.remove().catch(() => {});
    };
  } catch {
    return null;
  }
}

export async function nativePrintPage(jobName = 'Laporan-SISMA'): Promise<{
  pluginMissing?: boolean;
  started: boolean;
  message?: string;
}> {
  if (!isNativeAndroidApp()) {
    return { pluginMissing: true, started: false };
  }
  try {
    const res = await SismaNative.printPage({ jobName });
    return {
      started: Boolean(res?.started),
      message: typeof res?.message === 'string' ? res.message : undefined,
    };
  } catch {
    return { pluginMissing: true, started: false };
  }
}

export async function nativeSaveBase64File(opts: {
  base64: string;
  filename: string;
  mimeType: string;
}): Promise<{
  pluginMissing?: boolean;
  saved: boolean;
  filename?: string;
  location?: string;
  message?: string;
}> {
  if (!isNativeAndroidApp()) {
    return { pluginMissing: true, saved: false };
  }
  try {
    const res = await SismaNative.saveBase64File(opts);
    return {
      saved: Boolean(res?.saved),
      filename: typeof res?.filename === 'string' ? res.filename : undefined,
      location: typeof res?.location === 'string' ? res.location : undefined,
      message: typeof res?.message === 'string' ? res.message : undefined,
    };
  } catch {
    return { pluginMissing: true, saved: false };
  }
}

export function isStandaloneMobilePwa(): boolean {
  if (isAnyNativeApp() || typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    window.matchMedia?.('(display-mode: minimal-ui)').matches === true ||
    nav.standalone === true;
  if (!isStandalone) return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent || '');
}

export function getClientPlatformHint(): 'apk' | 'pwa' | 'web' {
  if (isNativeAndroidApp()) return 'apk';
  if (isStandaloneMobilePwa()) return 'pwa';
  return 'web';
}

const VISIT_TOKEN_STORAGE_KEY = 'sisma_visit_token_v1';

export function saveClientVisitToken(token?: string | null): void {
  if (typeof token !== 'string' || !token.trim()) return;
  try {
    localStorage.setItem(VISIT_TOKEN_STORAGE_KEY, token.trim());
  } catch {
    // ignore storage errors
  }
}

export function readClientVisitToken(): string {
  try {
    return localStorage.getItem(VISIT_TOKEN_STORAGE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export function clearClientVisitToken(): void {
  try {
    localStorage.removeItem(VISIT_TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function syncNativeSessionState(opts: {
  isManager?: boolean;
  lastAnnId?: string;
  lastReminderId?: string;
  userEmail?: string;
  userName?: string;
  pendingTotal?: number;
  gasWebAppUrl?: string;
}): Promise<void> {
  if (!isNativeAndroidApp()) return;
  try {
    const directGas = getDirectGasWebAppUrl();
    await SismaNative.syncSessionState({
      ...opts,
      ...(directGas ? { gasWebAppUrl: opts.gasWebAppUrl || directGas } : {}),
    });
  } catch {
    // Ignore on older APK binaries without syncSessionState
  }
}

export async function getNativeLastNotifiedAnnId(): Promise<string> {
  if (!isNativeAndroidApp()) return '';
  try {
    const res = await SismaNative.getSyncState();
    return typeof res?.lastAnnId === 'string' ? res.lastAnnId : '';
  } catch {
    return '';
  }
}

export async function getNativeLastNotifiedReminderId(): Promise<string> {
  if (!isNativeAndroidApp()) return '';
  try {
    const res = await SismaNative.getSyncState();
    return typeof res?.lastReminderId === 'string' ? res.lastReminderId : '';
  } catch {
    return '';
  }
}

/**
 * Displays a native Android notification routed strictly through `sisma_channel`
 * (USAGE_NOTIFICATION / Notification Volume, R.raw.sisma_notif, IMPORTANCE_HIGH pop-up,
 * VISIBILITY_PUBLIC, and monochrome status bar icon ic_stat_sisma).
 */
function hashNotificationTag(tag: string): number {
  let hash = 0;
  for (let i = 0; i < tag.length; i += 1) {
    hash = (hash * 31 + tag.charCodeAt(i)) | 0;
  }
  return 10000 + (hash & 0x3fffffff);
}

export async function showNativeLocalNotification(
  title: string,
  body: string,
  url = '/',
  announcementId?: string,
  reminderId?: string,
  tag?: string
): Promise<boolean> {
  if (!isAnyNativeApp()) return false;
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') {
      const req = await LocalNotifications.requestPermissions();
      if (req.display !== 'granted') return false;
    }

    const resolvedTag =
      tag?.trim() ||
      (announcementId ? `sisma-ann-${announcementId}` : reminderId ? `sisma-rem-${reminderId}` : undefined);

    if (isNativeAndroidApp()) {
      try {
        await SismaNative.showNotification({
          title: title || 'SISMA Hijratulfata',
          body: body || '',
          url,
          announcementId,
          reminderId,
          tag: resolvedTag,
        });
        return true;
      } catch {
        // Fallback to LocalNotifications plugin on older APK binaries
      }
    }

    const fallbackId = resolvedTag
      ? hashNotificationTag(resolvedTag)
      : Math.floor((Date.now() % 2_000_000_000) + Math.random() * 1000);

    await LocalNotifications.schedule({
      notifications: [
        {
          id: fallbackId,
          title: title || 'SISMA Hijratulfata',
          body: body || '',
          channelId: NATIVE_CHANNEL_ID,
          sound: 'sisma_notif.mp3',
          smallIcon: 'ic_stat_sisma',
          iconColor: '#1277C9',
          extra: { url },
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Initializes native Android notification channels, permissions, background service,
 * and (when Firebase is bundled) FCM registration.
 */
export async function initNativeNotifications(
  userLabel?: string,
  userEmail?: string,
  userName?: string
): Promise<boolean> {
  if (!isAnyNativeApp()) {
    return false;
  }

  if (userLabel?.trim()) {
    latestNativeUser.label = userLabel.trim();
  }
  if (userEmail?.trim()) {
    latestNativeUser.email = userEmail.trim().toLowerCase();
  }
  if (userName?.trim()) {
    latestNativeUser.name = userName.trim();
  }

  if (latestFcmToken && (latestNativeUser.email || latestNativeUser.name)) {
    void postNativeTokenToServer(latestFcmToken);
  }

  try {
    // 1. Minta izin notifikasi lokal (Android 13+ POST_NOTIFICATIONS) & nyalakan layanan latar belakang
    try {
      const localPerm = await LocalNotifications.checkPermissions();
      if (localPerm.display !== 'granted') {
        await LocalNotifications.requestPermissions();
      }
      if (!nativeInitialized) {
        await LocalNotifications.addListener(
          'localNotificationActionPerformed',
          (action) => {
            const url = action.notification.extra?.url;
            if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) {
              window.location.hash = url;
            }
          }
        );
      }
      if (isNativeAndroidApp()) {
        await SismaNative.ensureBackgroundService().catch(() => {});
      }
    } catch {
      // ignore local notification setup error
    }

    // 2. Hanya panggil Firebase PushNotifications.register() jika google-services.json tersedia di APK
    const hasFirebase = await hasBundledFirebaseConfig();
    if (!hasFirebase) {
      nativeInitialized = true;
      return true;
    }

    const permStatus = await PushNotifications.checkPermissions();
    if (permStatus.receive !== 'granted') {
      const requested = await PushNotifications.requestPermissions();
      if (requested.receive !== 'granted') {
        nativeInitialized = true;
        return false;
      }
    }

    if (!nativeInitialized) {
      PushNotifications.removeAllListeners();

      await PushNotifications.addListener('registration', async (token) => {
        latestFcmToken = token.value;
        await postNativeTokenToServer(token.value);
      });

      await PushNotifications.addListener('pushNotificationReceived', async (notification) => {
        const notifId =
          typeof notification.data?.notificationId === 'string'
            ? notification.data.notificationId.trim()
            : '';
        if (notifId && (latestNativeUser.email || latestNativeUser.name)) {
          void fetch('/api/push/ack', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              notificationId: notifId,
              email: latestNativeUser.email,
              name: latestNativeUser.name,
            }),
          }).catch(() => {});
        }
        // On Android, SismaFirebaseMessagingService already displays the high-priority
        // sisma_channel notification directly; only schedule local notification on non-Android.
        if (!isNativeAndroidApp()) {
          await showNativeLocalNotification(
            notification.title || 'SISMA Hijratulfata',
            notification.body || '',
            typeof notification.data?.url === 'string' ? notification.data.url : '/',
            notifId.startsWith('ann-') ? notifId : undefined,
            notifId.startsWith('rem-') ? notifId : undefined
          );
        }
      });

      await PushNotifications.addListener('pushNotificationActionPerformed', (notification) => {
        const url = notification.notification.data?.url;
        if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) {
          window.location.hash = url;
        }
      });
    }

    await PushNotifications.register();
    nativeInitialized = true;
    return true;
  } catch {
    return false;
  }
}
