# Panduan Build Aplikasi Desktop SISMA (Windows `.exe`)

Aplikasi desktop SISMA dibungkus menggunakan **Electron** di dalam folder `desktop/` sehingga tidak mengganggu build Web, Vercel, maupun Android APK (Capacitor).

Aplikasi desktop ini terhubung langsung ke server produksi `https://sisma.shahrur234.workers.dev`, mendukung:
- Jendela desktop mandiri dengan ikon resmi SISMA (Start Menu & Desktop shortcut)
- Login dengan Google (popup OAuth berfungsi di dalam aplikasi)
- Tautan eksternal (WhatsApp, Instagram, TikTok, email) otomatis terbuka di browser bawaan laptop
- Cetak dokumen (`Ctrl+P`), muat ulang (`Ctrl+R` / `F5`), zoom, layar penuh (`F11`)
- Halaman offline otomatis saat laptop sedang tidak terhubung ke internet

---

## Cara 1: Build Otomatis lewat GitHub Actions (Paling Mudah)

1. Push/sync proyek ini ke repositori GitHub Anda.
2. Buka tab **Actions** di GitHub → pilih workflow **Build SISMA Desktop (Windows EXE)**.
3. Klik **Run workflow** (atau otomatis berjalan setiap ada perubahan di folder `desktop/`).
4. Setelah selesai (~2–3 menit), unduh langsung file instalasinya dari halaman **Releases**:
   - `SISMA-Setup.exe` — Installer Windows resmi (membuat ikon di Desktop & Start Menu)
   - `SISMA-Portable.exe` — Bisa langsung dijalankan tanpa instal

---

## Cara 2: Build Sendiri di Laptop Windows

Pastikan sudah terpasang **Node.js 20 atau 22**, lalu jalankan perintah berikut di PowerShell/CMD:

```bash
cd desktop
npm install
npm run dist:win
```

Hasil file `.exe` akan muncul di folder `desktop/release/`:
- `SISMA-Setup.exe`
- `SISMA-Portable.exe`

*(Untuk macOS gunakan `npm run dist:mac`, untuk Linux gunakan `npm run dist:linux`.)*

---

## Catatan Penting Saat Menginstal di Windows

- Karena installer belum ditandatangani dengan sertifikat EV Code Signing berbayar, Windows Defender SmartScreen dapat menampilkan peringatan **"Windows protected your PC"**. Klik **More info** → **Run anyway** untuk melanjutkan instalasi.
- Data dan akun di aplikasi desktop tersinkron penuh dengan Vercel & Android APK karena memakai database Firebase cloud yang sama.
