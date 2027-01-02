package org.hijratulfata.sisma;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.Executor;

@CapacitorPlugin(name = "SismaNative")
public class SismaNativePlugin extends Plugin {
    private static final String BIOMETRIC_PREFS_NAME = "sisma_biometric_prefs";
    private static final String KEY_BIO_CRED_ID = "credential_id";
    private static final String KEY_BIO_SECRET = "secret";
    private static final String KEY_BIO_EMAIL = "email";
    private static final String KEY_BIO_DISPLAY_NAME = "display_name";
    private static volatile String pendingAuthCallbackUrl = null;

    public static void setPendingAuthCallbackUrl(String url) {
        pendingAuthCallbackUrl = url;
    }

    public static synchronized String takePendingAuthCallbackUrl() {
        String val = pendingAuthCallbackUrl;
        pendingAuthCallbackUrl = null;
        return val;
    }
    @PluginMethod
    public void getCapabilities(PluginCall call) {
        int resId = getContext()
            .getResources()
            .getIdentifier("google_app_id", "string", getContext().getPackageName());
        JSObject ret = new JSObject();
        ret.put("hasFirebase", resId != 0);
        ret.put("hasNotificationPermission", SismaNotificationChecker.hasNotificationPermission(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void setStatusBarColor(PluginCall call) {
        String hex = call.getString("color", "#0F74C7");
        if (hex == null || hex.trim().isEmpty()) {
            call.resolve();
            return;
        }
        try {
            int parsed = Color.parseColor(hex.trim());
            if (getActivity() instanceof MainActivity) {
                ((MainActivity) getActivity()).updateStatusBarColor(parsed);
            }
        } catch (IllegalArgumentException ignored) {
            // Abaikan format warna tidak valid
        }
        call.resolve();
    }

    @PluginMethod
    public void getSafeAreaTop(PluginCall call) {
        int topDp = 0;
        if (getActivity() instanceof MainActivity) {
            topDp = ((MainActivity) getActivity()).getLastTopInsetDp();
        }
        JSObject ret = new JSObject();
        ret.put("topDp", Math.max(0, topDp));
        call.resolve(ret);
    }

    @PluginMethod
    public void showNotification(PluginCall call) {
        String title = call.getString("title", "SISMA Hijratulfata");
        String body = call.getString("body", "");
        String url = call.getString("url", "/");
        String annId = call.getString("announcementId", "");
        String remId = call.getString("reminderId", "");
        String tag = call.getString("tag", "");

        if ((annId != null && !annId.isEmpty()) || (remId != null && !remId.isEmpty())) {
            SharedPreferences prefs = getContext().getSharedPreferences(
                SismaNotificationChecker.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            SharedPreferences.Editor editor = prefs.edit();
            if (annId != null && !annId.isEmpty()) {
                editor.putString(SismaNotificationChecker.KEY_LAST_ANN_ID, annId);
            }
            if (remId != null && !remId.isEmpty()) {
                editor.putString(SismaNotificationChecker.KEY_LAST_REMINDER_ID, remId);
            }
            editor.apply();
        }

        String resolvedTag = (tag != null && !tag.trim().isEmpty())
            ? tag.trim()
            : (annId != null && !annId.isEmpty())
                ? "sisma-ann-" + annId
                : (remId != null && !remId.isEmpty())
                    ? "sisma-rem-" + remId
                    : null;

        SismaNotificationChecker.postStatusBarNotification(getContext(), title, body, url, resolvedTag);
        call.resolve();
    }

    @PluginMethod
    public void syncSessionState(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(
            SismaNotificationChecker.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        SharedPreferences.Editor editor = prefs.edit();

        if (call.hasOption("isManager")) {
            editor.putBoolean(SismaNotificationChecker.KEY_IS_MANAGER, Boolean.TRUE.equals(call.getBoolean("isManager", false)));
        }
        String lastAnnId = call.getString("lastAnnId", null);
        if (lastAnnId != null && !lastAnnId.isEmpty()) {
            editor.putString(SismaNotificationChecker.KEY_LAST_ANN_ID, lastAnnId);
        }
        String lastReminderId = call.getString("lastReminderId", null);
        if (lastReminderId != null && !lastReminderId.isEmpty()) {
            editor.putString(SismaNotificationChecker.KEY_LAST_REMINDER_ID, lastReminderId);
        }
        if (call.hasOption("userEmail")) {
            String userEmail = call.getString("userEmail", "");
            if (userEmail != null && !userEmail.trim().isEmpty()) {
                editor.putString(SismaNotificationChecker.KEY_USER_EMAIL, userEmail.trim());
            }
        }
        if (call.hasOption("userName")) {
            String userName = call.getString("userName", "");
            if (userName != null && !userName.trim().isEmpty()) {
                editor.putString(SismaNotificationChecker.KEY_USER_NAME, userName.trim());
            }
        }
        if (call.hasOption("pendingTotal")) {
            Integer pending = call.getInt("pendingTotal");
            if (pending != null && pending >= 0) {
                int currentNotified = prefs.getInt(SismaNotificationChecker.KEY_LAST_PENDING_NOTIFIED, -1);
                if (pending >= currentNotified) {
                    editor.putInt(SismaNotificationChecker.KEY_LAST_PENDING, pending);
                }
            }
        }
        if (call.hasOption("gasWebAppUrl")) {
            String gasUrl = call.getString("gasWebAppUrl", "");
            if (gasUrl != null && gasUrl.trim().startsWith("https://script.google.com/")) {
                editor.putString(SismaNotificationChecker.KEY_GAS_WEBAPP_URL, gasUrl.trim());
            }
        }
        editor.apply();

        final String savedFcmToken = prefs.getString(SismaNotificationChecker.KEY_FCM_TOKEN, "");
        if (savedFcmToken != null && !savedFcmToken.isEmpty() && (call.hasOption("userEmail") || call.hasOption("userName") || call.hasOption("gasWebAppUrl"))) {
            final Context appContext = getContext().getApplicationContext();
            Thread syncTokenThread = new Thread(() -> SismaNotificationChecker.registerFcmToken(appContext, savedFcmToken));
            syncTokenThread.setDaemon(true);
            syncTokenThread.start();
        }

        SismaNotificationChecker.ensureChannels(getContext());
        SismaNotificationService.startIfPermitted(getContext());
        call.resolve();
    }

    @PluginMethod
    public void getSyncState(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(
            SismaNotificationChecker.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        JSObject ret = new JSObject();
        ret.put("lastAnnId", prefs.getString(SismaNotificationChecker.KEY_LAST_ANN_ID, ""));
        ret.put("lastReminderId", prefs.getString(SismaNotificationChecker.KEY_LAST_REMINDER_ID, ""));
        ret.put("lastPending", prefs.getInt(SismaNotificationChecker.KEY_LAST_PENDING, -1));
        call.resolve(ret);
    }

    @PluginMethod
    public void ensureBackgroundService(PluginCall call) {
        SismaNotificationChecker.ensureChannels(getContext());
        SismaNotificationService.startIfPermitted(getContext());
        JSObject ret = new JSObject();
        ret.put("started", SismaNotificationChecker.hasNotificationPermission(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void clearWebCache(PluginCall call) {
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().clearCache(true);
                }
            } catch (Exception ignored) {
                // Abaikan jika WebView belum siap
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void openExternalBrowser(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || (!url.startsWith("https://") && !url.startsWith("http://"))) {
            call.reject("URL tidak valid");
            return;
        }
        Uri targetUri = Uri.parse(url);
        Context ctx = getActivity() != null ? getActivity() : getContext();
        if (ctx == null) {
            call.reject("Context tidak tersedia");
            return;
        }
        try {
            Intent chromeIntent = new Intent(Intent.ACTION_VIEW, targetUri);
            chromeIntent.addCategory(Intent.CATEGORY_BROWSABLE);
            chromeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            chromeIntent.setPackage("com.android.chrome");
            if (chromeIntent.resolveActivity(ctx.getPackageManager()) != null) {
                ctx.startActivity(chromeIntent);
                JSObject ret = new JSObject();
                ret.put("opened", true);
                call.resolve(ret);
                return;
            }
        } catch (Exception ignored) {
            // Fallback ke browser bawaan sistem
        }
        try {
            Intent fallbackIntent = new Intent(Intent.ACTION_VIEW, targetUri);
            fallbackIntent.addCategory(Intent.CATEGORY_BROWSABLE);
            fallbackIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(fallbackIntent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception err) {
            call.reject("Tidak ada browser eksternal yang tersedia", err);
        }
    }

    @PluginMethod
    public void consumePendingAuthCallback(PluginCall call) {
        String pending = takePendingAuthCallbackUrl();
        JSObject ret = new JSObject();
        ret.put("url", pending != null ? pending : "");
        call.resolve(ret);
    }

    @PluginMethod
    public void openBiometricSettings(PluginCall call) {
        Context ctx = getActivity() != null ? getActivity() : getContext();
        if (ctx == null) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            call.resolve(ret);
            return;
        }

        boolean opened = false;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                Intent enrollIntent = new Intent(Settings.ACTION_BIOMETRIC_ENROLL);
                enrollIntent.putExtra(
                    Settings.EXTRA_BIOMETRIC_AUTHENTICATORS_ALLOWED,
                    BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.BIOMETRIC_WEAK
                );
                enrollIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (enrollIntent.resolveActivity(ctx.getPackageManager()) != null) {
                    ctx.startActivity(enrollIntent);
                    opened = true;
                }
            } catch (Exception ignored) {
                // Fallback ke Pengaturan Keamanan
            }
        }

        if (!opened) {
            try {
                Intent securityIntent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
                securityIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (securityIntent.resolveActivity(ctx.getPackageManager()) != null) {
                    ctx.startActivity(securityIntent);
                    opened = true;
                }
            } catch (Exception ignored) {
                // Fallback ke Pengaturan Utama
            }
        }

        if (!opened) {
            try {
                Intent settingsIntent = new Intent(Settings.ACTION_SETTINGS);
                settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(settingsIntent);
                opened = true;
            } catch (Exception ignored) {
                opened = false;
            }
        }

        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    private int getAllowedBiometricAuthenticators() {
        return BiometricManager.Authenticators.BIOMETRIC_STRONG
            | BiometricManager.Authenticators.BIOMETRIC_WEAK;
    }

    private JSObject buildBiometricStatusObject(Context ctx) {
        JSObject ret = new JSObject();
        SharedPreferences prefs = ctx.getSharedPreferences(BIOMETRIC_PREFS_NAME, Context.MODE_PRIVATE);
        boolean hasStoredSecret = !prefs.getString(KEY_BIO_CRED_ID, "").isEmpty()
            && !prefs.getString(KEY_BIO_SECRET, "").isEmpty()
            && !prefs.getString(KEY_BIO_EMAIL, "").isEmpty();
        ret.put("hasStoredCredential", hasStoredSecret);
        ret.put("credentialId", hasStoredSecret ? prefs.getString(KEY_BIO_CRED_ID, "") : "");
        ret.put("email", hasStoredSecret ? prefs.getString(KEY_BIO_EMAIL, "") : "");
        ret.put("displayName", hasStoredSecret ? prefs.getString(KEY_BIO_DISPLAY_NAME, "") : "");

        try {
            BiometricManager bm = BiometricManager.from(ctx);
            int canAuth = bm.canAuthenticate(getAllowedBiometricAuthenticators());
            if (canAuth == BiometricManager.BIOMETRIC_SUCCESS) {
                ret.put("available", true);
                ret.put("enrolled", true);
                ret.put("code", "READY");
            } else if (canAuth == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) {
                ret.put("available", true);
                ret.put("enrolled", false);
                ret.put("code", "NONE_ENROLLED");
            } else {
                ret.put("available", false);
                ret.put("enrolled", false);
                ret.put("code", "UNAVAILABLE");
            }
        } catch (Exception err) {
            ret.put("available", false);
            ret.put("enrolled", false);
            ret.put("code", "UNAVAILABLE");
        }
        return ret;
    }

    @PluginMethod
    public void getBiometricStatus(PluginCall call) {
        Context ctx = getActivity() != null ? getActivity() : getContext();
        if (ctx == null) {
            JSObject ret = new JSObject();
            ret.put("available", false);
            ret.put("enrolled", false);
            ret.put("hasStoredCredential", false);
            ret.put("code", "UNAVAILABLE");
            call.resolve(ret);
            return;
        }
        call.resolve(buildBiometricStatusObject(ctx));
    }

    private void showNativeBiometricPrompt(PluginCall call, boolean includeStoredSecret) {
        if (!(getActivity() instanceof FragmentActivity)) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("code", "UNAVAILABLE");
            ret.put("message", "Layar biometrik tidak tersedia.");
            call.resolve(ret);
            return;
        }

        final FragmentActivity activity = (FragmentActivity) getActivity();
        JSObject status = buildBiometricStatusObject(activity);
        String statusCode = status.getString("code", "UNAVAILABLE");

        if ("NONE_ENROLLED".equals(statusCode)) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("code", "NONE_ENROLLED");
            ret.put("message", "Sidik jari belum didaftarkan di HP Anda. Buka Pengaturan HP untuk mendaftarkan sidik jari terlebih dahulu.");
            call.resolve(ret);
            return;
        }

        if (!"READY".equals(statusCode)) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("code", "UNAVAILABLE");
            ret.put("message", "Sensor sidik jari tidak tersedia atau sedang tidak aktif di perangkat ini.");
            call.resolve(ret);
            return;
        }

        SharedPreferences prefs = activity.getSharedPreferences(BIOMETRIC_PREFS_NAME, Context.MODE_PRIVATE);
        final String savedCredId = prefs.getString(KEY_BIO_CRED_ID, "");
        final String savedSecret = prefs.getString(KEY_BIO_SECRET, "");
        final String savedEmail = prefs.getString(KEY_BIO_EMAIL, "");
        final String savedDisplayName = prefs.getString(KEY_BIO_DISPLAY_NAME, "");

        if (includeStoredSecret && (savedCredId.isEmpty() || savedSecret.isEmpty() || savedEmail.isEmpty())) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("code", "NO_CREDENTIAL");
            ret.put("message", "Sidik jari belum ditautkan ke akun SISMA pada HP ini.");
            call.resolve(ret);
            return;
        }

        final String title = call.getString("title", "Verifikasi Sidik Jari");
        final String subtitle = call.getString("subtitle", "Tempelkan sidik jari Anda untuk melanjutkan");
        final String negativeText = call.getString("negativeButtonText", "Batal");

        activity.runOnUiThread(() -> {
            try {
                Executor executor = ContextCompat.getMainExecutor(activity);
                BiometricPrompt biometricPrompt = new BiometricPrompt(
                    activity,
                    executor,
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                            super.onAuthenticationSucceeded(result);
                            JSObject ret = new JSObject();
                            ret.put("ok", true);
                            if (includeStoredSecret) {
                                ret.put("credentialId", savedCredId);
                                ret.put("secret", savedSecret);
                                ret.put("email", savedEmail);
                                ret.put("displayName", savedDisplayName);
                            }
                            call.resolve(ret);
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                            super.onAuthenticationError(errorCode, errString);
                            JSObject ret = new JSObject();
                            ret.put("ok", false);
                            if (errorCode == BiometricPrompt.ERROR_NO_BIOMETRICS) {
                                ret.put("code", "NONE_ENROLLED");
                                ret.put("message", "Sidik jari belum didaftarkan di HP Anda.");
                            } else if (errorCode == BiometricPrompt.ERROR_USER_CANCELED
                                || errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON
                                || errorCode == BiometricPrompt.ERROR_CANCELED) {
                                ret.put("code", "CANCELED");
                                ret.put("message", "Verifikasi sidik jari dibatalkan.");
                            } else if (errorCode == BiometricPrompt.ERROR_LOCKOUT
                                || errorCode == BiometricPrompt.ERROR_LOCKOUT_PERMANENT) {
                                ret.put("code", "LOCKOUT");
                                ret.put("message", "Sensor sidik jari terkunci sementara karena terlalu banyak percobaan. Buka kunci layar lalu coba lagi.");
                            } else {
                                ret.put("code", "ERROR");
                                ret.put("message", errString.toString());
                            }
                            call.resolve(ret);
                        }
                    }
                );

                BiometricPrompt.PromptInfo promptInfo = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setSubtitle(subtitle)
                    .setNegativeButtonText(negativeText)
                    .setAllowedAuthenticators(getAllowedBiometricAuthenticators())
                    .build();

                biometricPrompt.authenticate(promptInfo);
            } catch (Exception err) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("code", "ERROR");
                ret.put("message", "Gagal membuka sensor sidik jari: " + (err.getMessage() != null ? err.getMessage() : "Kesalahan tidak diketahui"));
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void authenticateBiometric(PluginCall call) {
        showNativeBiometricPrompt(call, false);
    }

    @PluginMethod
    public void authenticateAndReadBiometricSecret(PluginCall call) {
        showNativeBiometricPrompt(call, true);
    }

    @PluginMethod
    public void saveBiometricSecret(PluginCall call) {
        String credentialId = call.getString("credentialId", "");
        String secret = call.getString("secret", "");
        String email = call.getString("email", "");
        String displayName = call.getString("displayName", "");
        if (credentialId == null || credentialId.trim().isEmpty()
            || secret == null || secret.trim().isEmpty()
            || email == null || email.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("saved", false);
            call.resolve(ret);
            return;
        }
        Context ctx = getActivity() != null ? getActivity() : getContext();
        if (ctx == null) {
            JSObject ret = new JSObject();
            ret.put("saved", false);
            call.resolve(ret);
            return;
        }
        SharedPreferences prefs = ctx.getSharedPreferences(BIOMETRIC_PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_BIO_CRED_ID, credentialId.trim())
            .putString(KEY_BIO_SECRET, secret.trim())
            .putString(KEY_BIO_EMAIL, email.trim().toLowerCase())
            .putString(KEY_BIO_DISPLAY_NAME, displayName != null && !displayName.trim().isEmpty() ? displayName.trim() : email.trim())
            .apply();
        JSObject ret = new JSObject();
        ret.put("saved", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearBiometricSecret(PluginCall call) {
        Context ctx = getActivity() != null ? getActivity() : getContext();
        if (ctx != null) {
            SharedPreferences prefs = ctx.getSharedPreferences(BIOMETRIC_PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().clear().apply();
        }
        JSObject ret = new JSObject();
        ret.put("cleared", true);
        call.resolve(ret);
    }

    @SuppressWarnings("deprecation")
    @PluginMethod
    public void getAppInfo(PluginCall call) {
        Context ctx = getActivity() != null ? getActivity() : getContext();
        JSObject ret = new JSObject();
        if (ctx == null) {
            ret.put("versionCode", 0);
            ret.put("versionName", "");
            ret.put("packageName", "");
            call.resolve(ret);
            return;
        }
        try {
            PackageInfo pInfo = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            int code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? (int) pInfo.getLongVersionCode()
                : pInfo.versionCode;
            ret.put("versionCode", code);
            ret.put("versionName", pInfo.versionName != null ? pInfo.versionName : "");
            ret.put("packageName", ctx.getPackageName());
        } catch (Exception err) {
            ret.put("versionCode", 0);
            ret.put("versionName", "");
            ret.put("packageName", ctx.getPackageName());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        String rawUrl = call.getString("url", "");
        if (rawUrl == null || !rawUrl.trim().startsWith("https://")) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("message", "Tautan pembaruan APK tidak valid (harus HTTPS).");
            call.resolve(ret);
            return;
        }
        final String targetUrl = rawUrl.trim();
        final Context ctx = getActivity() != null ? getActivity() : getContext();
        if (ctx == null) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("message", "Konteks aplikasi tidak tersedia.");
            call.resolve(ret);
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && !ctx.getPackageManager().canRequestPackageInstalls()) {
            try {
                Intent permIntent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(permIntent);
            } catch (Exception ignored) {
                // ignore if settings screen unavailable
            }
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("needsInstallPermission", true);
            ret.put("message", "Aktifkan izin 'Instal aplikasi tidak dikenal' untuk SISMA, lalu kembali dan ketuk Perbarui lagi.");
            call.resolve(ret);
            return;
        }

        final Context appCtx = ctx.getApplicationContext();
        Thread dlThread = new Thread(() -> {
            HttpURLConnection conn = null;
            InputStream in = null;
            FileOutputStream out = null;
            try {
                String currentUrl = targetUrl;
                int status = 0;
                for (int hop = 0; hop < 6; hop++) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "SISMA-Android-Updater/1.0");
                    status = conn.getResponseCode();
                    if (status == HttpURLConnection.HTTP_MOVED_PERM
                        || status == HttpURLConnection.HTTP_MOVED_TEMP
                        || status == HttpURLConnection.HTTP_SEE_OTHER
                        || status == 307
                        || status == 308) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.trim().isEmpty()) {
                            throw new Exception("Redirect URL kosong");
                        }
                        currentUrl = new URL(url, location.trim()).toString();
                        if (!currentUrl.startsWith("https://")) {
                            throw new Exception("Tautan redirect tidak aman");
                        }
                        continue;
                    }
                    break;
                }
                if (conn == null || status < 200 || status >= 300) {
                    throw new Exception("Gagal mengunduh file pembaruan (HTTP " + status + ").");
                }

                long totalBytes = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    ? conn.getContentLengthLong()
                    : conn.getContentLength();

                File updatesDir = new File(appCtx.getCacheDir(), "updates");
                if (!updatesDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    updatesDir.mkdirs();
                }
                File apkFile = new File(updatesDir, "SISMA-update.apk");
                if (apkFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    apkFile.delete();
                }

                in = new BufferedInputStream(conn.getInputStream());
                out = new FileOutputStream(apkFile);
                byte[] buffer = new byte[16384];
                long downloaded = 0L;
                int lastPercent = -1;
                int read;
                while ((read = in.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                    downloaded += read;
                    if (totalBytes > 0) {
                        int percent = (int) Math.min(100, (downloaded * 100L) / totalBytes);
                        if (percent >= lastPercent + 2 || percent == 100) {
                            lastPercent = percent;
                            JSObject progress = new JSObject();
                            progress.put("percent", percent);
                            progress.put("downloadedBytes", downloaded);
                            progress.put("totalBytes", totalBytes);
                            notifyListeners("apkDownloadProgress", progress);
                        }
                    }
                }
                out.flush();
                out.close();
                out = null;
                in.close();
                in = null;

                // Validate APK/ZIP magic header (PK\x03\x04) so HTML pages are never sent to installer
                byte[] header = new byte[4];
                try (FileInputStream checkIn = new FileInputStream(apkFile)) {
                    int hRead = checkIn.read(header);
                    if (hRead < 4
                        || header[0] != 0x50
                        || header[1] != 0x4B
                        || header[2] != 0x03
                        || header[3] != 0x04) {
                        throw new Exception("File yang diunduh bukan paket APK yang valid.");
                    }
                }

                Uri apkUri = FileProvider.getUriForFile(
                    appCtx,
                    appCtx.getPackageName() + ".fileprovider",
                    apkFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                appCtx.startActivity(installIntent);

                JSObject ret = new JSObject();
                ret.put("started", true);
                ret.put("installedPromptShown", true);
                call.resolve(ret);
            } catch (Exception err) {
                JSObject ret = new JSObject();
                ret.put("started", false);
                ret.put("message", err.getMessage() != null ? err.getMessage() : "Gagal mengunduh pembaruan APK.");
                call.resolve(ret);
            } finally {
                try {
                    if (in != null) in.close();
                } catch (Exception ignored) {}
                try {
                    if (out != null) out.close();
                } catch (Exception ignored) {}
                if (conn != null) conn.disconnect();
            }
        });
        dlThread.setDaemon(true);
        dlThread.start();
    }

    @PluginMethod
    public void printPage(PluginCall call) {
        final String rawJobName = call.getString("jobName", "Laporan-SISMA");
        final String jobName = (rawJobName == null || rawJobName.trim().isEmpty())
            ? "Laporan-SISMA"
            : rawJobName.trim().replaceAll("[^a-zA-Z0-9._\\- ]+", "_");
        if (getActivity() == null || getBridge() == null || getBridge().getWebView() == null) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("message", "WebView tidak tersedia untuk mencetak.");
            call.resolve(ret);
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager printManager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                WebView webView = getBridge().getWebView();
                if (printManager == null || webView == null) {
                    JSObject ret = new JSObject();
                    ret.put("started", false);
                    ret.put("message", "Layanan cetak Android tidak tersedia.");
                    call.resolve(ret);
                    return;
                }
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(jobName);
                PrintAttributes attributes = new PrintAttributes.Builder()
                    .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                    .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                    .build();
                printManager.print(jobName, adapter, attributes);
                JSObject ret = new JSObject();
                ret.put("started", true);
                call.resolve(ret);
            } catch (Exception err) {
                JSObject ret = new JSObject();
                ret.put("started", false);
                ret.put("message", err.getMessage() != null ? err.getMessage() : "Gagal membuka dialog cetak.");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void saveBase64File(PluginCall call) {
        final String rawBase64 = call.getString("base64", "");
        final String rawFilename = call.getString("filename", "dokumen-sisma");
        final String rawMime = call.getString("mimeType", "application/octet-stream");

        if (rawBase64 == null || rawBase64.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("saved", false);
            ret.put("message", "Data file kosong.");
            call.resolve(ret);
            return;
        }

        final String safeName = (rawFilename == null || rawFilename.trim().isEmpty())
            ? "dokumen-sisma"
            : rawFilename.trim().replaceAll("[^a-zA-Z0-9._\\-]+", "_");
        final String mimeType = (rawMime == null || rawMime.trim().isEmpty())
            ? "application/octet-stream"
            : rawMime.trim();

        final Context appCtx = getContext().getApplicationContext();
        Thread saveThread = new Thread(() -> {
            OutputStream out = null;
            try {
                String cleanB64 = rawBase64.trim();
                int commaIdx = cleanB64.indexOf(',');
                if (cleanB64.startsWith("data:") && commaIdx > 0) {
                    cleanB64 = cleanB64.substring(commaIdx + 1);
                }
                byte[] bytes = Base64.decode(cleanB64, Base64.DEFAULT);
                if (bytes == null || bytes.length == 0) {
                    throw new Exception("Gagal mengurai isi file.");
                }

                String savedLocation;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = appCtx.getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        throw new Exception("Tidak dapat membuat file di folder Download.");
                    }
                    out = resolver.openOutputStream(uri);
                    if (out == null) {
                        throw new Exception("Tidak dapat membuka aliran penulisan file.");
                    }
                    out.write(bytes);
                    out.flush();
                    savedLocation = "Download/" + safeName;
                } else {
                    File downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    if (!downloadsDir.exists() && !downloadsDir.mkdirs()) {
                        downloadsDir = appCtx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    }
                    if (downloadsDir == null) {
                        throw new Exception("Folder penyimpanan tidak tersedia.");
                    }
                    File target = new File(downloadsDir, safeName);
                    out = new FileOutputStream(target);
                    out.write(bytes);
                    out.flush();
                    savedLocation = target.getName();
                }

                if (getActivity() != null) {
                    final String toastMsg = "Tersimpan di " + savedLocation;
                    getActivity().runOnUiThread(() ->
                        Toast.makeText(getActivity(), toastMsg, Toast.LENGTH_LONG).show()
                    );
                }

                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("filename", safeName);
                ret.put("location", savedLocation);
                call.resolve(ret);
            } catch (Exception err) {
                JSObject ret = new JSObject();
                ret.put("saved", false);
                ret.put("message", err.getMessage() != null ? err.getMessage() : "Gagal menyimpan file ke Download.");
                call.resolve(ret);
            } finally {
                try {
                    if (out != null) out.close();
                } catch (Exception ignored) {}
            }
        });
        saveThread.setDaemon(true);
        saveThread.start();
    }
}
