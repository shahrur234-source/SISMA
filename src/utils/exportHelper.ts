import {
  isNativeAndroidApp,
  nativePrintPage,
  nativeSaveBase64File,
} from './nativePushHelper';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error('Gagal mengonversi file.'));
        return;
      }
      resolve(result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsDataURL(blob);
  });
}

function browserDownloadUrl(url: string, filename: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Triggers native Android PrintManager (with "Save as PDF") inside the APK,
 * or standard window.print() in web browsers.
 */
export async function triggerPrintDocument(
  jobName = 'Laporan-SISMA'
): Promise<{ ok: boolean; message?: string }> {
  if (isNativeAndroidApp()) {
    const res = await nativePrintPage(jobName);
    if (res.started) {
      return { ok: true };
    }
    if (!res.pluginMissing) {
      return {
        ok: false,
        message:
          res.message ||
          'Gagal membuka dialog cetak PDF. Perbarui APK ke versi terbaru atau buka lewat browser Chrome.',
      };
    }
  }
  try {
    window.print();
    return { ok: true };
  } catch {
    return {
      ok: false,
      message: 'Fitur cetak/PDF tidak tersedia di perangkat ini.',
    };
  }
}

/**
 * Saves a Blob directly to the Downloads folder inside the Android APK via MediaStore,
 * or uses a standard browser download link on desktop/mobile web.
 */
export async function triggerDownloadBlob(
  blob: Blob,
  filename: string
): Promise<{ ok: boolean; message?: string }> {
  if (isNativeAndroidApp()) {
    try {
      const base64 = await blobToBase64(blob);
      const res = await nativeSaveBase64File({
        base64,
        filename,
        mimeType: blob.type || 'application/octet-stream',
      });
      if (res.saved) {
        return { ok: true, message: `Tersimpan di ${res.location || 'Download'}` };
      }
      if (!res.pluginMissing) {
        return {
          ok: false,
          message: res.message || 'Gagal menyimpan file ke folder Download.',
        };
      }
    } catch (err: unknown) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal menyiapkan file unduhan.',
      };
    }
  }

  const url = URL.createObjectURL(blob);
  browserDownloadUrl(url, filename);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { ok: true };
}

/**
 * Saves a data URL (e.g., PNG letter export) natively in the Android APK
 * or downloads it via anchor element in web browsers.
 */
export async function triggerDownloadDataUrl(
  dataUrl: string,
  filename: string,
  mimeType = 'image/png'
): Promise<{ ok: boolean; message?: string }> {
  if (isNativeAndroidApp()) {
    const res = await nativeSaveBase64File({
      base64: dataUrl,
      filename,
      mimeType,
    });
    if (res.saved) {
      return { ok: true, message: `Tersimpan di ${res.location || 'Download'}` };
    }
    if (!res.pluginMissing) {
      return {
        ok: false,
        message: res.message || 'Gagal menyimpan gambar ke folder Download.',
      };
    }
  }

  browserDownloadUrl(dataUrl, filename);
  return { ok: true };
}
