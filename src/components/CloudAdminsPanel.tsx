import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  RESOLVED_FIREBASE_TARGET,
} from '../firebase';
import {
  checkFirebaseAdminAccess,
  deleteFirestoreAdminRole,
  FirestoreAdminRoleRecord,
  FirestoreUserDirectoryEntry,
  listFirestoreUsersForAdmin,
  subscribeFirestoreAdmins,
  upsertFirestoreAdminRole,
} from '../utils/firestoreSync';

interface CloudAdminsPanelProps {
  defaultPosition?: string;
}

export const CloudAdminsPanel: React.FC<CloudAdminsPanelProps> = () => {
  const [fbUser, setFbUser] = useState<User | null>(auth.currentUser);
  const [fbIsAdmin, setFbIsAdmin] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [admins, setAdmins] = useState<FirestoreAdminRoleRecord[]>([]);
  const [usersDir, setUsersDir] = useState<FirestoreUserDirectoryEntry[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  const [uidInput, setUidInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [roleInput, setRoleInput] = useState<'pengurus' | 'administrator'>('pengurus');
  const [positionInput, setPositionInput] = useState('Pengurus Majlis');
  const [saving, setSaving] = useState(false);
  const [deletingUid, setDeletingUid] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFbUser(user);
      if (!user) {
        setFbIsAdmin(false);
        setAdmins([]);
        setCheckingAuth(false);
        return;
      }
      setCheckingAuth(true);
      void checkFirebaseAdminAccess(user)
        .then((ok) => setFbIsAdmin(ok))
        .catch(() => setFbIsAdmin(false))
        .finally(() => setCheckingAuth(false));
    });
    return () => unsub();
  }, []);

  const loadUsersDirectory = useCallback(async () => {
    if (!fbUser || !fbIsAdmin) return;
    setLoadingUsers(true);
    try {
      const list = await listFirestoreUsersForAdmin();
      setUsersDir(list);
    } catch {
      setNotice({
        type: 'error',
        text: 'Gagal memuat daftar akun Google yang pernah login.',
      });
    } finally {
      setLoadingUsers(false);
    }
  }, [fbUser, fbIsAdmin]);

  useEffect(() => {
    if (!fbUser || !fbIsAdmin) return;
    const unsub = subscribeFirestoreAdmins(
      (items) => setAdmins(items),
      (msg) => setNotice({ type: 'error', text: msg })
    );
    void loadUsersDirectory();
    return () => unsub();
  }, [fbUser, fbIsAdmin, loadUsersDirectory]);

  const registeredUidSet = useMemo(() => new Set(admins.map((a) => a.uid)), [admins]);

  const availableUsers = useMemo(
    () =>
      usersDir.filter(
        (u) =>
          u.email.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL &&
          !registeredUidSet.has(u.uid)
      ),
    [usersDir, registeredUidSet]
  );

  const handlePickUser = (entry: FirestoreUserDirectoryEntry) => {
    setUidInput(entry.uid);
    setEmailInput(entry.email);
    setRoleInput('pengurus');
    setPositionInput('Pengurus Majlis');
    setNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setSaving(true);
    try {
      await upsertFirestoreAdminRole({
        uid: uidInput,
        email: emailInput,
        role: roleInput,
        position: positionInput,
      });
      setNotice({
        type: 'success',
        text: `Akses Admin Cloud untuk ${emailInput.trim().toLowerCase()} berhasil disimpan. Sinkronisasi realtime Firestore aktif untuk akun tersebut.`,
      });
      setUidInput('');
      setEmailInput('');
      setRoleInput('pengurus');
      setPositionInput('Pengurus Majlis');
    } catch (err) {
      setNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan akses Admin Cloud. Periksa izin akun Google Anda.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: FirestoreAdminRoleRecord) => {
    setNotice(null);
    setDeletingUid(item.uid);
    try {
      await deleteFirestoreAdminRole(item.uid);
      setNotice({
        type: 'success',
        text: `Akses Admin Cloud untuk ${item.email} telah dicabut.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mencabut akses Admin Cloud.',
      });
    } finally {
      setDeletingUid(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Status Sumber Database Aktif */}
      <div
        className={`rounded-xl border p-4 text-xs space-y-1.5 ${
          RESOLVED_FIREBASE_TARGET.matchesDefaultConfig
            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
            : 'bg-amber-50 border-amber-300 text-amber-900'
        }`}
      >
        <div className="flex items-center gap-2 font-bold">
          <Cloud className="w-4 h-4 shrink-0" />
          <span>Koneksi Database Cloud Aktif</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 font-mono text-[11px] opacity-90 pt-0.5">
          <div className="truncate">
            <span className="font-sans font-semibold">Project:</span>{' '}
            {RESOLVED_FIREBASE_TARGET.projectId}
          </div>
          <div className="truncate">
            <span className="font-sans font-semibold">Database:</span>{' '}
            {RESOLVED_FIREBASE_TARGET.databaseId}
          </div>
        </div>
        <p className="text-[11px] opacity-85 pt-0.5">
          Sumber konfigurasi:{' '}
          <strong>
            {RESOLVED_FIREBASE_TARGET.source === 'env'
              ? 'Environment Variable (Vercel)'
              : 'firebase-applet-config.json (Bawaan)'}
          </strong>
          .
          {!RESOLVED_FIREBASE_TARGET.matchesDefaultConfig &&
            ` Perhatian: nilai ini berbeda dari bawaan (${RESOLVED_FIREBASE_TARGET.defaultProjectId} / ${RESOLVED_FIREBASE_TARGET.defaultDatabaseId}), sehingga data Vercel dan APK bisa terpisah.`}
        </p>
      </div>

      {checkingAuth ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#1277c9]" />
          <span>Memeriksa sesi Google Admin...</span>
        </div>
      ) : !fbUser || !fbIsAdmin ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-2.5 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Login Google Admin diperlukan</p>
            <p className="leading-relaxed">
              Untuk menambah atau mencabut akun Google pengurus di koleksi{' '}
              <span className="font-mono">admins</span> Firestore, masuk terlebih dahulu
              menggunakan tombol <strong>Masuk dengan Google</strong> dengan akun Admin Utama (
              <span className="font-mono">{BOOTSTRAPPED_ADMIN_EMAIL}</span>) atau akun yang sudah
              terdaftar sebagai Admin Cloud.
            </p>
          </div>
        </div>
      ) : (
        <>
          {notice && (
            <div
              role="status"
              className={`rounded-xl border p-3 text-xs flex items-start gap-2 ${
                notice.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {notice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{notice.text}</span>
            </div>
          )}

          {/* Pilih cepat dari akun Google yang sudah pernah login */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-[#1e293b]">
                Akun Google Pengurus (Siap Ditambahkan)
              </h4>
              <button
                type="button"
                onClick={() => void loadUsersDirectory()}
                disabled={loadingUsers}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1277c9] hover:text-[#0b528c] cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingUsers ? 'animate-spin' : ''}`} />
                <span>Muat Ulang</span>
              </button>
            </div>
            {availableUsers.length === 0 ? (
              <p className="text-[11.5px] text-slate-500 leading-relaxed">
                Belum ada akun Google baru yang tercatat. Minta pengurus login 1x menggunakan{' '}
                <strong>Masuk dengan Google</strong>, atau masukkan UID &amp; email secara manual di
                bawah.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-100 max-h-48 overflow-y-auto">
                {availableUsers.map((entry) => (
                  <button
                    key={entry.uid}
                    type="button"
                    onClick={() => handlePickUser(entry)}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left hover:bg-blue-50/60 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 truncate">
                        {entry.displayName}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">{entry.email}</p>
                    </div>
                    <span className="shrink-0 text-[11px] font-semibold text-[#1277c9]">
                      Pilih
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Form Tambah / Perbarui Admin Cloud */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-[#1e293b]">
              <UserPlus className="w-4 h-4 text-[#1277c9]" />
              <span>Tambahkan / Perbarui Admin Cloud</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  UID Firebase
                </label>
                <input
                  type="text"
                  required
                  value={uidInput}
                  onChange={(e) => setUidInput(e.target.value)}
                  placeholder="Otomatis terisi saat pilih akun"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:outline-none focus:border-[#1277c9]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Email Google
                </label>
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="nama@gmail.com"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:border-[#1277c9]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Peran Cloud
                </label>
                <select
                  value={roleInput}
                  onChange={(e) =>
                    setRoleInput(
                      e.target.value === 'administrator' ? 'administrator' : 'pengurus'
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#1277c9]"
                >
                  <option value="pengurus">Pengurus</option>
                  <option value="administrator">Administrator</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Jabatan
                </label>
                <input
                  type="text"
                  required
                  value={positionInput}
                  onChange={(e) => setPositionInput(e.target.value)}
                  placeholder="Mis. Sekretaris / Bendahara"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:border-[#1277c9]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-[#1277c9] hover:bg-[#0b528c] text-white text-xs font-semibold px-4 py-2.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              <span>{saving ? 'Menyimpan...' : 'Berikan Akses Realtime Firestore'}</span>
            </button>
          </form>

          {/* Daftar Admin Cloud Aktif */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70">
              <h4 className="text-xs font-bold text-[#1e293b]">
                Daftar Admin Cloud Aktif ({admins.length + 1})
              </h4>
            </div>
            <div className="divide-y divide-slate-100">
              {/* Bootstrapped Admin (permanent) */}
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 truncate">
                    {BOOTSTRAPPED_ADMIN_EMAIL}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Admin Utama (Tetap · aturan keamanan Firestore)
                  </p>
                </div>
                <span className="shrink-0 px-2 py-0.5 rounded-md bg-blue-50 text-[#0e62a8] text-[10.5px] font-semibold">
                  Utama
                </span>
              </div>

              {admins.map((item) => (
                <div
                  key={item.uid}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 truncate">
                      {item.email}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {item.position} ·{' '}
                      {item.role === 'administrator' ? 'Administrator' : 'Pengurus'} ·{' '}
                      <span className="font-mono">{item.uid.slice(0, 10)}…</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item)}
                    disabled={deletingUid === item.uid}
                    aria-label={`Cabut akses ${item.email}`}
                    className="shrink-0 p-2 rounded-lg text-red-600 hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {deletingUid === item.uid ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
