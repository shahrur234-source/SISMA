package org.hijratulfata.sisma;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * Custom Firebase Cloud Messaging receiver for SISMA Android APK.
 * Extends Capacitor's MessagingService so JS listeners continue to work while also
 * displaying high-priority notifications on `sisma_channel`, deduplicating against
 * background polling, and immediately reporting delivery receipts (/api/push/ack)
 * even when the phone screen is off, the app is closed, or the user is logged out.
 */
public class SismaFirebaseMessagingService extends MessagingService {

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        SismaNotificationChecker.registerFcmToken(getApplicationContext(), token);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);

        Context appContext = getApplicationContext();
        Map<String, String> data = remoteMessage.getData();

        String title = data != null ? data.get("title") : null;
        String body = data != null ? data.get("body") : null;
        String url = data != null ? data.get("url") : null;
        String notificationId = data != null ? data.get("notificationId") : null;

        RemoteMessage.Notification notif = remoteMessage.getNotification();
        if ((title == null || title.trim().isEmpty()) && notif != null) {
            title = notif.getTitle();
        }
        if ((body == null || body.trim().isEmpty()) && notif != null) {
            body = notif.getBody();
        }

        String safeTitle = (title != null && !title.trim().isEmpty())
            ? title.trim()
            : "SISMA Hijratulfata";
        String safeBody = body != null ? body.trim() : "";
        String safeUrl = (url != null && url.startsWith("/") && !url.startsWith("//"))
            ? url
            : "/";
        String safeNotifId = notificationId != null ? notificationId.trim() : "";
        String rawTag = data != null ? data.get("tag") : null;
        String safeTag = rawTag != null ? rawTag.trim() : "";
        String pendingTotalStr = data != null ? data.get("pendingTotal") : null;
        String resolvedTag;
        if (!safeTag.isEmpty()) {
            resolvedTag = safeTag;
        } else if (safeNotifId.startsWith("ann-")) {
            resolvedTag = "sisma-ann-" + safeNotifId;
        } else if (safeNotifId.startsWith("rem-")) {
            resolvedTag = "sisma-rem-" + safeNotifId;
        } else {
            resolvedTag = !safeNotifId.isEmpty() ? safeNotifId : null;
        }

        SharedPreferences prefs = appContext.getSharedPreferences(
            SismaNotificationChecker.PREFS_NAME,
            Context.MODE_PRIVATE
        );

        // Deduplicate against background polling so the same alert never fires twice
        if (!safeNotifId.isEmpty()) {
            if (safeNotifId.startsWith("ann-")) {
                String lastAnnId = prefs.getString(SismaNotificationChecker.KEY_LAST_ANN_ID, "");
                String recentAnnIds = prefs.getString(SismaNotificationChecker.KEY_RECENT_ANN_IDS, "");
                if (safeNotifId.equals(lastAnnId) || SismaNotificationChecker.containsPipeToken(recentAnnIds, safeNotifId)) {
                    SismaNotificationChecker.postDeliveryAck(appContext, safeNotifId);
                    return;
                }
                prefs
                    .edit()
                    .putString(SismaNotificationChecker.KEY_LAST_ANN_ID, safeNotifId)
                    .putString(
                        SismaNotificationChecker.KEY_RECENT_ANN_IDS,
                        SismaNotificationChecker.prependPipeToken(recentAnnIds, safeNotifId, 900)
                    )
                    .apply();
            } else if (safeNotifId.startsWith("rem-")) {
                String lastRemId = prefs.getString(SismaNotificationChecker.KEY_LAST_REMINDER_ID, "");
                String recentRemIds = prefs.getString(SismaNotificationChecker.KEY_RECENT_REM_IDS, "");
                if (safeNotifId.equals(lastRemId) || SismaNotificationChecker.containsPipeToken(recentRemIds, safeNotifId)) {
                    SismaNotificationChecker.postDeliveryAck(appContext, safeNotifId);
                    return;
                }
                prefs
                    .edit()
                    .putString(SismaNotificationChecker.KEY_LAST_REMINDER_ID, safeNotifId)
                    .putString(
                        SismaNotificationChecker.KEY_RECENT_REM_IDS,
                        SismaNotificationChecker.prependPipeToken(recentRemIds, safeNotifId, 900)
                    )
                    .apply();
            }
        }

        if (resolvedTag != null && (resolvedTag.startsWith("sisma-qris-") || resolvedTag.startsWith("sisma-ticket-") || resolvedTag.startsWith("sisma-reset-"))) {
            String recentTags = prefs.getString(SismaNotificationChecker.KEY_LAST_ALERT_TAG, "");
            if (recentTags.contains("|" + resolvedTag + "|")) {
                return;
            }
            String nextTags = ("|" + resolvedTag + "|" + recentTags);
            if (nextTags.length() > 600) {
                nextTags = nextTags.substring(0, 600);
            }
            SharedPreferences.Editor ed = prefs
                .edit()
                .putString(SismaNotificationChecker.KEY_LAST_ALERT_TAG, nextTags)
                .putLong(SismaNotificationChecker.KEY_LAST_FCM_ALERT_TS, System.currentTimeMillis());
            String pendingHashStr = data != null ? data.get("pendingHash") : null;
            if (pendingHashStr != null && !pendingHashStr.trim().isEmpty()) {
                String cleanHash = pendingHashStr.trim();
                String recentHashes = prefs.getString(SismaNotificationChecker.KEY_RECENT_PENDING_HASHES, "");
                ed.putString(SismaNotificationChecker.KEY_LAST_PENDING_HASH, cleanHash);
                ed.putString(
                    SismaNotificationChecker.KEY_RECENT_PENDING_HASHES,
                    SismaNotificationChecker.prependPipeToken(recentHashes, cleanHash, 900)
                );
            }
            if (pendingTotalStr != null && !pendingTotalStr.trim().isEmpty()) {
                try {
                    int fcmPending = Integer.parseInt(pendingTotalStr.trim());
                    int prevPending = prefs.getInt(SismaNotificationChecker.KEY_LAST_PENDING, -1);
                    if (fcmPending >= 0) {
                        ed.putInt(SismaNotificationChecker.KEY_LAST_PENDING, Math.max(prevPending, fcmPending));
                    }
                } catch (NumberFormatException ignored) {
                    // ignore invalid number
                }
            }
            ed.apply();
        }

        if (!safeBody.isEmpty() || !safeTitle.isEmpty()) {
            SismaNotificationChecker.postStatusBarNotification(
                appContext,
                safeTitle,
                safeBody,
                safeUrl,
                resolvedTag
            );
        }

        // Report instant delivery confirmation so Admin's status table updates to "Selesai"
        if (!safeNotifId.isEmpty() && (safeNotifId.startsWith("ann-") || safeNotifId.startsWith("rem-"))) {
            SismaNotificationChecker.postDeliveryAck(appContext, safeNotifId);
        }
    }
}
