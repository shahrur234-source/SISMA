import { useCallback, useEffect, useState } from 'react';
import {
  clearNativeBiometricSecret,
  getClientPlatformHint,
  getNativeBiometricStatus,
  isNativeAndroidApp,
  promptNativeBiometric,
  promptNativeBiometricAndReadSecret,
  readClientVisitToken,
  saveClientVisitToken,
  saveNativeBiometricSecret,
} from '../utils/nativePushHelper';

const DEVICE_STORAGE_KEY = 'sisma_webauthn_device_v1';

export interface LocalBiometricInfo {
  credentialId: string;
  email: string;
  displayName: string;
  createdAt: string;
  isNative?: boolean;
}

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function base64UrlToUint8Array(base64url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64url.length % 4)) % 4);
  const base64 = (base64url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function readLocalBiometric(): LocalBiometricInfo | null {
  try {
    const raw = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalBiometricInfo>;
    if (
      typeof parsed?.credentialId === 'string' &&
      typeof parsed?.email === 'string' &&
      parsed.credentialId.length > 0 &&
      parsed.email.length > 0
    ) {
      return {
        credentialId: parsed.credentialId,
        email: parsed.email,
        displayName: typeof parsed.displayName === 'string' ? parsed.displayName : parsed.email,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
        isNative: Boolean(parsed.isNative),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveLocalBiometric(info: LocalBiometricInfo | null): void {
  try {
    if (!info) {
      localStorage.removeItem(DEVICE_STORAGE_KEY);
    } else {
      localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify(info));
    }
  } catch {
    // ignore storage errors
  }
}

function getFriendlyWebAuthnError(err: unknown): { message: string; isIframeBlocked: boolean } {
  const name = (err as { name?: string })?.name || '';
  const rawMsg = (err as { message?: string })?.message || '';
  const lower = rawMsg.toLowerCase();

  if (
    lower.includes('publickey-credentials') ||
    lower.includes('permissions policy') ||
    lower.includes('same-origin') ||
    lower.includes('not enabled in this document') ||
    name === 'SecurityError'
  ) {
    return {
      isIframeBlocked: true,
      message:
        'Sensor sidik jari diblokir di dalam pratinjau (iframe). Buka aplikasi di tab browser baru atau pasang ke Layar Utama (PWA) agar sidik jari / Face ID HP dapat digunakan.',
    };
  }

  if (name === 'NotAllowedError') {
    if (window.self !== window.top) {
      return {
        isIframeBlocked: true,
        message:
          'Verifikasi dibatalkan atau diblokir oleh pratinjau. Untuk memakai sidik jari asli perangkat, buka aplikasi langsung di tab browser baru atau lewat aplikasi terpasang (PWA).',
      };
    }
    return {
      isIframeBlocked: false,
      message: 'Verifikasi sidik jari dibatalkan atau waktu habis. Ketuk lagi untuk mencoba ulang.',
    };
  }

  if (name === 'InvalidStateError') {
    return {
      isIframeBlocked: false,
      message: 'Sidik jari perangkat ini sudah terdaftar sebelumnya. Silakan langsung login dengan sidik jari.',
    };
  }

  if (name === 'NotSupportedError') {
    return {
      isIframeBlocked: false,
      message: 'Perangkat atau browser ini belum mendukung sensor sidik jari / Face ID (WebAuthn).',
    };
  }

  return {
    isIframeBlocked: false,
    message: rawMsg || 'Terjadi kesalahan saat memproses autentikasi sidik jari.',
  };
}

export interface BiometricResult {
  ok: boolean;
  email?: string;
  displayName?: string;
  token?: string;
  isAdmin?: boolean;
  position?: string;
  code?:
    | 'NO_CREDENTIAL'
    | 'NONE_ENROLLED'
    | 'PLUGIN_MISSING'
    | 'IFRAME_BLOCKED'
    | 'UNSUPPORTED'
    | 'ERROR';
  message?: string;
}

export function useBiometricAuth() {
  const isNativeAndroid = isNativeAndroidApp();
  const [isSupported, setIsSupported] = useState(false);
  const [hasPlatformAuthenticator, setHasPlatformAuthenticator] = useState(false);
  const [isNativePluginMissing, setIsNativePluginMissing] = useState(false);
  const [localInfo, setLocalInfo] = useState<LocalBiometricInfo | null>(readLocalBiometric);
  const [serverVerifiedRegistered, setServerVerifiedRegistered] = useState<boolean>(false);
  const [loading, setLoading] = useState(false);

  const isInIframe = !isNativeAndroid && typeof window !== 'undefined' && window.self !== window.top;

  useEffect(() => {
    if (isNativeAndroid) {
      let active = true;
      void getNativeBiometricStatus().then((status) => {
        if (!active) return;
        if (status.pluginMissing) {
          setIsNativePluginMissing(true);
          setIsSupported(false);
          setHasPlatformAuthenticator(false);
          return;
        }
        setIsNativePluginMissing(false);
        setIsSupported(status.available);
        setHasPlatformAuthenticator(status.enrolled);
        if (status.hasStoredCredential && status.credentialId && status.email) {
          const synced: LocalBiometricInfo = {
            credentialId: status.credentialId,
            email: status.email,
            displayName: status.displayName || status.email,
            createdAt: readLocalBiometric()?.createdAt || new Date().toISOString(),
            isNative: true,
          };
          saveLocalBiometric(synced);
          setLocalInfo(synced);
        }
      });
      return () => {
        active = false;
      };
    }

    const supported =
      typeof window !== 'undefined' &&
      typeof window.PublicKeyCredential !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.credentials);

    setIsSupported(supported);

    if (
      supported &&
      typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
    ) {
      window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
        .then((available) => setHasPlatformAuthenticator(available))
        .catch(() => setHasPlatformAuthenticator(false));
    }
  }, [isNativeAndroid]);

  const refreshServerStatus = useCallback(
    async (info: LocalBiometricInfo | null) => {
      if (!info?.credentialId) {
        setServerVerifiedRegistered(false);
        return false;
      }
      try {
        const params = new URLSearchParams({
          credentialId: info.credentialId,
          email: info.email,
        });
        const endpoint =
          isNativeAndroid || info.isNative
            ? '/api/auth/native-biometric/status'
            : '/api/auth/webauthn/status';
        const res = await fetch(`${endpoint}?${params.toString()}`);
        if (!res.ok) {
          setServerVerifiedRegistered(false);
          return false;
        }
        const data = await parseJsonSafe<{ hasCredential?: boolean }>(res);
        const exists = Boolean(data?.hasCredential);
        setServerVerifiedRegistered(exists);
        return exists;
      } catch {
        setServerVerifiedRegistered(false);
        return false;
      }
    },
    [isNativeAndroid]
  );

  useEffect(() => {
    void refreshServerStatus(localInfo);
  }, [localInfo, refreshServerStatus]);

  const registerBiometric = useCallback(
    async (email: string, displayName: string, password?: string): Promise<BiometricResult> => {
      const trimmedEmail = email.trim().toLowerCase();
      if (!trimmedEmail) {
        return {
          ok: false,
          code: 'ERROR',
          message: 'Masukkan email akun terlebih dahulu sebelum mendaftarkan sidik jari.',
        };
      }

      if (isNativeAndroid) {
        setLoading(true);
        try {
          const status = await getNativeBiometricStatus();
          if (status.pluginMissing) {
            setIsNativePluginMissing(true);
            return {
              ok: false,
              code: 'PLUGIN_MISSING',
              message:
                'Fitur sidik jari di aplikasi Android memerlukan pembaruan APK terbaru. Silakan install ulang / rebuild APK SISMA agar sensor sidik jari HP dapat digunakan.',
            };
          }
          if (status.code === 'NONE_ENROLLED') {
            setHasPlatformAuthenticator(false);
            return {
              ok: false,
              code: 'NONE_ENROLLED',
              message:
                'Sidik jari belum didaftarkan di HP Anda. Mengarahkan ke Pengaturan HP untuk mendaftarkan sidik jari terlebih dahulu.',
            };
          }
          if (!status.available) {
            return {
              ok: false,
              code: 'UNSUPPORTED',
              message: 'Sensor sidik jari tidak tersedia atau sedang dinonaktifkan di HP ini.',
            };
          }

          const promptRes = await promptNativeBiometric({
            title: 'Daftarkan Sidik Jari',
            subtitle: 'Tempelkan sidik jari Anda untuk menautkan ke akun SISMA',
            negativeButtonText: 'Batal',
          });
          if (!promptRes.ok) {
            if (promptRes.code === 'NONE_ENROLLED') {
              return {
                ok: false,
                code: 'NONE_ENROLLED',
                message:
                  'Sidik jari belum didaftarkan di HP Anda. Silakan daftarkan di Pengaturan HP terlebih dahulu.',
              };
            }
            return {
              ok: false,
              code: promptRes.code === 'PLUGIN_MISSING' ? 'PLUGIN_MISSING' : 'ERROR',
              message: promptRes.message || 'Verifikasi sidik jari dibatalkan.',
            };
          }

          const regRes = await fetch('/api/auth/native-biometric/register', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: trimmedEmail,
              displayName: displayName.trim() || trimmedEmail,
              deviceLabel: 'HP Android (APK)',
              ...(password ? { password } : {}),
              visitToken: readClientVisitToken() || undefined,
            }),
          });
          const regData = await parseJsonSafe<{
            ok?: boolean;
            credentialId?: string;
            secret?: string;
            email?: string;
            displayName?: string;
            createdAt?: string;
            token?: string;
            visitToken?: string;
            isAdmin?: boolean;
            position?: string;
            error?: string;
          }>(regRes);

          if (!regRes.ok || !regData?.ok || !regData.credentialId || !regData.secret || !regData.email) {
            return {
              ok: false,
              code: 'ERROR',
              message: regData?.error || 'Server gagal mendaftarkan sidik jari.',
            };
          }

          const savedNative = await saveNativeBiometricSecret({
            credentialId: regData.credentialId,
            secret: regData.secret,
            email: regData.email,
            displayName: regData.displayName || regData.email,
          });
          if (!savedNative) {
            return {
              ok: false,
              code: 'ERROR',
              message: 'Gagal menyimpan tautan sidik jari di perangkat ini.',
            };
          }

          if (typeof regData.visitToken === 'string' && regData.visitToken) {
            saveClientVisitToken(regData.visitToken);
          }

          const saved: LocalBiometricInfo = {
            credentialId: regData.credentialId,
            email: regData.email,
            displayName: regData.displayName || regData.email,
            createdAt: regData.createdAt || new Date().toISOString(),
            isNative: true,
          };
          saveLocalBiometric(saved);
          setLocalInfo(saved);
          setServerVerifiedRegistered(true);
          setHasPlatformAuthenticator(true);

          return {
            ok: true,
            email: saved.email,
            displayName: saved.displayName,
            token: typeof regData.token === 'string' ? regData.token : undefined,
            isAdmin: Boolean(regData.isAdmin),
            position: typeof regData.position === 'string' ? regData.position : undefined,
            message: 'Sidik jari berhasil didaftarkan untuk HP ini.',
          };
        } finally {
          setLoading(false);
        }
      }

      if (!isSupported) {
        return {
          ok: false,
          code: 'UNSUPPORTED',
          message: 'Browser ini belum mendukung login sidik jari (WebAuthn). Gunakan Chrome/Safari terbaru.',
        };
      }

      setLoading(true);
      try {
        const optRes = await fetch('/api/auth/webauthn/register/options', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: trimmedEmail,
            displayName: displayName.trim() || trimmedEmail,
            deviceLabel: navigator.userAgent.includes('Android')
              ? 'HP Android'
              : navigator.userAgent.includes('iPhone') || navigator.userAgent.includes('iPad')
                ? 'iPhone / iPad'
                : 'Perangkat Web',
          }),
        });

        const optData = await parseJsonSafe<{
          challengeId?: string;
          options?: {
            challenge: string;
            rp: PublicKeyCredentialRpEntity;
            user: { id: string; name: string; displayName: string };
            pubKeyCredParams: PublicKeyCredentialParameters[];
            timeout?: number;
            excludeCredentials?: Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }>;
            authenticatorSelection?: AuthenticatorSelectionCriteria;
            attestation?: AttestationConveyancePreference;
          };
          error?: string;
        }>(optRes);

        if (!optRes.ok || !optData?.challengeId || !optData.options) {
          return {
            ok: false,
            code: 'ERROR',
            message: optData?.error || 'Server autentikasi sidik jari tidak dapat dijangkau.',
          };
        }

        const { options } = optData;
        const publicKey: PublicKeyCredentialCreationOptions = {
          challenge: base64UrlToUint8Array(options.challenge),
          rp: options.rp,
          user: {
            id: base64UrlToUint8Array(options.user.id),
            name: options.user.name,
            displayName: options.user.displayName,
          },
          pubKeyCredParams: options.pubKeyCredParams,
          timeout: options.timeout ?? 60_000,
          attestation: options.attestation ?? 'none',
          authenticatorSelection: options.authenticatorSelection ?? {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
            residentKey: 'preferred',
          },
          excludeCredentials: (options.excludeCredentials || []).map((c) => ({
            id: base64UrlToUint8Array(c.id),
            type: 'public-key',
            transports: c.transports,
          })),
        };

        const credential = (await navigator.credentials.create({
          publicKey,
        })) as PublicKeyCredential | null;

        if (!credential) {
          return {
            ok: false,
            code: 'ERROR',
            message: 'Pendaftaran sidik jari dibatalkan.',
          };
        }

        const attResponse = credential.response as AuthenticatorAttestationResponse;
        const transports =
          typeof attResponse.getTransports === 'function' ? attResponse.getTransports() : undefined;

        const payload = {
          id: credential.id,
          rawId: bufferToBase64Url(credential.rawId),
          type: credential.type,
          authenticatorAttachment:
            (credential as PublicKeyCredential & { authenticatorAttachment?: string })
              .authenticatorAttachment || 'platform',
          clientExtensionResults: credential.getClientExtensionResults(),
          response: {
            clientDataJSON: bufferToBase64Url(attResponse.clientDataJSON),
            attestationObject: bufferToBase64Url(attResponse.attestationObject),
            transports,
          },
        };

        const verifyRes = await fetch('/api/auth/webauthn/register/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            challengeId: optData.challengeId,
            response: payload,
          }),
        });

        const verifyData = await parseJsonSafe<{
          verified?: boolean;
          credentialId?: string;
          email?: string;
          displayName?: string;
          createdAt?: string;
          error?: string;
        }>(verifyRes);

        if (!verifyRes.ok || !verifyData?.verified || !verifyData.credentialId || !verifyData.email) {
          return {
            ok: false,
            code: 'ERROR',
            message: verifyData?.error || 'Server gagal memverifikasi sidik jari.',
          };
        }

        const saved: LocalBiometricInfo = {
          credentialId: verifyData.credentialId,
          email: verifyData.email,
          displayName: verifyData.displayName || verifyData.email,
          createdAt: verifyData.createdAt || new Date().toISOString(),
        };
        saveLocalBiometric(saved);
        setLocalInfo(saved);
        setServerVerifiedRegistered(true);

        return {
          ok: true,
          email: saved.email,
          displayName: saved.displayName,
          message: 'Sidik jari berhasil didaftarkan untuk perangkat ini.',
        };
      } catch (err) {
        const friendly = getFriendlyWebAuthnError(err);
        return {
          ok: false,
          code: friendly.isIframeBlocked ? 'IFRAME_BLOCKED' : 'ERROR',
          message: friendly.message,
        };
      } finally {
        setLoading(false);
      }
    },
    [isNativeAndroid, isSupported]
  );

  const authenticateBiometric = useCallback(
    async (fallbackEmail?: string): Promise<BiometricResult> => {
      if (isNativeAndroid) {
        setLoading(true);
        try {
          const status = await getNativeBiometricStatus();
          if (status.pluginMissing) {
            setIsNativePluginMissing(true);
            return {
              ok: false,
              code: 'PLUGIN_MISSING',
              message:
                'Fitur sidik jari di aplikasi Android memerlukan pembaruan APK terbaru. Silakan install ulang / rebuild APK SISMA agar sensor sidik jari HP dapat digunakan.',
            };
          }
          if (status.code === 'NONE_ENROLLED') {
            setHasPlatformAuthenticator(false);
            return {
              ok: false,
              code: 'NONE_ENROLLED',
              message:
                'Sidik jari belum didaftarkan di HP Anda. Mengarahkan ke Pengaturan HP untuk mendaftarkan sidik jari terlebih dahulu.',
            };
          }
          if (!status.available) {
            return {
              ok: false,
              code: 'UNSUPPORTED',
              message: 'Sensor sidik jari tidak tersedia atau sedang tidak aktif di HP ini.',
            };
          }
          if (!status.hasStoredCredential) {
            setServerVerifiedRegistered(false);
            return {
              ok: false,
              code: 'NO_CREDENTIAL',
              message:
                'Sidik jari HP Anda sudah siap, namun belum ditautkan ke akun SISMA. Masukkan email dan kata sandi sekali untuk mengaktifkannya.',
            };
          }

          const authPrompt = await promptNativeBiometricAndReadSecret({
            title: 'Login SISMA',
            subtitle: 'Tempelkan sidik jari Anda untuk masuk',
            negativeButtonText: 'Batal',
          });
          if (!authPrompt.ok || !authPrompt.credentialId || !authPrompt.secret) {
            if (authPrompt.code === 'NONE_ENROLLED') {
              return {
                ok: false,
                code: 'NONE_ENROLLED',
                message: 'Sidik jari belum didaftarkan di HP Anda.',
              };
            }
            if (authPrompt.code === 'NO_CREDENTIAL') {
              return {
                ok: false,
                code: 'NO_CREDENTIAL',
                message: 'Sidik jari belum ditautkan ke akun SISMA pada HP ini.',
              };
            }
            return {
              ok: false,
              code: authPrompt.code === 'PLUGIN_MISSING' ? 'PLUGIN_MISSING' : 'ERROR',
              message: authPrompt.message || 'Verifikasi sidik jari dibatalkan.',
            };
          }

          const loginRes = await fetch('/api/auth/native-biometric/login', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              credentialId: authPrompt.credentialId,
              secret: authPrompt.secret,
              platform: getClientPlatformHint(),
            }),
          });
          const loginData = await parseJsonSafe<{
            ok?: boolean;
            code?: string;
            credentialId?: string;
            email?: string;
            displayName?: string;
            token?: string;
            visitToken?: string;
            isAdmin?: boolean;
            position?: string;
            error?: string;
          }>(loginRes);

          if ((loginRes.status === 404 && loginData?.code === 'NO_CREDENTIAL') || loginData?.code === 'NO_CREDENTIAL') {
            await clearNativeBiometricSecret();
            setServerVerifiedRegistered(false);
            return {
              ok: false,
              code: 'NO_CREDENTIAL',
              message: loginData?.error || 'Data sidik jari perlu didaftarkan ulang di HP ini.',
            };
          }
          if (!loginRes.ok || !loginData?.ok || !loginData.email) {
            return {
              ok: false,
              code: 'ERROR',
              message: loginData?.error || 'Sidik jari gagal diverifikasi oleh server.',
            };
          }

          if (typeof loginData.visitToken === 'string' && loginData.visitToken) {
            saveClientVisitToken(loginData.visitToken);
          }

          const updated: LocalBiometricInfo = {
            credentialId: loginData.credentialId || authPrompt.credentialId,
            email: loginData.email,
            displayName: loginData.displayName || loginData.email,
            createdAt: readLocalBiometric()?.createdAt || new Date().toISOString(),
            isNative: true,
          };
          saveLocalBiometric(updated);
          setLocalInfo(updated);
          setServerVerifiedRegistered(true);

          return {
            ok: true,
            email: loginData.email,
            displayName: loginData.displayName || loginData.email,
            token: typeof loginData.token === 'string' ? loginData.token : undefined,
            isAdmin: Boolean(loginData.isAdmin),
            position: typeof loginData.position === 'string' ? loginData.position : undefined,
          };
        } finally {
          setLoading(false);
        }
      }

      if (!isSupported) {
        return {
          ok: false,
          code: 'UNSUPPORTED',
          message: 'Browser ini belum mendukung login sidik jari (WebAuthn).',
        };
      }

      const currentLocal = readLocalBiometric();
      const targetEmail = (currentLocal?.email || fallbackEmail || '').trim().toLowerCase();

      setLoading(true);
      try {
        const optRes = await fetch('/api/auth/webauthn/login/options', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            credentialId: currentLocal?.credentialId || undefined,
            email: targetEmail || undefined,
          }),
        });

        const optData = await parseJsonSafe<{
          code?: string;
          challengeId?: string;
          options?: {
            challenge: string;
            timeout?: number;
            rpId?: string;
            userVerification?: UserVerificationRequirement;
            allowCredentials?: Array<{
              id: string;
              type: 'public-key';
              transports?: AuthenticatorTransport[];
            }>;
          };
          error?: string;
        }>(optRes);

        if ((optRes.status === 404 && optData?.code === 'NO_CREDENTIAL') || optData?.code === 'NO_CREDENTIAL') {
          setServerVerifiedRegistered(false);
          return {
            ok: false,
            code: 'NO_CREDENTIAL',
            message:
              'Sidik jari belum terdaftar di perangkat ini. Daftarkan sidik jari terlebih dahulu agar bisa langsung masuk.',
          };
        }

        if (!optRes.ok || !optData?.challengeId || !optData.options) {
          return {
            ok: false,
            code: 'ERROR',
            message: optData?.error || 'Server autentikasi sidik jari tidak dapat dijangkau.',
          };
        }

        const { options } = optData;
        const publicKey: PublicKeyCredentialRequestOptions = {
          challenge: base64UrlToUint8Array(options.challenge),
          timeout: options.timeout ?? 60_000,
          rpId: options.rpId,
          userVerification: options.userVerification ?? 'required',
          allowCredentials: (options.allowCredentials || []).map((c) => ({
            id: base64UrlToUint8Array(c.id),
            type: 'public-key',
            transports: c.transports,
          })),
        };

        const assertion = (await navigator.credentials.get({
          publicKey,
        })) as PublicKeyCredential | null;

        if (!assertion) {
          return {
            ok: false,
            code: 'ERROR',
            message: 'Verifikasi sidik jari dibatalkan.',
          };
        }

        const authResponse = assertion.response as AuthenticatorAssertionResponse;
        const payload = {
          id: assertion.id,
          rawId: bufferToBase64Url(assertion.rawId),
          type: assertion.type,
          authenticatorAttachment:
            (assertion as PublicKeyCredential & { authenticatorAttachment?: string })
              .authenticatorAttachment || 'platform',
          clientExtensionResults: assertion.getClientExtensionResults(),
          response: {
            clientDataJSON: bufferToBase64Url(authResponse.clientDataJSON),
            authenticatorData: bufferToBase64Url(authResponse.authenticatorData),
            signature: bufferToBase64Url(authResponse.signature),
            userHandle: authResponse.userHandle
              ? bufferToBase64Url(authResponse.userHandle)
              : null,
          },
        };

        const verifyRes = await fetch('/api/auth/webauthn/login/verify', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            challengeId: optData.challengeId,
            response: payload,
            platform: getClientPlatformHint(),
          }),
        });

        const verifyData = await parseJsonSafe<{
          verified?: boolean;
          code?: string;
          credentialId?: string;
          email?: string;
          displayName?: string;
          token?: string;
          visitToken?: string;
          error?: string;
        }>(verifyRes);

        if ((verifyRes.status === 404 && verifyData?.code === 'NO_CREDENTIAL') || verifyData?.code === 'NO_CREDENTIAL') {
          setServerVerifiedRegistered(false);
          return {
            ok: false,
            code: 'NO_CREDENTIAL',
            message: 'Data sidik jari perlu didaftarkan ulang di perangkat ini.',
          };
        }

        if (!verifyRes.ok || !verifyData?.verified || !verifyData.email) {
          return {
            ok: false,
            code: 'ERROR',
            message: verifyData?.error || 'Sidik jari tidak cocok atau gagal diverifikasi.',
          };
        }

        if (typeof verifyData.visitToken === 'string' && verifyData.visitToken) {
          saveClientVisitToken(verifyData.visitToken);
        }

        const updated: LocalBiometricInfo = {
          credentialId: verifyData.credentialId || assertion.id,
          email: verifyData.email,
          displayName: verifyData.displayName || verifyData.email,
          createdAt: currentLocal?.createdAt || new Date().toISOString(),
        };
        saveLocalBiometric(updated);
        setLocalInfo(updated);
        setServerVerifiedRegistered(true);

        return {
          ok: true,
          email: verifyData.email,
          displayName: verifyData.displayName || verifyData.email,
          token: typeof verifyData.token === 'string' ? verifyData.token : undefined,
        };
      } catch (err) {
        const friendly = getFriendlyWebAuthnError(err);
        return {
          ok: false,
          code: friendly.isIframeBlocked ? 'IFRAME_BLOCKED' : 'ERROR',
          message: friendly.message,
        };
      } finally {
        setLoading(false);
      }
    },
    [isNativeAndroid, isSupported]
  );

  const removeBiometric = useCallback(
    async (options?: {
      authToken?: string | null;
      secret?: string | null;
    }): Promise<{ ok: boolean; error?: string }> => {
      const current = readLocalBiometric();
      setLoading(true);
      try {
        let bearer = options?.authToken || '';
        if (!bearer) {
          try {
            bearer =
              localStorage.getItem('sisma_gas_session_token_v1') ||
              sessionStorage.getItem('sisma_gas_session_token_v1') ||
              sessionStorage.getItem('sisma_session_token') ||
              localStorage.getItem('sisma_session_token') ||
              '';
          } catch {
            bearer = '';
          }
        }
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (bearer) {
          headers.Authorization = `Bearer ${bearer}`;
        }

        if (isNativeAndroid || current?.isNative) {
          if (current) {
            const res = await fetch('/api/auth/native-biometric/remove', {
              method: 'POST',
              credentials: 'include',
              headers,
              body: JSON.stringify({
                credentialId: current.credentialId,
                email: current.email,
                ...(options?.secret ? { secret: options.secret } : {}),
              }),
            });
            if (!res.ok && res.status !== 404) {
              const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
              return {
                ok: false,
                error:
                  errJson?.error ||
                  'Gagal menonaktifkan sidik jari di server. Pastikan Anda sudah masuk lalu coba lagi.',
              };
            }
          }
          await clearNativeBiometricSecret();
        } else if (current) {
          const res = await fetch('/api/auth/webauthn/remove', {
            method: 'POST',
            credentials: 'include',
            headers,
            body: JSON.stringify({
              credentialId: current.credentialId,
              email: current.email,
            }),
          });
          if (!res.ok && res.status !== 404) {
            const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
            return {
              ok: false,
              error: errJson?.error || 'Gagal menghapus kredensial biometrik di server.',
            };
          }
        }
        saveLocalBiometric(null);
        setLocalInfo(null);
        setServerVerifiedRegistered(false);
        return { ok: true };
      } catch {
        return {
          ok: false,
          error: 'Koneksi ke server bermasalah. Coba nonaktifkan sidik jari kembali saat online.',
        };
      } finally {
        setLoading(false);
      }
    },
    [isNativeAndroid]
  );

  return {
    isSupported,
    isNativeAndroid,
    isNativePluginMissing,
    hasPlatformAuthenticator,
    isInIframe,
    localInfo,
    isRegisteredOnServer: Boolean(localInfo && serverVerifiedRegistered),
    loading,
    registerBiometric,
    authenticateBiometric,
    removeBiometric,
    refreshServerStatus: () => refreshServerStatus(readLocalBiometric()),
  };
}
