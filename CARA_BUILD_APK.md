# Panduan Membangun APK Native SISMA (Capacitor Android)

Proyek ini telah selesai dikonfigurasi penuh dengan **Capacitor Android Native** lengkap dengan:
1. **Suara Notifikasi Kustom SISMA** (`res/raw/sisma_notif.mp3`) terikat langsung pada stream `USAGE_NOTIFICATION` (Volume Notifikasi HP, **bukan** volume media).
2. **Channel Notifikasi Android Prioritas Tinggi** (`NotificationManager.IMPORTANCE_HIGH`), sehingga notifikasi muncul sebagai **pop-up mengambang (heads-up)** di layar HP.
3. **Ikon Status Bar Transparan** (`res/drawable/ic_stat_sisma.png`) sehingga siluet logo SISma tampil bersih dan tidak menjadi kotak putih.
4. **Ikon Aplikasi Resmi SISMA** di home screen launcher Android.
5. **Dukungan izin Android 13+** (`POST_NOTIFICATIONS`) otomatis.

---

## Langkah 1: Persiapan di Laptop
Pastikan di laptop Anda sudah terinstal:
- **Node.js** (versi 20 atau 22)
- **Android Studio** (download gratis dari [developer.android.com/studio](https://developer.android.com/studio))

---

## Langkah 2: Sinkronisasi Proyek (1 Perintah)
Buka terminal di folder proyek ini lalu jalankan:
```bash
npm run cap:sync
```
Perintah ini akan otomatis mengompilasi web React dan menyinkronkan seluruh aset ke dalam folder native `android/`.

---

## Langkah 3: Buka di Android Studio
Jalankan perintah:
```bash
npm run cap:open
```
*Atau buka aplikasi **Android Studio** → pilih **Open** → pilih folder `android` yang ada di dalam proyek ini.*

Tunggu Android Studio selesai melakukan **Gradle Sync** (biasanya 1–3 menit saat pertama kali membuka).

---

## Langkah 4: Bangun File APK (1 Klik)
1. Di menu atas Android Studio, klik **Build** → **Build Bundle(s) / APK(s)** → klik **Build APK(s)**.
2. Tunggu proses kompilasi selesai.
3. Setelah selesai, akan muncul notifikasi pop-up di pojok kanan bawah:
   > *APK(s) generated successfully.*
4. Klik tulisan biru **`locate`** di notifikasi tersebut.
5. Anda akan langsung diarahkan ke file **`app-debug.apk`** (di dalam folder `android/app/build/outputs/apk/debug/`).

---

## Langkah 5: Instal ke HP Android
1. Kirim file `app-debug.apk` ke HP Samsung / Android Anda (bisa lewat WhatsApp, Google Drive, atau kabel data USB).
2. Di HP Anda, ketuk file `app-debug.apk` lalu pilih **Instal**.
3. Buka aplikasi **SISMA**, setujui izin notifikasi saat diminta.
4. Notifikasi SISMA kini akan:
   - Berbunyi **"SISMA"** otomatis meskipun aplikasi ditutup total.
   - Mengikuti **Volume Notifikasi HP** (bukan volume media).
   - Muncul sebagai **pop-up banner mengambang** di layar HP.
   - Menampilkan ikon status bar siluet **SISMA** yang bersih.
