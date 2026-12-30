# Panduan Migrasi SISMA dari Vercel ke Cloudflare Pages + Node.js (Opsi A — Hybrid)

Arsitektur Hybrid menjaga **frontend cepat & gratis di Cloudflare Pages**, sementara **backend `server.ts`** berjalan selalu aktif di host Node.js (Railway / Render / Fly.io / VPS) sehingga:
- **WebSocket (`/ws/sync`) dan SSE (`/api/sync/stream`) aktif 100% realtime** (tidak terpotong timeout serverless Vercel).
- Semua panggilan `fetch('/api/...')` tetap **same-origin** melalui proxy otomatis **Cloudflare Pages Functions** (`functions/api/[[path]].js`, `functions/ws/[[path]].js`, `functions/SISMA.apk.js`).
- Build Vercel/AI Studio yang ada sekarang tetap tidak rusak selama proses pindah.

---

## Langkah 1: Deploy Backend `server.ts` (Pilih Railway atau Render)

### Pilihan 1 — Railway (`railway.json` sudah siap)
1. Push repositori ini ke GitHub.
2. Buat proyek baru di **railway.app** → **Deploy from GitHub repo** (otomatis mendeteksi `Dockerfile` & `railway.json`).
3. Tambahkan **Volume** dan mount ke `/data` (agar data server tetap aman saat restart/deploy ulang).
4. Isi Environment Variables di Railway:
   - `NODE_ENV=production`
   - `SISMA_DATA_DIR=/data`
   - `SESSION_SECRET=` *(string acak ≥ 32 karakter)*
   - `APP_URL=` *(isi URL Cloudflare Pages setelah Langkah 2)*
   - Opsional sesuai kebutuhan: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `FONNTE_TOKEN`, `GEMINI_API_KEY`
5. Buka tab **Settings → Networking → Generate Domain**, lalu salin URL backend (contoh: `https://sisma-backend.up.railway.app`).

### Pilihan 2 — Render (`render.yaml` sudah siap)
1. Push repositori ke GitHub.
2. Buka **render.com** → **New → Blueprint** → pilih repo ini (otomatis memakai `render.yaml` + disk `/data` + healthcheck `/api/health`).
3. Isi `APP_URL`, `VAPID_*`, `FONNTE_TOKEN`, dan `GEMINI_API_KEY`, lalu salin URL backend Render.

---

## Langkah 2: Deploy Frontend ke Cloudflare Pages

1. Buka **dash.cloudflare.com** → **Workers & Pages → Create → Pages → Connect to Git**.
2. Pilih repositori GitHub SISMA ini.
3. Atur konfigurasi build:
   - **Framework preset**: `Vite`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Di bagian **Settings → Environment Variables (Production & Preview)**, tambahkan:
   - `BACKEND_ORIGIN` = **URL backend dari Langkah 1** (contoh: `https://sisma-backend.up.railway.app`, **tanpa** `/` di akhir)
   - `VITE_FIREBASE_*`: **biarkan kosong** agar otomatis memakai `firebase-applet-config.json` (`gen-lang-client-0718539324` / `ai-studio-sisma-8a847eb1-21fb-44e1-bfe6-e163cc3069ca`).
5. Klik **Save and Deploy**.
6. Setelah aktif, salin URL Cloudflare Pages Anda (contoh: `https://sisma-hijratulfata.pages.dev` atau domain custom), lalu **masukkan juga ke `APP_URL` di Railway/Render** (Langkah 1) dan redeploy backend.

---

## Langkah 3: Daftarkan Domain Cloudflare di Firebase Auth

1. Buka **Firebase Console** → proyek `gen-lang-client-0718539324` → **Authentication → Settings → Authorized domains**.
2. Klik **Add domain** dan tambahkan domain Cloudflare Pages Anda (mis. `sisma-hijratulfata.pages.dev` atau domain custom).
   *(Tanpa langkah ini, tombol **Masuk dengan Google** akan ditolak.)*

---

## Langkah 4: Cek Berfungsi Penuh

- Buka `https://<domain-cloudflare>/api/health` → harus merespons JSON status sehat dari backend Node.js.
- Uji **Masuk dengan Google**, ubah data dari **Pengurus**, pastikan langsung berubah realtime di **Administrator** dan **Anggota**.

---

## Langkah 5: Arahkan Android APK & Desktop `.exe` ke Domain Baru

Setelah domain Cloudflare Pages siap dan teruji, kirimkan URL domain barunya agar saya perbarui sekaligus di:
- `capacitor.config.json` & `android/app/src/main/assets/capacitor.config.json`
- `MainActivity.java` & `SismaNotificationChecker.java`
- `desktop/main.cjs` & `public/offline.html` & `desktop/assets/offline.html`
- `src/utils/ktaPayload.ts` & `src/App.tsx`
- Workflow GitHub Actions `build-apk.yml` & `build-desktop.yml`

Setelah itu jalankan ulang workflow build APK & Desktop di GitHub Actions.
