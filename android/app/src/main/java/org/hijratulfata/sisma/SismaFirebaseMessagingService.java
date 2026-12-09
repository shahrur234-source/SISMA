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

        // Deduplicate against background polling so the same alert never fires twice
        if (!safeNotifId.isEmpty()) {
            SharedPreferences prefs = appContext.getSharedPreferences(
                SismaNotificationChecker.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            if (safeNotifId.startsWith("ann-")) {
                String lastAnnId = prefs.getString(SismaNotificationChecker.KEY_LAST_ANN_ID, "");
                if (safeNotifId.equals(lastAnnId)) {
                    SismaNotificationChecker.postDeliveryAck(appContext, safeNotifId);
                    return;
                }
                prefs.edit().putString(SismaNotificationChecker.KEY_LAST_ANN_ID, safeNotifId).apply();
            } else if (safeNotifId.startsWith("rem-")) {
                String lastRemId = prefs.getString(SismaNotificationChecker.KEY_LAST_REMINDER_ID, "");
                if (safeNotifId.equals(lastRemId)) {
                    SismaNotificationChecker.postDeliveryAck(appContext, safeNotifId);
                    return;
                }
                prefs.edit().putString(SismaNotificationChecker.KEY_LAST_REMINDER_ID, safeNotifId).apply();
            }
        }

        if (!safeBody.isEmpty() || !safeTitle.isEmpty()) {
            SismaNotificationChecker.postStatusBarNotification(
                appContext,
                safeTitle,
                safeBody,
                safeUrl
            );
        }

        // Report instant delivery confirmation so Admin's status table updates to "Selesai"
        if (!safeNotifId.isEmpty()) {
            SismaNotificationChecker.postDeliveryAck(appContext, safeNotifId);
        }
    }
}
