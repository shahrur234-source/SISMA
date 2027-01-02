import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import {
  GoogleAuthProvider,
  type UserCredential,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import { verifyRegisteredGoogleAccountInFirestore } from '../utils/firestoreSync';
import { apiFetch, getDirectGasWebAppUrl } from '../utils/sheetsApi';

export const MOBILE_GOOGLE_STORAGE_KEY = 'sisma_mobile_google_result_v1';
export const MOBILE_GOOGLE_BC_NAME = 'sisma_mobile_google_auth';

export interface ActiveMobileGoogleSession {
  sessionId: string;
  readSecret: string;
  startToken: string;
  handoffUrl: string;
  mode: 'apk' | 'pwa';
  openedInBrowser: boolean;
  expiresAt: number;
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

interface MobileGoogleHandoffModalProps {
  session: ActiveMobileGoogleSession | null;
  statusMessage?: string;
  errorMessage?: string;
  submittingCode?: boolean;
  onReopenBrowser?: () => void;
  onSubmitManualPacket: (packet: string) => Promise<void>;
  onCancel: () => void;
}

export const MobileGoogleHandoffModal: React.FC<MobileGoogleHandoffModalProps> = ({
  session,
  statusMessage,
  errorMessage,
  submittingCode = false,
  onReopenBrowser,
  onSubmitManualPacket,
  onCancel,
}) => {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [manualPacket, setManualPacket] = useState('');
  const [localInputError, setLocalInputError] = useState('');

  if (!session) return null;

  const handleCopyUrl = async () => {
    const ok = await copyTextSafe(session.handoffUrl);
    if (ok) {
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2500);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualPacket.trim();
    if (!cleaned || submittingCode) return;
    setLocalInputError('');

    if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
      setLocalInputError(
        'Itu adalah tautan halaman login. Tekan "Salin Tautan Chrome", buka di browser Chrome, selesaikan login Google, lalu tempel Kode Login yang muncul di Chrome.'
      );
      return;
    }

    let extractedPacket = cleaned;
    if (cleaned.startsWith('org.hijratulfata.sisma://')) {
      try {
        const parsed = new URL(cleaned);
        extractedPacket = parsed.searchParams.get('packet')?.trim() || cleaned;
      } catch {
        // keep cleaned
      }
    }

    await onSubmitManualPacket(extractedPacket);
  };

  const displayError = localInputError || errorMessage;
  const isLegacyApkWithoutNativeBrowser = session.mode === 'apk' && !session.openedInBrowser;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Masuk dengan Google (HP)"
      className="fixed inset-0 z-[120] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-[#1277C9] to-[#1E84D8] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 shrink-0" />
            <div>
              <h3 className="text-sm font-bold leading-tight">Masuk dengan Google (HP)</h3>
              <p className="text-[11px] text-sky-100">
                Verifikasi aman melalui browser Chrome
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-lg hover:bg-white/15 transition-colors"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3 p-3 rounded-xl bg-sky-50 border border-sky-200/80 text-sky-900">
            <Loader2 className="w-5 h-5 text-[#1277C9] animate-spin shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed">
              <p className="font-semibold text-slate-900">
                {session.openedInBrowser
                  ? 'Selesaikan login Google di browser Chrome yang baru dibuka.'
                  : isLegacyApkWithoutNativeBrowser
                    ? 'Versi APK di HP Anda belum membuka Chrome secara otomatis.'
                    : 'Buka tautan login berikut di browser Chrome HP Anda.'}
              </p>
              <p className="text-slate-600 mt-1">
                {statusMessage ||
                  (session.openedInBrowser
                    ? 'Setelah selesai di Chrome, Anda akan otomatis diarahkan kembali ke aplikasi SISMA.'
                    : isLegacyApkWithoutNativeBrowser
                      ? 'Tekan "Salin Tautan Chrome" di bawah, buka tautan tersebut di Chrome, login Google, lalu kembali ke aplikasi ini (atau pasang APK terbaru agar otomatis 1-klik).'
                      : 'Tekan tombol "Buka Browser" di bawah untuk membuka halaman login Google di Chrome, lalu kembali ke aplikasi setelah berhasil.')}
              </p>
            </div>
          </div>

          {displayError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              {displayError}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {session.mode === 'pwa' ? (
              <a
                href={session.handoffUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-w-[140px] py-2.5 px-3 rounded-xl bg-[#1277C9] hover:bg-[#0E62A8] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{session.openedInBrowser ? 'Buka Ulang Chrome' : 'Buka Browser'}</span>
              </a>
            ) : session.openedInBrowser && onReopenBrowser ? (
              <button
                type="button"
                onClick={onReopenBrowser}
                className="flex-1 min-w-[140px] py-2.5 px-3 rounded-xl bg-[#1277C9] hover:bg-[#0E62A8] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka Ulang Chrome</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => void handleCopyUrl()}
              className={`flex-1 min-w-[140px] py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                isLegacyApkWithoutNativeBrowser
                  ? 'bg-[#1277C9] hover:bg-[#0E62A8] text-white'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <ClipboardCopy className="w-3.5 h-3.5" />
              <span>{copiedUrl ? 'Tautan Disalin! Buka di Chrome' : 'Salin Tautan Chrome'}</span>
            </button>
          </div>

          <form
            onSubmit={(e) => void handleManualSubmit(e)}
            className="pt-3 border-t border-slate-100 space-y-2"
          >
            <label className="block text-[11px] font-semibold text-slate-600">
              Jika tidak kembali otomatis, tempel Kode Login dari Chrome:
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualPacket}
                onChange={(e) => {
                  setManualPacket(e.target.value);
                  if (localInputError) setLocalInputError('');
                }}
                placeholder="Tempel Kode Login Google..."
                className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#1277C9]/30 focus:border-[#1277C9]"
              />
              <button
                type="submit"
                disabled={!manualPacket.trim() || submittingCode}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors"
              >
                {submittingCode ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <KeyRound className="w-3.5 h-3.5" />
                )}
                <span>Masuk</span>
              </button>
            </div>
          </form>

          <button
            type="button"
            onClick={onCancel}
            className="w-full py-2 text-xs font-medium text-slate-500 hover:text-slate-700"
          >
            Batal dan kembali ke form login
          </button>
        </div>
      </div>
    </div>
  );
};

interface MobileGoogleChromeBridgeViewProps {
  sessionId: string;
  mode: 'apk' | 'pwa';
}

const MOBILE_GOOGLE_REDIRECT_SID_KEY = 'sisma_mobile_google_redirect_sid_v1';

export const MobileGoogleChromeBridgeView: React.FC<MobileGoogleChromeBridgeViewProps> = ({
  sessionId,
  mode,
}) => {
  const [phase, setPhase] = useState<'checking' | 'ready' | 'verifying' | 'returning' | 'error'>(
    'checking'
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [suggestRedirect, setSuggestRedirect] = useState(false);
  const [showManualReturn, setShowManualReturn] = useState(false);
  const [completedInfo, setCompletedInfo] = useState<{
    email: string;
    packet: string;
    deepLinkUrl: string;
  } | null>(null);
  const bootstrappedRef = useRef(false);
  const completingRef = useRef(false);

  const finalizeGoogleCredential = useCallback(
    async (cred: UserCredential) => {
      if (completingRef.current) return;
      completingRef.current = true;
      setPhase('verifying');
      setErrorMsg('');
      setSuggestRedirect(false);
      setShowManualReturn(false);

      try {
        const user = cred.user;
        if (!user || !user.email) {
          setErrorMsg('Akun Google tidak memiliki alamat email yang valid.');
          setPhase('error');
          return;
        }

        const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
        const firebaseIdToken = await user.getIdToken();
        const googleIdToken = oauthCred?.idToken || '';
        const googleAccessToken = oauthCred?.accessToken || '';

        if (!googleIdToken && !googleAccessToken) {
          await signOut(auth).catch(() => {});
          setErrorMsg('Token autentikasi Google tidak dikembalikan oleh browser. Silakan coba lagi.');
          setPhase('error');
          return;
        }

        if (!getDirectGasWebAppUrl()) {
          const [fsCheck, serverVerifyRes] = await Promise.all([
            verifyRegisteredGoogleAccountInFirestore(user),
            apiFetch('/api/auth/google-verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ firebaseIdToken }),
            })
              .then(async (r) => ({
                ok: r.ok,
                data: (await r.json().catch(() => ({}))) as {
                  registered?: boolean;
                  mustReregister?: boolean;
                  hasServerAuthority?: boolean;
                },
              }))
              .catch(() => ({
                ok: false,
                data: {} as {
                  registered?: boolean;
                  mustReregister?: boolean;
                  hasServerAuthority?: boolean;
                },
              })),
          ]);

          const serverSaysReset =
            serverVerifyRes.ok && serverVerifyRes.data.mustReregister === true;
          const serverRegistered =
            serverVerifyRes.ok && serverVerifyRes.data.registered === true;
          const allowedToLogin = (fsCheck.registered || serverRegistered) && !serverSaysReset;

          if (!allowedToLogin) {
            await signOut(auth).catch(() => {});
            setErrorMsg(
              serverSaysReset
                ? `Password akun (${user.email}) telah direset oleh Pengurus. Silakan Register ulang dengan Email Aktif sebelum Masuk dengan Google.`
                : `Akun Google (${user.email}) belum pernah terdaftar. Silakan tekan Register di aplikasi SISMA dan isi Email Aktif Anda terlebih dahulu.`
            );
            setPhase('error');
            return;
          }
        }

        const res = await apiFetch('/api/auth/mobile-google/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId,
            firebaseIdToken,
            ...(googleIdToken ? { googleIdToken } : {}),
            ...(googleAccessToken ? { googleAccessToken } : {}),
          }),
        });
        const rawText = await res.text();
        let json: {
          ok?: boolean;
          sealedPacket?: string;
          email?: string;
          error?: string;
        } = {};
        let parsedAsJson = false;
        try {
          json = JSON.parse(rawText || '{}');
          parsedAsJson = true;
        } catch {
          parsedAsJson = false;
        }
        if (!res.ok || !json.ok || !json.sealedPacket) {
          await signOut(auth).catch(() => {});
          const fallbackDetail = !parsedAsJson
            ? `Respons server bukan JSON (HTTP ${res.status}). Pastikan VITE_GAS_WEBAPP_URL aktif dan Code.gs sudah di-deploy ulang.`
            : res.ok && json.ok && !json.sealedPacket
              ? 'Server tidak mengembalikan paket login Google (sealedPacket kosong).'
              : `Gagal menyelesaikan autentikasi Google di server (HTTP ${res.status}).`;
          setErrorMsg(json.error || fallbackDetail);
          setPhase('error');
          return;
        }

        try {
          sessionStorage.removeItem(MOBILE_GOOGLE_REDIRECT_SID_KEY);
        } catch {
          // ignore storage errors
        }

        const packet = json.sealedPacket;
        const email = json.email || user.email;
        const deepLinkUrl = `org.hijratulfata.sisma://auth?sid=${encodeURIComponent(
          sessionId
        )}&packet=${encodeURIComponent(packet)}`;

        void signOut(auth).catch(() => {});

        if (mode === 'pwa') {
          try {
            localStorage.setItem(
              MOBILE_GOOGLE_STORAGE_KEY,
              JSON.stringify({ sid: sessionId, packet, email, ts: Date.now() })
            );
          } catch {
            // ignore storage errors
          }
          try {
            if (typeof BroadcastChannel !== 'undefined') {
              const bc = new BroadcastChannel(MOBILE_GOOGLE_BC_NAME);
              bc.postMessage({ sid: sessionId, packet, email });
              bc.close();
            }
          } catch {
            // ignore BroadcastChannel errors
          }
        }

        setCompletedInfo({ email, packet, deepLinkUrl });
        setPhase('returning');

        if (mode === 'apk') {
          window.location.replace(deepLinkUrl);
          window.setTimeout(() => {
            setShowManualReturn(true);
          }, 2200);
        } else {
          try {
            window.close();
          } catch {
            // ignore if browser blocks window.close
          }
          window.setTimeout(() => {
            if (!window.closed) {
              window.location.replace('/');
            }
          }, 120);
        }
      } catch {
        setErrorMsg('Gagal memverifikasi akun Google. Silakan coba lagi.');
        setPhase('error');
      } finally {
        completingRef.current = false;
      }
    },
    [mode, sessionId]
  );

  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;

    let cancelled = false;

    const checkExistingRedirectOrReady = async () => {
      try {
        const redirectResult = await getRedirectResult(auth);
        if (cancelled) return;
        if (redirectResult?.user) {
          await finalizeGoogleCredential(redirectResult);
          return;
        }
      } catch (err) {
        if (cancelled) return;
        const code = (err as { code?: string })?.code || '';
        try {
          sessionStorage.removeItem(MOBILE_GOOGLE_REDIRECT_SID_KEY);
        } catch {
          // ignore
        }
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          setErrorMsg('Login Google dibatalkan. Tekan tombol di bawah untuk memilih akun Google kembali.');
        } else {
          setErrorMsg('Sesi pengalihan Google gagal diterima. Tekan "Pilih Akun Google" di bawah untuk masuk langsung.');
        }
        setPhase('error');
        return;
      }

      let returnedFromRedirect = false;
      try {
        returnedFromRedirect =
          sessionStorage.getItem(MOBILE_GOOGLE_REDIRECT_SID_KEY) === sessionId;
        if (returnedFromRedirect) {
          sessionStorage.removeItem(MOBILE_GOOGLE_REDIRECT_SID_KEY);
        }
      } catch {
        returnedFromRedirect = false;
      }

      if (returnedFromRedirect) {
        setErrorMsg(
          'Mode pengalihan diblokir pengaturan cookie browser. Gunakan tombol "Pilih Akun Google" di bawah untuk masuk langsung.'
        );
        setPhase('error');
        return;
      }

      // Langsung tampilkan tombol akun Google (popup lewat ketukan pengguna) agar tidak gagal
      // oleh pembatasan third-party cookie / storage partitioning pada signInWithRedirect.
      setPhase('ready');
    };

    void checkExistingRedirectOrReady();

    return () => {
      cancelled = true;
    };
  }, [finalizeGoogleCredential, sessionId]);

  const handleSignInWithPopup = async () => {
    setPhase('verifying');
    setErrorMsg('');
    setSuggestRedirect(false);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await finalizeGoogleCredential(cred);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Login Google dibatalkan. Tekan tombol di bawah untuk mencoba lagi.');
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg(
          'Popup diblokir browser. Izinkan popup untuk situs ini atau gunakan mode pengalihan di bawah.'
        );
        setSuggestRedirect(true);
      } else {
        setErrorMsg(
          'Gagal menghubungkan akun Google. Pastikan membuka halaman ini lewat Google Chrome.'
        );
        setSuggestRedirect(true);
      }
      setPhase('error');
    }
  };

  const handleFallbackRedirect = async () => {
    setPhase('checking');
    setErrorMsg('');
    setSuggestRedirect(false);
    try {
      sessionStorage.setItem(MOBILE_GOOGLE_REDIRECT_SID_KEY, sessionId);
    } catch {
      // ignore
    }
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch {
      try {
        sessionStorage.removeItem(MOBILE_GOOGLE_REDIRECT_SID_KEY);
      } catch {
        // ignore
      }
      setErrorMsg(
        'Tidak dapat membuka halaman akun Google lewat pengalihan. Gunakan tombol "Pilih Akun Google".'
      );
      setPhase('error');
    }
  };

  if (phase === 'ready' || phase === 'error') {
    const isError = phase === 'error';
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-2xl bg-white shadow-lg border border-slate-200 p-6 space-y-4 text-center">
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900">
              {isError ? 'Verifikasi Google Belum Selesai' : 'Verifikasi Akun Google'}
            </p>
            {!isError && (
              <p className="text-xs text-slate-500">
                Tekan tombol di bawah untuk memilih akun Google Anda dan kembali ke SISMA.
              </p>
            )}
          </div>
          {isError && errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium leading-relaxed">
              {errorMsg}
            </div>
          )}
          <button
            type="button"
            onClick={() => void handleSignInWithPopup()}
            className="w-full py-3 px-4 rounded-xl bg-[#1277C9] hover:bg-[#0E62A8] text-white text-sm font-bold transition-colors cursor-pointer"
          >
            Pilih Akun Google
          </button>
          <button
            type="button"
            onClick={() => void handleFallbackRedirect()}
            className={`w-full py-2 text-xs font-medium transition-colors cursor-pointer ${
              suggestRedirect
                ? 'text-[#1277C9] hover:text-[#0E62A8] underline underline-offset-2'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {suggestRedirect
              ? 'Coba masuk lewat mode pengalihan (redirect)'
              : 'Popup diblokir? Coba mode pengalihan'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white flex flex-col items-center justify-center p-6 text-center">
      {phase === 'returning' && showManualReturn && completedInfo ? (
        <div className="w-full max-w-sm space-y-4">
          <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 mx-auto flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">Verifikasi berhasil</p>
            <p className="text-xs text-slate-500 mt-1">{completedInfo.email}</p>
          </div>
          {mode === 'apk' ? (
            <a
              href={completedInfo.deepLinkUrl}
              className="w-full py-3 px-4 rounded-xl bg-[#1277C9] hover:bg-[#0E62A8] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Masuk ke Aplikasi SISMA</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => {
                try {
                  window.close();
                } catch {
                  // ignore
                }
                window.setTimeout(() => {
                  if (!window.closed) {
                    window.location.replace('/');
                  }
                }, 50);
              }}
              className="w-full py-3 px-4 rounded-xl bg-[#1277C9] hover:bg-[#0E62A8] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Masuk ke Aplikasi SISMA</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-7 h-7 text-[#1277C9] animate-spin" />
          <p className="text-xs font-medium text-slate-500">
            {phase === 'verifying'
              ? 'Memverifikasi akun Google...'
              : phase === 'returning'
                ? 'Masuk ke aplikasi SISMA...'
                : 'Membuka pilihan akun Google...'}
          </p>
        </div>
      )}
    </div>
  );
};
