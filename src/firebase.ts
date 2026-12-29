import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, initializeFirestore } from 'firebase/firestore';
import defaultFirebaseConfig from '../firebase-applet-config.json';

function readEnvStr(envVal: string | undefined, fallback: string): string {
  const cleaned = typeof envVal === 'string' ? envVal.trim() : '';
  return cleaned || fallback;
}

function normalizeFirestoreDatabaseId(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned || cleaned.toLowerCase() === 'default' || cleaned.toLowerCase() === '(default)') {
    return '(default)';
  }
  return cleaned;
}

const hasProvisionedDefaultConfig = Boolean(
  defaultFirebaseConfig.projectId &&
    defaultFirebaseConfig.projectId !== 'remixed-project-id' &&
    defaultFirebaseConfig.apiKey &&
    defaultFirebaseConfig.appId
);

const currentHost =
  typeof window !== 'undefined' && window.location?.hostname
    ? window.location.hostname.toLowerCase()
    : '';

const isAiStudioOrLocalRuntime =
  !currentHost ||
  currentHost === 'localhost' ||
  currentHost === '127.0.0.1' ||
  currentHost.endsWith('.run.app');

const hasCompleteEnvConfig = Boolean(
  import.meta.env.VITE_FIREBASE_API_KEY?.trim() &&
    import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() &&
    import.meta.env.VITE_FIREBASE_APP_ID?.trim()
);

// Di AI Studio / lokal, selalu prioritaskan firebase-applet-config.json yang sudah diprovision
// agar secret VITE_FIREBASE_* lama (mis. proyek yang belum mengaktifkan Firestore) tidak menimpa DB aktif.
// Di Vercel / domain produksi eksternal, VITE_FIREBASE_* dapat dipakai untuk override proyek.
const shouldUseEnvOverride =
  hasCompleteEnvConfig && !(hasProvisionedDefaultConfig && isAiStudioOrLocalRuntime);

const envProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '';
const usesCustomProject = Boolean(
  shouldUseEnvOverride && envProjectId && envProjectId !== defaultFirebaseConfig.projectId
);

const resolvedFirebaseConfig = shouldUseEnvOverride
  ? {
      apiKey: readEnvStr(import.meta.env.VITE_FIREBASE_API_KEY, defaultFirebaseConfig.apiKey),
      authDomain: readEnvStr(
        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
        `${envProjectId}.firebaseapp.com`
      ),
      projectId: envProjectId,
      storageBucket: readEnvStr(
        import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
        `${envProjectId}.firebasestorage.app`
      ),
      messagingSenderId: readEnvStr(
        import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
        defaultFirebaseConfig.messagingSenderId
      ),
      appId: readEnvStr(import.meta.env.VITE_FIREBASE_APP_ID, defaultFirebaseConfig.appId),
      measurementId: readEnvStr(
        import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
        defaultFirebaseConfig.measurementId || ''
      ),
    }
  : {
      apiKey: defaultFirebaseConfig.apiKey,
      authDomain: defaultFirebaseConfig.authDomain,
      projectId: defaultFirebaseConfig.projectId,
      storageBucket: defaultFirebaseConfig.storageBucket,
      messagingSenderId: defaultFirebaseConfig.messagingSenderId,
      appId: defaultFirebaseConfig.appId,
      measurementId: defaultFirebaseConfig.measurementId || '',
    };

export const FIRESTORE_DATABASE_ID = normalizeFirestoreDatabaseId(
  shouldUseEnvOverride
    ? readEnvStr(
        import.meta.env.VITE_FIREBASE_DATABASE_ID,
        usesCustomProject ? '(default)' : defaultFirebaseConfig.firestoreDatabaseId
      )
    : defaultFirebaseConfig.firestoreDatabaseId
);

const defaultDbIdNormalized = normalizeFirestoreDatabaseId(
  defaultFirebaseConfig.firestoreDatabaseId || '(default)'
);

export const RESOLVED_FIREBASE_TARGET = {
  projectId: resolvedFirebaseConfig.projectId,
  databaseId: FIRESTORE_DATABASE_ID,
  source: shouldUseEnvOverride ? ('env' as const) : ('applet-config' as const),
  matchesDefaultConfig:
    resolvedFirebaseConfig.projectId === defaultFirebaseConfig.projectId &&
    FIRESTORE_DATABASE_ID === defaultDbIdNormalized,
  defaultProjectId: defaultFirebaseConfig.projectId,
  defaultDatabaseId: defaultDbIdNormalized,
};

if (
  typeof console !== 'undefined' &&
  shouldUseEnvOverride &&
  !RESOLVED_FIREBASE_TARGET.matchesDefaultConfig
) {
  console.warn(
    `[SISMA] Peringatan: VITE_FIREBASE_* di environment mengarah ke ${resolvedFirebaseConfig.projectId} / ${FIRESTORE_DATABASE_ID}, berbeda dari firebase-applet-config.json (${defaultFirebaseConfig.projectId} / ${defaultDbIdNormalized}). Pastikan Vercel & APK memakai proyek dan database yang sama!`
  );
}

const rawEnvAdminEmail = import.meta.env.VITE_FIREBASE_ADMIN_EMAIL?.trim().toLowerCase() || '';
export const BOOTSTRAPPED_ADMIN_EMAIL =
  rawEnvAdminEmail && rawEnvAdminEmail !== 'admin@gmail.com'
    ? rawEnvAdminEmail
    : 'shahrur234@gmail.com';

const app = getApps().length > 0 ? getApp() : initializeApp(resolvedFirebaseConfig);
const targetDbId = FIRESTORE_DATABASE_ID || '(default)';
function createFirestoreInstance() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: {
          timeoutSeconds: 15,
        },
      },
      targetDbId
    );
  } catch {
    return getFirestore(app, targetDbId);
  }
}
export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
}

let connectionCheckStarted = false;

async function testConnection(hasRetried = false): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    const isQuotaErr =
      message.includes('resource-exhausted') ||
      message.includes('quota exceeded') ||
      message.includes('429');
    if (isQuotaErr) {
      return;
    }
    const isOfflineErr =
      message.includes('the client is offline') ||
      message.includes('could not reach cloud firestore backend') ||
      message.includes('unavailable');
    if (isOfflineErr && !hasRetried && typeof navigator !== 'undefined' && navigator.onLine !== false) {
      window.setTimeout(() => {
        void testConnection(true);
      }, 5000);
      return;
    }
    if (isOfflineErr && hasRetried) {
      console.warn('Koneksi ke Firestore sedang melambat atau offline; aplikasi akan mencoba ulang otomatis saat jaringan stabil.');
    }
    // Other errors (such as permission-denied on default-deny test doc) confirm active connectivity.
  }
}

if (typeof window !== 'undefined' && !connectionCheckStarted) {
  connectionCheckStarted = true;
  const runCheck = () => {
    if (navigator.onLine !== false) {
      window.setTimeout(() => {
        void testConnection();
      }, 1500);
    }
  };
  if (document.readyState === 'complete') {
    runCheck();
  } else {
    window.addEventListener('load', runCheck, { once: true });
  }
}
