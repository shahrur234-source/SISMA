# Panduan Build & Link Download Langsung `SISMA.apk` (Tanpa Android Studio)

Proyek ini sudah dikonfigurasi penuh dengan **Capacitor Android Native**, tersambung langsung ke server `https://sisma.shahrur234.workers.dev`, mendukung **pembaruan fitur otomatis (OTA)** tanpa perlu instal ulang APK, serta menyediakan **link download langsung berupa file `.apk` (bukan `.zip`)**:

1. **Suara Notifikasi Kustom SISMA** (`res/raw/sisma_notif.mp3`) terikat ke `USAGE_NOTIFICATION` (**Volume Notifikasi HP**).
2. **Notifikasi Latar Belakang & Status Bar** melalui layanan background native (`SismaNotificationService`) + ikon transparan SISMA (`ic_stat_sisma`).
3. **Update Fitur Otomatis** lewat `/version.json` sehingga fitur baru di Vercel otomatis muncul di APK tanpa instal ulang.
4. **Build Cloud & Link APK Langsung via GitHub Releases** (file `SISMA.apk`, bukan `.zip`).

---

## Cara Mendapatkan Link Download Langsung File `SISMA.apk` (Bukan ZIP)

1. **Push kode proyek ini ke GitHub** (`main` atau `master`).
2. Buka repositori Anda di **GitHub** → masuk ke tab **Actions** → tunggu workflow **`Build APK Android SISMA`** selesai (**✓**).
3. Di bagian ringkasan workflow tersebut (atau di menu kanan halaman utama repositori bagian **Releases**), tersedia link download langsung berupa file **`.apk`** (bukan ZIP):
   ```text
   https://github.com/USERNAME_GITHUB/NAMA_REPO/releases/latest/download/SISMA.apk
   ```
   > **Tips:** Pastikan repositori GitHub Anda bersifat **Public** agar siapa pun yang mengklik link tersebut langsung mengunduh file `SISMA.apk` tanpa perlu login GitHub.
4. **(Opsional)** Tempelkan link di atas pada menu **Pengaturan Admin SISMA → Link Download Aplikasi Android (SISMA.apk)** agar jamaah cukup membuka **`https://sisma.shahrur234.workers.dev/SISMA.apk`** untuk mengunduh langsung file `SISMA.apk`.

---

## (Opsional) Agar Push Tetap Masuk Saat Aplikasi Ditutup Paksa (FCM)
1. Buka [Firebase Console](https://console.firebase.google.com) → buat proyek gratis → tambahkan aplikasi Android dengan Package Name: **`org.hijratulfata.sisma`**.
2. Unduh `google-services.json`, lalu simpan isinya ke **GitHub Secrets** dengan nama **`GOOGLE_SERVICES_JSON`**.
3. Di Firebase Console → **Project Settings → Service Accounts → Generate New Private Key**, simpan isi file JSON-nya ke **Vercel Environment Variables** dengan nama **`FIREBASE_SERVICE_ACCOUNT_JSON`**, lalu redeploy Vercel.
4. Jalankan ulang workflow **`Build APK Android SISMA`** di GitHub Actions.
