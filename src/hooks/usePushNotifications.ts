import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { auth } from '../firebase';
import {
  checkFirebaseAdminAccess,
  createAnnouncementInFirestore,
  deleteAnnouncementFromFirestore,
  subscribeAnnouncementsFromFirestore,
} from '../utils/firestoreSync';
import {
  doesSubscriptionMatchKey,
  ensurePushServiceWorkerReady,
  urlBase64ToUint8Array,
} from '../utils/pushHelper';

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export interface AdminAuthStatus {
  configured: boolean;
  claimed: boolean;
  needsSetup: boolean;
  authenticated: boolean;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  url: string;
  sender: string;
  createdAt: string;
  pushSent: number;
}

export type NotificationDeliveryStatus = 'selesai' | 'proses' | 'pending' | 'none';

export interface RegisteredNotificationMember {
  id: string;
  email?: string;
  name: string;
  position: string;
  registeredAt: string;
  hasPushDevice: boolean;
  isManager: boolean;
  deliveryStatus: NotificationDeliveryStatus;
  deliveryUpdatedAt?: string;
  deliveryCancelled?: boolean;
  lastNotificationTitle?: string;
}

export function usePushNotifications(
  userLabel?: string,
  initialAdminToken?: string | null,
  userEmail?: string,
  userName?: string,
  knownRegisteredCount = 0
) {
  const isSupported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  const isInIframe = (() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const isIOS =
    typeof window !== 'undefined' &&
    (/iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true);

  const [permission, setPermission] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [subscriberCount, setSubscriberCount] = useState<number>(0);
  const [registeredAccountCount, setRegisteredAccountCount] = useState<number>(0);
  const [pushDeviceCount, setPushDeviceCount] = useState<number>(0);
  const [webSubscriberCount, setWebSubscriberCount] = useState<number>(0);
  const [nativeSubscriberCount, setNativeSubscriberCount] = useState<number>(0);
  const [activePollingCount, setActivePollingCount] = useState<number>(0);
  const [registeredMembers, setRegisteredMembers] = useState<RegisteredNotificationMember[]>([]);
  const [vapidConfigured, setVapidConfigured] = useState<boolean>(false);
  const [vapidSource, setVapidSource] = useState<'env' | 'firestore' | 'local' | ''>('');
  const [pushMode, setPushMode] = useState<'fcm-v1-gas' | 'web-push' | ''>('');
  const [fcmConfigured, setFcmConfigured] = useState<boolean>(false);
  const [firestoreSyncWarning, setFirestoreSyncWarning] = useState<string | null>(null);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [cancellingMemberId, setCancellingMemberId] = useState<string | null>(null);
  const [deletingAnnouncementId, setDeletingAnnouncementId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  // Admin broadcast token is kept strictly in React memory (never localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(initialAdminToken ?? null);
  const [adminStatus, setAdminStatus] = useState<AdminAuthStatus>({
    configured: false,
    claimed: false,
    needsSetup: true,
    authenticated: false,
  });
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(auth.currentUser);
  const [firebaseIsAdmin, setFirebaseIsAdmin] = useState<boolean>(false);
  const hasFirestoreAnnouncementsRef = useRef<boolean>(false);
  const adminStatusReqSeqRef = useRef<number>(0);
  const lastKnownRegisteredMembersRef = useRef<RegisteredNotificationMember[]>([]);
  const lastKnownRegisteredCountRef = useRef<number>(0);
  const announcementsRef = useRef<AnnouncementItem[]>([]);
  announcementsRef.current = announcements;
  const knownRegisteredCountRef = useRef<number>(knownRegisteredCount);
  knownRegisteredCountRef.current = Math.max(0, knownRegisteredCount || 0);
  const pendingClearAfterDeleteRef = useRef<boolean>(false);

  const resolveBearerToken = useCallback(
    async (tokenOverride?: string | null): Promise<string | null> => {
      const direct =
        tokenOverride !== undefined ? tokenOverride : adminToken ?? initialAdminToken ?? null;
      if (direct) return direct;
      const currentFb = auth.currentUser;
      if (currentFb) {
        try {
          const idToken = await currentFb.getIdToken();
          if (idToken) return idToken;
        } catch {
          // ignore Firebase ID token fetch failure
        }
      }
      return null;
    },
    [adminToken, initialAdminToken]
  );

  const applySafeRegisteredCount = useCallback((count: number) => {
    if (!Number.isFinite(count) || count < 0) return;
    if (count > 0) {
      lastKnownRegisteredCountRef.current = count;
      setRegisteredAccountCount(count);
    } else if (lastKnownRegisteredCountRef.current === 0) {
      setRegisteredAccountCount(0);
    }
  }, []);

  const applySafeRegisteredMembers = useCallback(
    (list: RegisteredNotificationMember[]) => {
      if (list.length === 0) {
        if (lastKnownRegisteredMembersRef.current.length === 0) {
          setRegisteredMembers([]);
        }
        return;
      }

      const prevList = lastKnownRegisteredMembersRef.current;
      const allowClear =
        pendingClearAfterDeleteRef.current && announcementsRef.current.length === 0;
      if (allowClear) {
        pendingClearAfterDeleteRef.current = false;
      }
      const prevHasStatus = prevList.some((m) => m.deliveryStatus !== 'none');
      const incomingHasStatus = list.some((m) => m.deliveryStatus !== 'none');

      if (!allowClear && prevList.length > 0) {
        const prevById = new Map<string, RegisteredNotificationMember>();
        const prevByEmail = new Map<string, RegisteredNotificationMember>();
        const prevByName = new Map<string, RegisteredNotificationMember>();
        for (const p of prevList) {
          if (p.id?.trim()) prevById.set(p.id.trim().toLowerCase(), p);
          if (p.email?.trim()) prevByEmail.set(p.email.trim().toLowerCase(), p);
          if (p.name?.trim()) prevByName.set(p.name.trim().toLowerCase(), p);
        }

        const shouldPreserveAllNone =
          !incomingHasStatus && (prevHasStatus || announcementsRef.current.length > 0);

        const stabilized = list.map((item) => {
          const prev =
            (item.id?.trim() ? prevById.get(item.id.trim().toLowerCase()) : undefined) ||
            (item.email?.trim() ? prevByEmail.get(item.email.trim().toLowerCase()) : undefined) ||
            (item.name?.trim() ? prevByName.get(item.name.trim().toLowerCase()) : undefined);
          if (!prev) return item;

          const keepPrevStatus =
            shouldPreserveAllNone ||
            (item.deliveryStatus === 'none' &&
              prev.deliveryStatus !== 'none' &&
              !item.deliveryCancelled);

          return {
            ...item,
            registeredAt: item.registeredAt || prev.registeredAt,
            hasPushDevice: item.hasPushDevice || (!shouldPreserveAllNone ? false : prev.hasPushDevice),
            ...(keepPrevStatus
              ? {
                  deliveryStatus: prev.deliveryStatus,
                  deliveryUpdatedAt: prev.deliveryUpdatedAt,
                  deliveryCancelled: prev.deliveryCancelled,
                  lastNotificationTitle: prev.lastNotificationTitle,
                }
              : {}),
          };
        });

        lastKnownRegisteredMembersRef.current = stabilized;
        setRegisteredMembers(stabilized);
        return;
      }

      lastKnownRegisteredMembersRef.current = list;
      setRegisteredMembers(list);
    },
    []
  );

  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, (user) => {
      if (!active) return;
      setFirebaseUser(user);
      if (!user) {
        setFirebaseIsAdmin(false);
        hasFirestoreAnnouncementsRef.current = false;
        return;
      }
      void (async () => {
        try {
          const isAdm = await checkFirebaseAdminAccess(user);
          if (active) setFirebaseIsAdmin(isAdm);
        } catch {
          if (active) setFirebaseIsAdmin(false);
        }
      })();
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Subscribe to permanent announcements in Firebase Firestore
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    const unsub = subscribeAnnouncementsFromFirestore({
      user: firebaseUser,
      isAdmin: firebaseIsAdmin,
      onAnnouncements: (items) => {
        hasFirestoreAnnouncementsRef.current = true;
        setAnnouncements(items);
      },
    });
    return () => unsub();
  }, [firebaseUser, firebaseIsAdmin]);

  useEffect(() => {
    if (initialAdminToken) {
      setAdminToken(initialAdminToken);
    } else if (initialAdminToken === null && !firebaseUser) {
      setAdminToken(null);
    }
  }, [initialAdminToken, firebaseUser]);

  const refreshAnnouncements = useCallback(async () => {
    if (hasFirestoreAnnouncementsRef.current) return;
    try {
      const res = await fetch('/api/push/announcements');
      if (!res.ok) return;
      const json = await parseJsonSafe<{ announcements?: AnnouncementItem[] }>(res);
      if (json && Array.isArray(json.announcements) && !hasFirestoreAnnouncementsRef.current) {
        setAnnouncements(json.announcements);
      }
    } catch {
      // Offline or unreachable
    }
  }, []);

  const refreshState = useCallback(async () => {
    let serverPublicKey: string | null = null;
    try {
      const keyRes = await fetch('/api/push/public-key');
      if (keyRes.ok) {
        const keyJson = await parseJsonSafe<{
          publicKey?: string;
          vapidConfigured?: boolean;
          vapidSource?: 'env' | 'firestore' | 'local' | '';
          mode?: 'fcm-v1-gas' | 'web-push' | '';
          fcmConfigured?: boolean;
          subscriberCount?: number;
          registeredAccountCount?: number;
          pushDeviceCount?: number;
          webSubscriberCount?: number;
          nativeSubscriberCount?: number;
          activePollingCount?: number;
          firestoreSyncWarning?: string | null;
        }>(keyRes);
        if (keyJson?.publicKey) {
          serverPublicKey = keyJson.publicKey;
        }
        if (keyJson && typeof keyJson.subscriberCount === 'number') {
          setSubscriberCount(keyJson.subscriberCount);
        }
        if (keyJson && typeof keyJson.registeredAccountCount === 'number') {
          applySafeRegisteredCount(keyJson.registeredAccountCount);
        }
        if (keyJson && typeof keyJson.pushDeviceCount === 'number') {
          setPushDeviceCount(keyJson.pushDeviceCount);
        }
        if (keyJson && typeof keyJson.webSubscriberCount === 'number') {
          setWebSubscriberCount(keyJson.webSubscriberCount);
        }
        if (keyJson && typeof keyJson.nativeSubscriberCount === 'number') {
          setNativeSubscriberCount(keyJson.nativeSubscriberCount);
        }
        if (keyJson && typeof keyJson.activePollingCount === 'number') {
          setActivePollingCount(keyJson.activePollingCount);
        }
        if (keyJson && typeof keyJson.vapidConfigured === 'boolean') {
          setVapidConfigured(keyJson.vapidConfigured);
        }
        if (keyJson && typeof keyJson.vapidSource === 'string') {
          setVapidSource(keyJson.vapidSource);
        }
        if (keyJson && (keyJson.mode === 'fcm-v1-gas' || keyJson.mode === 'web-push')) {
          setPushMode(keyJson.mode);
        } else if (keyJson?.publicKey) {
          setPushMode('web-push');
        }
        if (keyJson && typeof keyJson.fcmConfigured === 'boolean') {
          setFcmConfigured(keyJson.fcmConfigured);
        }
        if (keyJson && 'firestoreSyncWarning' in keyJson) {
          setFirestoreSyncWarning(
            typeof keyJson.firestoreSyncWarning === 'string' && keyJson.firestoreSyncWarning.trim()
              ? keyJson.firestoreSyncWarning
              : null
          );
        }
      }
    } catch {
      // Offline or server not reachable yet
    }

    if (isSupported) {
      setPermission(Notification.permission);
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          let existing = await reg.pushManager.getSubscription();

          // Auto-repair stale subscription bound to an older VAPID key
          if (existing && serverPublicKey && Notification.permission === 'granted') {
            const appServerKey = urlBase64ToUint8Array(serverPublicKey);
            if (!doesSubscriptionMatchKey(existing, appServerKey)) {
              try {
                await existing.unsubscribe();
                existing = await reg.pushManager.subscribe({
                  userVisibleOnly: true,
                  applicationServerKey: appServerKey,
                });
              } catch {
                existing = null;
              }
            }
          }

          if (existing) {
            setIsSubscribed(true);
            setEndpoint(existing.endpoint);

            // Always keep server KV synced with this device's active subscription
            try {
              const syncRes = await fetch('/api/push/subscribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  subscription: existing.toJSON(),
                  label: userLabel?.slice(0, 60),
                  email: userEmail?.trim().toLowerCase().slice(0, 160),
                  name: (userName || userLabel)?.trim().slice(0, 120),
                }),
              });
              const syncJson = await parseJsonSafe<{
                subscriberCount?: number;
                registeredAccountCount?: number;
                pushDeviceCount?: number;
                webSubscriberCount?: number;
                nativeSubscriberCount?: number;
                activePollingCount?: number;
                vapidConfigured?: boolean;
                vapidSource?: 'env' | 'firestore' | 'local';
                fcmConfigured?: boolean;
                firestoreSyncWarning?: string | null;
              }>(syncRes);
              if (syncRes.ok && syncJson) {
                if (typeof syncJson.subscriberCount === 'number') {
                  setSubscriberCount(syncJson.subscriberCount);
                }
                if (typeof syncJson.registeredAccountCount === 'number') {
                  applySafeRegisteredCount(syncJson.registeredAccountCount);
                }
                if (typeof syncJson.pushDeviceCount === 'number') {
                  setPushDeviceCount(syncJson.pushDeviceCount);
                }
                if (typeof syncJson.webSubscriberCount === 'number') {
                  setWebSubscriberCount(syncJson.webSubscriberCount);
                }
                if (typeof syncJson.nativeSubscriberCount === 'number') {
                  setNativeSubscriberCount(syncJson.nativeSubscriberCount);
                }
                if (typeof syncJson.activePollingCount === 'number') {
                  setActivePollingCount(syncJson.activePollingCount);
                }
                if (typeof syncJson.vapidConfigured === 'boolean') {
                  setVapidConfigured(syncJson.vapidConfigured);
                }
                if (syncJson.vapidSource) {
                  setVapidSource(syncJson.vapidSource);
                }
                if (typeof syncJson.fcmConfigured === 'boolean') {
                  setFcmConfigured(syncJson.fcmConfigured);
                }
                if ('firestoreSyncWarning' in syncJson) {
                  setFirestoreSyncWarning(
                    typeof syncJson.firestoreSyncWarning === 'string' &&
                      syncJson.firestoreSyncWarning.trim()
                      ? syncJson.firestoreSyncWarning
                      : null
                  );
                }
              }
            } catch {
              // Non-fatal
            }
          } else {
            setIsSubscribed(false);
            setEndpoint(null);
          }
        }
      } catch {
        // Ignore service worker lookup issues in restricted contexts
      }
    }
  }, [isSupported, userLabel, userEmail, userName, applySafeRegisteredCount]);

  const refreshAdminStatus = useCallback(
    async (tokenOverride?: string | null) => {
      const reqSeq = (adminStatusReqSeqRef.current += 1);
      const directToken =
        tokenOverride !== undefined ? tokenOverride : adminToken ?? initialAdminToken ?? null;
      const activeToken = await resolveBearerToken(tokenOverride);
      if (reqSeq !== adminStatusReqSeqRef.current) return;
      try {
        const res = await fetch('/api/push/admin/status', {
          credentials: 'include',
          headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
          cache: 'no-store',
        });
        if (!res.ok || reqSeq !== adminStatusReqSeqRef.current) return;
        const json = await parseJsonSafe<
          AdminAuthStatus & {
            vapidConfigured?: boolean;
            vapidSource?: 'env' | 'firestore' | 'local';
            subscriberCount?: number;
            registeredAccountCount?: number;
            pushDeviceCount?: number;
            webSubscriberCount?: number;
            nativeSubscriberCount?: number;
            activePollingCount?: number;
            fcmConfigured?: boolean;
            firestoreSyncWarning?: string | null;
            registeredMembers?: RegisteredNotificationMember[];
          }
        >(res);
        if (!json || reqSeq !== adminStatusReqSeqRef.current) return;
        setAdminStatus({
          configured: Boolean(json.configured),
          claimed: Boolean(json.claimed),
          needsSetup: Boolean(json.needsSetup),
          authenticated: Boolean(json.authenticated),
        });
        if (typeof json.vapidConfigured === 'boolean') {
          setVapidConfigured(json.vapidConfigured);
        }
        if (json.vapidSource) {
          setVapidSource(json.vapidSource);
        }
        if (typeof json.subscriberCount === 'number') {
          setSubscriberCount(json.subscriberCount);
        }
        if (typeof json.registeredAccountCount === 'number') {
          applySafeRegisteredCount(json.registeredAccountCount);
        }
        if (typeof json.pushDeviceCount === 'number') {
          setPushDeviceCount(json.pushDeviceCount);
        }
        if (typeof json.webSubscriberCount === 'number') {
          setWebSubscriberCount(json.webSubscriberCount);
        }
        if (typeof json.nativeSubscriberCount === 'number') {
          setNativeSubscriberCount(json.nativeSubscriberCount);
        }
        if (typeof json.activePollingCount === 'number') {
          setActivePollingCount(json.activePollingCount);
        }
        if (typeof json.fcmConfigured === 'boolean') {
          setFcmConfigured(json.fcmConfigured);
        }
        if ('firestoreSyncWarning' in json) {
          setFirestoreSyncWarning(
            typeof json.firestoreSyncWarning === 'string' && json.firestoreSyncWarning.trim()
              ? json.firestoreSyncWarning
              : null
          );
        }
        if (json.authenticated && Array.isArray(json.registeredMembers)) {
          applySafeRegisteredMembers(json.registeredMembers);
        }
        if (!json.authenticated && directToken && tokenOverride === undefined) {
          setAdminToken(null);
        }
      } catch {
        // Ignore offline errors
      }
    },
    [
      adminToken,
      initialAdminToken,
      resolveBearerToken,
      applySafeRegisteredCount,
      applySafeRegisteredMembers,
    ]
  );

  useEffect(() => {
    void refreshState();
    void refreshAdminStatus();
    void refreshAnnouncements();
  }, [refreshState, refreshAdminStatus, refreshAnnouncements, firebaseUser, firebaseIsAdmin]);

  const ensureServiceWorkerReady = ensurePushServiceWorkerReady;

  const subscribe = async () => {
    if (!isSupported) {
      setStatusMessage({
        type: 'error',
        text:
          isIOS && !isStandalone
            ? 'Di iPhone/iPad, pasang aplikasi ke Layar Utama lewat Safari terlebih dahulu untuk mengaktifkan notifikasi.'
            : 'Browser ini belum mendukung notifikasi push latar belakang.',
      });
      return;
    }

    setLoading(true);
    setStatusMessage(null);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') {
        setStatusMessage({
          type: 'error',
          text: isInIframe
            ? 'Browser memblokir izin notifikasi di dalam tampilan pratinjau. Klik "Buka di Tab Baru" atau pasang ke Layar Utama (PWA), lalu aktifkan notifikasi.'
            : perm === 'denied'
              ? 'Izin notifikasi diblokir. Klik ikon gembok/pengaturan situs di bilah alamat browser, ubah Notifikasi menjadi Izinkan, lalu muat ulang halaman.'
              : 'Izin notifikasi belum disetujui.',
        });
        return;
      }

      const keyRes = await fetch('/api/push/public-key');
      const keyData = await parseJsonSafe<{
        publicKey?: string;
        mode?: 'fcm-v1-gas' | 'web-push' | '';
        fcmConfigured?: boolean;
        error?: string;
      }>(keyRes);
      if (!keyRes.ok || !keyData) {
        throw new Error(
          keyData?.error || 'Server notifikasi tidak dapat dijangkau. Coba muat ulang halaman.'
        );
      }
      if (keyData.mode === 'fcm-v1-gas' || keyData.mode === 'web-push') {
        setPushMode(keyData.mode);
      }
      if (typeof keyData.fcmConfigured === 'boolean') {
        setFcmConfigured(keyData.fcmConfigured);
      }
      if (!keyData.publicKey) {
        if (keyData.mode === 'fcm-v1-gas') {
          setVapidConfigured(false);
          setStatusMessage({
            type: 'info',
            text: keyData.fcmConfigured
              ? 'Izin notifikasi browser aktif. Pada mode Google Sheets langsung, push latar belakang instan dikirim ke APK Android (FCM), sedangkan browser menerima pengumuman lewat banner dalam aplikasi & pemeriksaan berkala.'
              : 'Izin notifikasi browser aktif. Web Push browser belum tersedia pada mode Google Sheets langsung (dan FCM Android belum dikonfigurasi di GAS); pengumuman tampil lewat banner dalam aplikasi & polling berkala.',
          });
          return;
        }
        throw new Error(
          keyData.error || 'Kunci Web Push (VAPID) belum dikonfigurasi di server.'
        );
      }
      const { publicKey } = keyData;
      const appServerKey = urlBase64ToUint8Array(publicKey);

      const reg = await ensureServiceWorkerReady();
      let sub = await reg.pushManager.getSubscription();

      // Re-subscribe cleanly if browser holds a stale subscription from a different VAPID key
      if (sub) {
        try {
          const existingKey = sub.options?.applicationServerKey;
          if (existingKey) {
            const existingBytes = new Uint8Array(existingKey);
            const matches =
              existingBytes.length === appServerKey.length &&
              existingBytes.every((b, idx) => b === appServerKey[idx]);
            if (!matches) {
              await sub.unsubscribe();
              sub = null;
            }
          }
        } catch {
          // Proceed with existing subscription or recreate below
        }
      }

      if (!sub) {
        try {
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: appServerKey,
          });
        } catch (subErr: unknown) {
          // Retry once after unsubscribing stale registration on InvalidStateError
          const existingRetry = await reg.pushManager.getSubscription();
          if (existingRetry) {
            await existingRetry.unsubscribe();
            sub = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: appServerKey,
            });
          } else {
            throw subErr;
          }
        }
      }

      const saveRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: sub.toJSON(),
          label: userLabel?.slice(0, 60),
          email: userEmail?.trim().toLowerCase().slice(0, 160),
          name: (userName || userLabel)?.trim().slice(0, 120),
        }),
      });

      const saveJson = await parseJsonSafe<{
        ok?: boolean;
        error?: string;
        vapidConfigured?: boolean;
        vapidSource?: 'env' | 'firestore' | 'local';
        fcmConfigured?: boolean;
        subscriberCount?: number;
        registeredAccountCount?: number;
        pushDeviceCount?: number;
        nativeSubscriberCount?: number;
        firestoreSyncWarning?: string | null;
      }>(saveRes);
      if (!saveRes.ok || !saveJson) {
        throw new Error(saveJson?.error || 'Gagal menyimpan langganan notifikasi ke server.');
      }

      setIsSubscribed(true);
      setEndpoint(sub.endpoint);
      if (typeof saveJson.subscriberCount === 'number') {
        setSubscriberCount(saveJson.subscriberCount);
      }
      if (typeof saveJson.registeredAccountCount === 'number') {
        setRegisteredAccountCount(saveJson.registeredAccountCount);
      }
      if (typeof saveJson.pushDeviceCount === 'number') {
        setPushDeviceCount(saveJson.pushDeviceCount);
      }
      if (typeof saveJson.nativeSubscriberCount === 'number') {
        setNativeSubscriberCount(saveJson.nativeSubscriberCount);
      }
      if (typeof saveJson.vapidConfigured === 'boolean') {
        setVapidConfigured(saveJson.vapidConfigured);
      }
      if (saveJson.vapidSource) {
        setVapidSource(saveJson.vapidSource);
      }
      if (typeof saveJson.fcmConfigured === 'boolean') {
        setFcmConfigured(saveJson.fcmConfigured);
      }
      if ('firestoreSyncWarning' in saveJson) {
        setFirestoreSyncWarning(
          typeof saveJson.firestoreSyncWarning === 'string' && saveJson.firestoreSyncWarning.trim()
            ? saveJson.firestoreSyncWarning
            : null
        );
      }
      setStatusMessage({
        type: 'success',
        text: 'Notifikasi latar belakang aktif untuk perangkat ini.',
      });
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Tidak dapat mengaktifkan notifikasi saat ini.',
      });
    } finally {
      setLoading(false);
    }
  };

  const unsubscribe = async () => {
    setLoading(true);
    setStatusMessage(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      const targetEndpoint = sub?.endpoint || endpoint;

      if (sub) {
        await sub.unsubscribe();
      }
      if (targetEndpoint) {
        const res = await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: targetEndpoint }),
        });
        if (res.ok) {
          const json = await parseJsonSafe<{
            subscriberCount?: number;
            registeredAccountCount?: number;
            pushDeviceCount?: number;
            nativeSubscriberCount?: number;
            vapidConfigured?: boolean;
            fcmConfigured?: boolean;
          }>(res);
          if (json) {
            if (typeof json.subscriberCount === 'number') {
              setSubscriberCount(json.subscriberCount);
            }
            if (typeof json.registeredAccountCount === 'number') {
              applySafeRegisteredCount(json.registeredAccountCount);
            }
            if (typeof json.pushDeviceCount === 'number') {
              setPushDeviceCount(json.pushDeviceCount);
            }
            if (typeof json.nativeSubscriberCount === 'number') {
              setNativeSubscriberCount(json.nativeSubscriberCount);
            }
            if (typeof json.vapidConfigured === 'boolean') {
              setVapidConfigured(json.vapidConfigured);
            }
            if (typeof json.fcmConfigured === 'boolean') {
              setFcmConfigured(json.fcmConfigured);
            }
          }
        }
      }

      setIsSubscribed(false);
      setEndpoint(null);
      setStatusMessage({
        type: 'info',
        text: 'Notifikasi latar belakang dinonaktifkan di perangkat ini.',
      });
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Gagal menonaktifkan notifikasi.',
      });
    } finally {
      setLoading(false);
    }
  };

  const sendTestPush = async () => {
    const isFcmMode = pushMode === 'fcm-v1-gas';
    const activeToken = await resolveBearerToken();
    if (!endpoint && !(isFcmMode && activeToken)) {
      setStatusMessage({
        type: 'error',
        text: isFcmMode
          ? 'Masuk ke akun terlebih dahulu sebelum mengirim uji push FCM.'
          : 'Aktifkan notifikasi terlebih dahulu sebelum mengirim uji coba.',
      });
      return;
    }
    setLoading(true);
    setStatusMessage(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (activeToken) {
        headers.Authorization = `Bearer ${activeToken}`;
      }
      const res = await fetch('/api/push/test', {
        method: 'POST',
        headers,
        body: JSON.stringify(endpoint ? { endpoint } : {}),
      });
      const json = await parseJsonSafe<{
        ok?: boolean;
        sent?: number;
        failed?: number;
        targetCount?: number;
        fcmConfigured?: boolean;
        error?: string;
        fcm?: {
          sent?: number;
          failed?: number;
          targetCount?: number;
          configured?: boolean;
          lastError?: string;
        };
      }>(res);
      if (!res.ok || !json || json.ok === false) {
        if (res.status === 410 || res.status === 404) {
          setIsSubscribed(false);
          setEndpoint(null);
        }
        throw new Error(
          json?.error || json?.fcm?.lastError || 'Server notifikasi tidak dapat dijangkau.'
        );
      }
      if (isFcmMode) {
        const sent = Number(json.sent ?? json.fcm?.sent ?? 0);
        const failed = Number(json.failed ?? json.fcm?.failed ?? 0);
        const targetCount = Number(json.targetCount ?? json.fcm?.targetCount ?? 0);
        const configured =
          typeof json.fcmConfigured === 'boolean'
            ? json.fcmConfigured
            : typeof json.fcm?.configured === 'boolean'
              ? json.fcm.configured
              : undefined;
        if (typeof configured === 'boolean') {
          setFcmConfigured(configured);
        }
        if (configured === false) {
          setStatusMessage({
            type: 'info',
            text: 'FCM Android belum dikonfigurasi di Google Apps Script (Script Properties: FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY).',
          });
          return;
        }
        if (targetCount === 0) {
          setStatusMessage({
            type: 'info',
            text: 'Belum ada token FCM perangkat untuk akun ini. Buka SISMA melalui APK Android agar token perangkat terdaftar.',
          });
          return;
        }
        if (sent === 0) {
          setStatusMessage({
            type: 'error',
            text: json.error || json.fcm?.lastError || `Uji push FCM gagal (${failed} gagal dari ${targetCount} target).`,
          });
          return;
        }
        setStatusMessage({
          type: 'success',
          text: `Uji push FCM berhasil dikirim ke ${sent} perangkat${failed > 0 ? ` (${failed} gagal)` : ''}.`,
        });
        return;
      }
      setStatusMessage({
        type: 'success',
        text: 'Uji notifikasi telah dikirim ke perangkat ini.',
      });
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim uji notifikasi.',
      });
    } finally {
      setLoading(false);
    }
  };

  const authenticateAdmin = async (passcode: string, isClaim: boolean) => {
    setLoading(true);
    setStatusMessage(null);
    try {
      const res = await fetch(isClaim ? '/api/push/admin/claim' : '/api/push/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const json = await parseJsonSafe<{
        ok?: boolean;
        token?: string;
        persistedToCloud?: boolean;
        error?: string;
      }>(res);
      if (!res.ok || !json?.token) {
        throw new Error(
          json?.error || 'Server notifikasi tidak merespons. Pastikan backend sudah aktif.'
        );
      }
      setAdminToken(json.token);
      await refreshAdminStatus(json.token);
      setStatusMessage({
        type: isClaim && json.persistedToCloud === false ? 'info' : 'success',
        text: isClaim
          ? json.persistedToCloud === false
            ? 'Kode sandi aktif untuk sesi ini, tetapi gagal tersimpan permanen ke Firestore. Atur PUSH_ADMIN_PASSCODE di Secrets agar tidak diminta ulang saat server restart.'
            : 'Kode sandi pengumuman berhasil ditetapkan dan akses dibuka.'
          : 'Akses kirim pengumuman telah dibuka.',
      });
      return true;
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Verifikasi gagal.',
      });
      return false;
    } finally {
      setLoading(false);
    }
  };

  const sendBroadcast = async (title: string, body: string, url = '/') => {
    const activeToken = await resolveBearerToken();
    const canPersistToFirestore = Boolean(
      firebaseUser && firebaseUser.emailVerified && firebaseIsAdmin
    );
    if (!activeToken && !canPersistToFirestore) {
      setStatusMessage({
        type: 'error',
        text: 'Verifikasi kata sandi admin notifikasi atau masuk dengan akun Admin Google Firebase terlebih dahulu.',
      });
      return false;
    }
    setLoading(true);
    setStatusMessage(null);
    try {
      let pushSent = 0;
      let pushFailed = 0;
      let targetCount = 0;
      let broadcastFcmConfigured: boolean | undefined;
      let broadcastFcmError = '';
      let totalReach = registeredAccountCount;
      let regCount = registeredAccountCount;
      let serverSucceeded = false;
      let serverAnnouncementId: string | undefined;
      let serverAnnouncementObj: AnnouncementItem | null = null;

      let serverWarning: string | null = null;
      let firestoreWarning: string | null = null;

      if (activeToken) {
        try {
          const res = await fetch('/api/push/broadcast', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${activeToken}`,
            },
            body: JSON.stringify({ title, body, url, sender: userLabel }),
          });
          const json = await parseJsonSafe<{
            ok?: boolean;
            sent?: number;
            failed?: number;
            targetCount?: number;
            fcmConfigured?: boolean;
            lastError?: string;
            fcm?: {
              sent?: number;
              failed?: number;
              targetCount?: number;
              configured?: boolean;
              lastError?: string;
            };
            subscriberCount?: number;
            registeredAccountCount?: number;
            pushDeviceCount?: number;
            webSubscriberCount?: number;
            nativeSubscriberCount?: number;
            activePollingCount?: number;
            firestoreSyncWarning?: string | null;
            announcement?: AnnouncementItem;
            announcements?: AnnouncementItem[];
            registeredMembers?: RegisteredNotificationMember[];
            error?: string;
          }>(res);
          if (res.ok && json && json.ok !== false) {
            serverSucceeded = true;
            pushSent = json.sent ?? json.fcm?.sent ?? 0;
            pushFailed = json.failed ?? json.fcm?.failed ?? 0;
            targetCount = json.targetCount ?? json.fcm?.targetCount ?? 0;
            broadcastFcmConfigured =
              typeof json.fcmConfigured === 'boolean'
                ? json.fcmConfigured
                : typeof json.fcm?.configured === 'boolean'
                  ? json.fcm.configured
                  : undefined;
            broadcastFcmError = String(json.lastError || json.fcm?.lastError || '').trim();
            if (typeof broadcastFcmConfigured === 'boolean') {
              setFcmConfigured(broadcastFcmConfigured);
            }
            totalReach = json.subscriberCount ?? Math.max(pushSent, registeredAccountCount);
            regCount = json.registeredAccountCount ?? registeredAccountCount;
            if (typeof json.subscriberCount === 'number') {
              setSubscriberCount(json.subscriberCount);
            }
            if (typeof json.registeredAccountCount === 'number') {
              applySafeRegisteredCount(json.registeredAccountCount);
            }
            if (typeof json.pushDeviceCount === 'number') {
              setPushDeviceCount(json.pushDeviceCount);
            }
            if (typeof json.webSubscriberCount === 'number') {
              setWebSubscriberCount(json.webSubscriberCount);
            }
            if (typeof json.nativeSubscriberCount === 'number') {
              setNativeSubscriberCount(json.nativeSubscriberCount);
            }
            if (typeof json.activePollingCount === 'number') {
              setActivePollingCount(json.activePollingCount);
            }
            if ('firestoreSyncWarning' in json) {
              setFirestoreSyncWarning(
                typeof json.firestoreSyncWarning === 'string' && json.firestoreSyncWarning.trim()
                  ? json.firestoreSyncWarning
                  : null
              );
            }
            if (Array.isArray(json.registeredMembers)) {
              applySafeRegisteredMembers(json.registeredMembers);
            }
            if (Array.isArray(json.announcements) && json.announcements[0]?.id) {
              serverAnnouncementObj = json.announcements[0];
              serverAnnouncementId = json.announcements[0].id;
              hasFirestoreAnnouncementsRef.current = true;
              setAnnouncements(json.announcements);
            } else if (json.announcement?.id) {
              serverAnnouncementObj = json.announcement;
              serverAnnouncementId = json.announcement.id;
              hasFirestoreAnnouncementsRef.current = true;
              setAnnouncements((prev) => [
                json.announcement!,
                ...prev.filter((item) => item.id !== json.announcement!.id),
              ]);
            }
          } else {
            if (res.status === 401) {
              setAdminToken(null);
              await refreshAdminStatus(null);
            }
            const errMsg = json?.error || 'Server push tidak merespons.';
            if (!canPersistToFirestore) {
              throw new Error(errMsg);
            }
            serverWarning = `Push latar belakang gagal dikirim lewat server (${errMsg}).`;
          }
        } catch (serverErr) {
          if (!canPersistToFirestore) {
            throw serverErr;
          }
          serverWarning =
            serverErr instanceof Error
              ? `Push latar belakang gagal dikirim lewat server (${serverErr.message}).`
              : 'Push latar belakang gagal dikirim lewat server.';
        }
      }

      let publishedAnnouncement: AnnouncementItem | null = serverAnnouncementObj;
      // Hanya panggil adapter kedua bila panggilan /api/push/broadcast belum berhasil (mencegah duplikasi pengumuman & double FCM)
      if (!serverSucceeded && canPersistToFirestore && firebaseUser) {
        try {
          const saved = await createAnnouncementInFirestore(
            {
              id: serverAnnouncementId,
              title,
              body,
              url,
              sender: userLabel || firebaseUser.displayName || 'Administrator',
              pushSent,
            },
            firebaseUser
          );
          publishedAnnouncement = saved;
          hasFirestoreAnnouncementsRef.current = true;
          setAnnouncements((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
        } catch (fsErr) {
          throw fsErr;
        }
      }
      if (!publishedAnnouncement && serverSucceeded) {
        if (serverAnnouncementId) {
          publishedAnnouncement = {
            id: serverAnnouncementId,
            title,
            body,
            url,
            sender: userLabel || 'Pengurus',
            createdAt: new Date().toISOString(),
            pushSent,
          };
        }
        await refreshAnnouncements();
      }

      if (typeof window !== 'undefined' && publishedAnnouncement) {
        window.dispatchEvent(
          new CustomEvent('sisma:announcement', { detail: publishedAnnouncement })
        );
      }

      if (serverSucceeded && broadcastFcmConfigured === false) {
        serverWarning =
          serverWarning ||
          'FCM Android belum dikonfigurasi di Google Apps Script (Script Properties: FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY). Notifikasi hanya tampil di dalam aplikasi/polling.';
      } else if (serverSucceeded && pushSent === 0 && broadcastFcmError) {
        serverWarning = serverWarning || `Push latar belakang belum terkirim: ${broadcastFcmError}`;
      } else if (serverSucceeded && targetCount === 0 && pushSent === 0) {
        serverWarning =
          serverWarning ||
          'Belum ada perangkat Android/Web yang terdaftar token FCM-nya; pengumuman tersimpan untuk notifikasi dalam aplikasi & polling latar belakang.';
      }

      const effectiveRegCount = Math.max(
        regCount,
        knownRegisteredCountRef.current,
        lastKnownRegisteredCountRef.current
      );
      const effectiveTotalReach = Math.max(totalReach, effectiveRegCount);

      const partialWarnings = [serverWarning, firestoreWarning].filter(Boolean) as string[];
      if (partialWarnings.length > 0) {
        setStatusMessage({
          type: 'info',
          text: `Pengumuman diterbitkan. ${partialWarnings.join(' ')}`,
        });
      } else {
        setStatusMessage({
          type: 'success',
          text:
            effectiveRegCount > 0 || effectiveTotalReach > 0
              ? `Pengumuman diterbitkan ke ${effectiveTotalReach} penerima (${effectiveRegCount} akun terdaftar${
                  pushSent > 0 ? `, ${pushSent} push langsung` : ''
                }${pushFailed > 0 ? `, ${pushFailed} gagal` : ''}).`
              : 'Pengumuman berhasil diterbitkan ke seluruh pengguna.',
        });
      }
      return true;
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim pengumuman.',
      });
      return false;
    } finally {
      setLoading(false);
    }
  };

  const deleteAnnouncement = async (id: string) => {
    const activeToken = await resolveBearerToken();
    const canDeleteFromFirestore = Boolean(
      firebaseUser && firebaseUser.emailVerified && firebaseIsAdmin
    );
    if (!activeToken && !canDeleteFromFirestore) {
      setStatusMessage({
        type: 'error',
        text: 'Verifikasi kata sandi admin atau masuk dengan akun Admin Google Firebase terlebih dahulu untuk menghapus pengumuman.',
      });
      return false;
    }
    setDeletingAnnouncementId(id);
    setStatusMessage(null);
    try {
      if (canDeleteFromFirestore) {
        await deleteAnnouncementFromFirestore(id);
        setAnnouncements((prev) => prev.filter((item) => item.id !== id));
      }

      if (activeToken) {
        try {
          let res = await fetch('/api/push/announcements/delete', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${activeToken}`,
            },
            body: JSON.stringify({ id }),
            cache: 'no-store',
          });
          if (res.status === 404 || res.status === 405) {
            res = await fetch(`/api/push/announcements/${encodeURIComponent(id)}`, {
              method: 'DELETE',
              credentials: 'include',
              headers: { Authorization: `Bearer ${activeToken}` },
              cache: 'no-store',
            });
          }
          const json = await parseJsonSafe<{
            ok?: boolean;
            announcements?: AnnouncementItem[];
            error?: string;
          }>(res);
          if (!res.ok || !json?.ok) {
            if (!canDeleteFromFirestore) {
              if (res.status === 401) {
                setAdminToken(null);
                await refreshAdminStatus(null);
              }
              throw new Error(json?.error || 'Gagal menghapus pengumuman dari riwayat.');
            }
          } else if (!canDeleteFromFirestore) {
            if (Array.isArray(json.announcements)) {
              setAnnouncements(json.announcements);
            } else {
              setAnnouncements((prev) => prev.filter((item) => item.id !== id));
            }
          }
        } catch (serverErr) {
          if (!canDeleteFromFirestore) {
            throw serverErr;
          }
        }
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('sisma:announcement-deleted', { detail: { id } })
        );
      }

      pendingClearAfterDeleteRef.current = true;
      void refreshAdminStatus();
      setStatusMessage({
        type: 'info',
        text: 'Pengumuman berhasil dihapus dari riwayat.',
      });
      return true;
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Tidak dapat menghapus pengumuman saat ini. Coba lagi.',
      });
      return false;
    } finally {
      setDeletingAnnouncementId(null);
    }
  };

  const cancelMemberPush = async (memberId: string, memberName: string, memberEmail?: string) => {
    const activeToken = await resolveBearerToken();
    if (!activeToken) {
      setStatusMessage({
        type: 'error',
        text: 'Verifikasi kata sandi admin notifikasi terlebih dahulu untuk membatalkan push.',
      });
      return false;
    }
    setCancellingMemberId(memberId);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/push/cancel-member', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeToken}`,
        },
        body: JSON.stringify({
          memberId,
          name: memberName,
          ...(memberEmail ? { email: memberEmail } : {}),
        }),
      });
      const json = await parseJsonSafe<{
        ok?: boolean;
        memberName?: string;
        registeredMembers?: RegisteredNotificationMember[];
        subscriberCount?: number;
        registeredAccountCount?: number;
        pushDeviceCount?: number;
        error?: string;
      }>(res);
      if (!res.ok || !json?.ok) {
        if (res.status === 401 && (adminToken || initialAdminToken)) {
          setAdminToken(null);
          await refreshAdminStatus(null);
        }
        throw new Error(json?.error || 'Gagal membatalkan push notifikasi anggota.');
      }
      if (Array.isArray(json.registeredMembers)) {
        applySafeRegisteredMembers(json.registeredMembers);
      }
      if (typeof json.subscriberCount === 'number') {
        setSubscriberCount(json.subscriberCount);
      }
      if (typeof json.registeredAccountCount === 'number') {
        applySafeRegisteredCount(json.registeredAccountCount);
      }
      if (typeof json.pushDeviceCount === 'number') {
        setPushDeviceCount(json.pushDeviceCount);
      }
      setStatusMessage({
        type: 'info',
        text: `Push notifikasi untuk ${json.memberName || memberName} dibatalkan dan status dikembalikan ke Pending.`,
      });
      return true;
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Tidak dapat membatalkan push notifikasi anggota saat ini.',
      });
      return false;
    } finally {
      setCancellingMemberId(null);
    }
  };

  const lockAdmin = () => {
    setAdminToken(null);
    setAdminStatus((prev) => ({ ...prev, authenticated: false }));
  };

  return {
    isSupported,
    isInIframe,
    isIOS,
    isStandalone,
    permission,
    isSubscribed,
    subscriberCount,
    registeredAccountCount,
    pushDeviceCount,
    webSubscriberCount,
    nativeSubscriberCount,
    activePollingCount,
    registeredMembers,
    vapidConfigured,
    vapidSource,
    pushMode,
    fcmConfigured,
    firestoreSyncWarning,
    firebaseIsAdmin: Boolean(firebaseUser && firebaseUser.emailVerified && firebaseIsAdmin),
    announcements,
    loading,
    cancellingMemberId,
    deletingAnnouncementId,
    statusMessage,
    adminStatus,
    subscribe,
    unsubscribe,
    sendTestPush,
    authenticateAdmin,
    sendBroadcast,
    deleteAnnouncement,
    cancelMemberPush,
    refreshAnnouncements,
    refreshAdminStatus,
    lockAdmin,
  };
}
