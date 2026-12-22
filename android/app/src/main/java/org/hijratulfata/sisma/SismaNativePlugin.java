package org.hijratulfata.sisma;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SismaNative")
public class SismaNativePlugin extends Plugin {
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
        editor.apply();

        final String savedFcmToken = prefs.getString(SismaNotificationChecker.KEY_FCM_TOKEN, "");
        if (savedFcmToken != null && !savedFcmToken.isEmpty() && (call.hasOption("userEmail") || call.hasOption("userName"))) {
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
}
