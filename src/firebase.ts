import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import defaultFirebaseConfig from '../firebase-applet-config.json';

function readEnvStr(envVal: string | undefined, fallback: string): string {
  const cleaned = typeof envVal === 'string' ? envVal.trim() : '';
  return cleaned || fallback;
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

const shouldUseEnvOverride =
  hasCompleteEnvConfig && !(hasProvisionedDefaultConfig && isAiStudioOrLocalRuntime);

const envProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '';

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

/**
 * Mode backend utama SISMA:
 * Database aplikasi berada di Google Sheets (via Google Apps Script Web App).
 * Firebase tetap digunakan khusus untuk:
 *   1. Firebase Authentication (Google Sign-In / ID Token)
 *   2. Firebase Cloud Messaging (FCM v1) untuk notifikasi latar belakang Android
 */
export const BACKEND_MODE = 'google-sheets-gas' as const;
export const FIRESTORE_DATABASE_ID = 'google-sheets';

export const RESOLVED_FIREBASE_TARGET = {
  projectId: resolvedFirebaseConfig.projectId,
  databaseId: 'Google Sheets (Apps Script)',
  source: shouldUseEnvOverride ? ('env' as const) : ('applet-config' as const),
  matchesDefaultConfig: resolvedFirebaseConfig.projectId === defaultFirebaseConfig.projectId,
  defaultProjectId: defaultFirebaseConfig.projectId,
  defaultDatabaseId: 'Google Sheets (Apps Script)',
};

export const RESOLVED_FIREBASE_API_KEY = resolvedFirebaseConfig.apiKey || '';

const rawEnvAdminEmail = import.meta.env.VITE_FIREBASE_ADMIN_EMAIL?.trim().toLowerCase() || '';
export const BOOTSTRAPPED_ADMIN_EMAIL =
  rawEnvAdminEmail && rawEnvAdminEmail !== 'admin@gmail.com'
    ? rawEnvAdminEmail
    : 'shahrur234@gmail.com';

const app = getApps().length > 0 ? getApp() : initializeApp(resolvedFirebaseConfig);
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
  console.error('Sheets Backend Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Sheets Backend Error: ', JSON.stringify(errInfo));
}
