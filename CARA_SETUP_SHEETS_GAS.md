# Panduan Setup Arsitektur Biaya Nol SISMA
**(Cloudflare Workers + Google Sheets Apps Script + FCM v1)**

Arsitektur ini menjalankan SISMA **tanpa Railway, tanpa Render, tanpa database berbayar, dan tanpa Firestore**:
- **Frontend & API Proxy:** Cloudflare Workers (`https://sisma.shahrur234.workers.dev`)
- **Database & Backend API:** Google Sheets melalui Google Apps Script Web App (`google-apps-script/Code.gs`)
- **Notifikasi Latar Belakang:** Firebase Cloud Messaging (FCM v1 HTTP API, prioritas tinggi *data-only* sehingga suara kustom `sisma_notif` pada channel Android `sisma_channel` tetap aktif)

---

## Langkah 1: Buat Google Sheets & Pasang Apps Script

1. Buka [sheets.new](https://sheets.new) dan beri nama misalnya **`SISMA_DATABASE`**.
2. Klik menu **Ekstensi → Apps Script**.
3. Hapus seluruh kode bawaan di `Code.gs`, lalu salin seluruh isi file **`google-apps-script/Code.gs`** dari repositori ini dan tempelkan ke sana. Simpan (**Ctrl + S**).
4. (Opsional) Di **Setelan Proyek** (ikon gerigi), centang **Tampilkan file manifes "appsscript.json" di editor**, lalu samakan isinya dengan **`google-apps-script/appsscript.json`**.
5. Di toolbar atas editor Apps Script, pilih fungsi **`setupSismaSheets`** lalu klik **Jalankan (Run)**.
6. Izinkan akses saat popup otorisasi Google muncul. Setelah selesai, semua tab otomatis terbuat:
   - `Anggota` *(memuat kolom **`fcm_token`**, `fcm_platform`, `fcm_updated_at`)*
   - `Kegiatan`, `Aset`, `TamuHadir`, `ArisanMeta`, `ArisanPeserta`, `ArisanKeuangan`
   - `Sekretaris`, `BendaharaUtama`, `BendaharaKegiatan`, `PembayaranQRIS`, `TiketBantuan`, `ResetPassword`
   - `Qosidah`, `SKPengurus`, `DokumenLPJK`, `FileChunks`, `AuditLog`, `AccessLog`
   - `Pengumuman`, `Pengingat`, `FcmPerangkat`, `AdminCloud`, `AkunTerdaftar`, `Sesi`, `OtpReset`, `MobileGoogleSesi`, `Biometrik`, `ProfilMajlis`, `Config`

---

## Langkah 2: Aktifkan FCM v1 & OTP WhatsApp (Script Properties)

1. Buka **Firebase Console** → proyek **`gen-lang-client-0718539324`** → **Project Settings → Service accounts**.
2. Klik **Generate new private key** → unduh file JSON. *(Simpan file ini dengan aman, jangan unggah ke GitHub!)*
3. Kembali ke **Apps Script → Setelan Proyek → Properti Skrip (Script Properties)** → klik **Tambahkan properti skrip**, lalu isi:
   - `ADMIN_EMAIL` = `shahrur234@gmail.com`
   - `ADMIN_PASSCODE` = *(opsional)* kata sandi login manual username `admin` selain Google Login
   - `FCM_PROJECT_ID` = nilai `project_id` dari JSON (contoh: `gen-lang-client-0718539324`)
   - `FCM_CLIENT_EMAIL` = nilai `client_email` dari JSON
   - `FCM_PRIVATE_KEY` = nilai `private_key` dari JSON *(salin utuh dari `-----BEGIN PRIVATE KEY-----` sampai `-----END PRIVATE KEY-----\n`)*
   - `FONNTE_TOKEN` = *(opsional, untuk OTP WhatsApp Lupa Password)* token API dari [fonnte.com](https://fonnte.com) — atau isi `WHATSAPP_API_URL` (+ `WHATSAPP_API_TOKEN` jika diperlukan) bila memakai gateway WhatsApp lain

> Jika ada akun Google pengurus lain yang perlu hak admin/pengurus, tambahkan lewat menu **Pengaturan → Admin Cloud** (atau langsung isi di tab **`AdminCloud`** di Spreadsheet).

---

## Langkah 3: Deploy Web App Google Apps Script

1. Di editor Apps Script, klik **Deploy → Deployment baru (New deployment)**.
2. Pilih jenis: **Aplikasi web (Web app)**.
3. Atur:
   - **Jalankan sebagai (Execute as):** `Saya (Me)`
   - **Yang memiliki akses (Who has access):** `Siapa saja (Anyone)`
4. Klik **Deploy**, lalu salin **URL Aplikasi web** yang berakhiran `/exec` (contoh: `https://script.google.com/macros/s/AKfycb.../exec`).

---

## Langkah 4: Hubungkan Cloudflare Workers Static Assets (`sisma.shahrur234.workers.dev`)

Frontend SISMA langsung memanggil `import.meta.env.VITE_GAS_WEBAPP_URL` dari sisi client tanpa proxy atau Runtime Variables di Worker.

1. Push perubahan terbaru ke GitHub.
2. Di **Cloudflare Dashboard → Workers & Pages → `sisma` → Settings → Builds → Build variables**, tambahkan atau pastikan variabel berikut terisi:
   - **Variable name:** `VITE_GAS_WEBAPP_URL` *(atau `GAS_WEBAPP_URL` yang sudah ada tetap otomatis dibaca saat build)*
   - **Value:** URL `/exec` dari Langkah 3
3. Klik **Retry build** / deploy ulang di Cloudflare.
4. Pastikan domain `sisma.shahrur234.workers.dev` terdaftar di **Firebase Console → Authentication → Settings → Authorized domains**.

---

## Langkah 5: Verifikasi Berhasil

1. Buka **`https://sisma.shahrur234.workers.dev`** → frontend langsung terhubung ke Google Sheets (cek cepat lewat `<VITE_GAS_WEBAPP_URL>?action=health` di browser → harus mengembalikan JSON `{"ok":true,"backend":"google-sheets-gas",...}`).
2. Masuk dengan Google (`shahrur234@gmail.com`) atau login `admin` (jika `ADMIN_PASSCODE` sudah diisi).
3. Jalankan ulang GitHub Actions **Build SISMA Android APK** agar APK memuat build frontend terbaru.
4. Saat anggota/pengurus membuka aplikasi, token FCM otomatis tersimpan di kolom **`fcm_token`** pada tab **`Anggota`** sekaligus tab **`FcmPerangkat`**, sehingga notifikasi pengumuman/pengingat tetap masuk di latar belakang dengan suara kustom `sisma_notif`.
