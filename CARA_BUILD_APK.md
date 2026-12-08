# Panduan Build APK Native SISMA Tanpa Android Studio (GitHub Actions)

Proyek ini sudah dikonfigurasi penuh dengan **Capacitor Android Native** dan tersambung langsung ke server `https://sisma-six.vercel.app`, termasuk:
1. **Suara Notifikasi Kustom SISMA** (`res/raw/sisma_notif.mp3`) terikat ke `USAGE_NOTIFICATION` (mengikuti **Volume Notifikasi HP**, bukan volume media).
2. **Channel Notifikasi Prioritas Tinggi** (`NotificationManager.IMPORTANCE_HIGH`), sehingga notifikasi muncul sebagai **pop-up mengambang (heads-up)** di layar HP.
3. **Ikon Status Bar Transparan** (`res/drawable/ic_stat_sisma.png`) agar logo **SISma** tampil bersih, bukan kotak putih.
4. **Build Otomatis di Cloud (GitHub Actions)** sehingga **tidak perlu menginstal Android Studio** di laptop.

---

## Cara Mendapatkan File `SISMA.apk` (Tanpa Android Studio)

1. **Unggah / Push kode proyek ini ke GitHub** (lewat tombol GitHub di AI Studio atau `git push` seperti biasa).
2. Buka repositori Anda di **GitHub** → klik tab **Actions** di menu atas.
3. Klik workflow **`Build APK Android SISMA`**.
   - Proses build berjalan otomatis setiap kali Anda push ke branch `main`/`master` (sekitar 2–4 menit).
   - Anda juga bisa menjalankannya kapan saja lewat tombol **`Run workflow`**.
4. Setelah statusnya centang hijau (**✓**), gulir ke bagian bawah halaman tersebut pada bagian **Artifacts**.
5. Klik **`SISMA-Android-APK`** untuk mengunduh file ZIP berisi **`SISMA.apk`**.
6. Ekstrak file `SISMA.apk`, kirim ke HP Android Anda (lewat WhatsApp / kabel / Google Drive), lalu instal seperti biasa.

---

## (Opsional) Agar Push Tetap Masuk Saat Aplikasi Ditutup Paksa (FCM)
Secara default, notifikasi lokal native sudah otomatis aktif saat aplikasi berjalan/dibuka di HP dan langsung memakai **Volume Notifikasi**. Jika ingin push tetap membangunkan aplikasi meskipun aplikasi sudah ditutup paksa (*swiped away*):

1. Buka [Firebase Console](https://console.firebase.google.com) → buat proyek gratis → tambahkan aplikasi Android dengan Package Name: **`org.hijratulfata.sisma`**.
2. Unduh file **`google-services.json`** dari Firebase:
   - Buka repositori GitHub Anda → **Settings → Secrets and variables → Actions → New repository secret**.
   - Nama secret: **`GOOGLE_SERVICES_JSON`**, lalu tempel seluruh isi file `google-services.json` ke dalamnya.
3. Agar server Vercel bisa mengirim push FCM ke APK:
   - Di Firebase Console → **Project Settings → Service Accounts → Generate New Private Key** (mengunduh file `.json`).
   - Buka **Vercel Dashboard → Project SISMA → Settings → Environment Variables**.
   - Tambahkan variabel **`FIREBASE_SERVICE_ACCOUNT_JSON`**, tempel seluruh isi file JSON tersebut, lalu redeploy Vercel.
4. Jalankan ulang workflow **`Build APK Android SISMA`** di GitHub Actions dan instal `SISMA.apk` terbaru.
