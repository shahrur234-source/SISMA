package org.hijratulfata.sisma;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SismaNative")
public class SismaNativePlugin extends Plugin {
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
                editor.putInt(SismaNotificationChecker.KEY_LAST_PENDING, pending);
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
}
