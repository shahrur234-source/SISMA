package org.hijratulfata.sisma;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

public final class SismaNotificationChecker {
    public static final String NOTIFICATION_CHANNEL_ID = "sisma_channel";
    public static final String BG_CHANNEL_ID = "sisma_bg_service";
    public static final String BG_QUIET_CHANNEL_ID = "sisma_bg_service_quiet";
    public static final String PREFS_NAME = "sisma_native_prefs";
    public static final String KEY_LAST_ANN_ID = "last_notified_ann_id";
    public static final String KEY_LAST_ANN_TS = "last_notified_ann_ts";
    public static final String KEY_LAST_REMINDER_ID = "last_notified_reminder_id";
    public static final String KEY_LAST_ALERT_TAG = "last_notified_alert_tag";
    public static final String KEY_LAST_FCM_ALERT_TS = "last_fcm_alert_ts";
    public static final String KEY_USER_EMAIL = "user_email";
    public static final String KEY_USER_NAME = "user_name";
    public static final String KEY_IS_MANAGER = "is_manager";
    public static final String KEY_LAST_PENDING = "last_pending_total";
    static final String KEY_LAST_PENDING_NOTIFIED = "last_notified_pending_total";
    private static final String KEY_LAST_PENDING_NOTIFIED_TS = "last_notified_pending_ts";
    static final String KEY_LAST_PENDING_HASH = "last_pending_hash";
    static final String KEY_RECENT_PENDING_HASHES = "recent_pending_hashes";
    static final String KEY_RECENT_ANN_IDS = "recent_ann_ids";
    static final String KEY_RECENT_REM_IDS = "recent_rem_ids";
    public static final String KEY_NOTIF_SEQ = "notif_seq";
    public static final String KEY_FCM_TOKEN = "fcm_token";
    public static final String KEY_GAS_WEBAPP_URL = "gas_webapp_url";
    private static final String BASE_URL = "https://sisma.shahrur234.workers.dev";

    static boolean containsPipeToken(String haystack, String token) {
        if (haystack == null || token == null) return false;
        String clean = token.trim();
        if (clean.isEmpty()) return false;
        return haystack.contains("|" + clean + "|");
    }

    static String prependPipeToken(String haystack, String token, int maxLen) {
        String clean = token != null ? token.trim() : "";
        if (clean.isEmpty()) return haystack != null ? haystack : "";
        String base = haystack != null ? haystack : "";
        if (base.contains("|" + clean + "|")) return base;
        String next = "|" + clean + "|" + base;
        return next.length() > maxLen ? next.substring(0, maxLen) : next;
    }

    private SismaNotificationChecker() {}

    public static boolean hasNotificationPermission(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    public static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;

        // 1. Channel utama pemberitahuan SISMA (Volume Notifikasi + Heads-Up + suara kustom)
        if (manager.getNotificationChannel(NOTIFICATION_CHANNEL_ID) == null) {
            NotificationChannel channel = new NotificationChannel(
                NOTIFICATION_CHANNEL_ID,
                "Pemberitahuan SISMA",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Notifikasi pengumuman, agenda, dan iuran Majlis Hijratulfata");
            channel.enableVibration(true);
            channel.setVibrationPattern(new long[]{0, 250, 120, 250, 120, 250});
            channel.enableLights(true);
            channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);

            Uri soundUri = Uri.parse(
                ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + context.getPackageName() + "/" + R.raw.sisma_notif
            );
            AudioAttributes audioAttributes = new AudioAttributes.Builder()
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .build();
            channel.setSound(soundUri, audioAttributes);
            manager.createNotificationChannel(channel);
        }

        // 2. Channel senyap minimal untuk layanan latar belakang (tidak berbunyi, tidak muncul di layar kunci)
        if (manager.getNotificationChannel(BG_QUIET_CHANNEL_ID) == null) {
            NotificationChannel bgChannel = new NotificationChannel(
                BG_QUIET_CHANNEL_ID,
                "Sinkronisasi Latar Belakang",
                NotificationManager.IMPORTANCE_MIN
            );
            bgChannel.setDescription("Menjaga notifikasi SISMA masuk cepat di latar belakang");
            bgChannel.setSound(null, null);
            bgChannel.enableVibration(false);
            bgChannel.enableLights(false);
            bgChannel.setShowBadge(false);
            bgChannel.setLockscreenVisibility(NotificationCompat.VISIBILITY_SECRET);
            manager.createNotificationChannel(bgChannel);
        }

        // Hapus channel layanan lama agar pengaturan IMPORTANCE_MIN baru langsung berlaku
        try {
            if (manager.getNotificationChannel(BG_CHANNEL_ID) != null) {
                manager.deleteNotificationChannel(BG_CHANNEL_ID);
            }
        } catch (Exception ignored) {
            // Abaikan jika sudah dihapus
        }
    }

    public static boolean postStatusBarNotification(
        Context context,
        String title,
        String body,
        String targetUrl
    ) {
        return postStatusBarNotification(context, title, body, targetUrl, null);
    }

    public static boolean postStatusBarNotification(
        Context context,
        String title,
        String body,
        String targetUrl,
        String notificationTag
    ) {
        if (!hasNotificationPermission(context)) return false;
        ensureChannels(context);

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        int notifId;
        String cleanTag = notificationTag != null ? notificationTag.trim() : "";
        if (!cleanTag.isEmpty()) {
            // Deterministic ID per tag so repeated updates replace instead of stacking
            notifId = 10000 + (cleanTag.hashCode() & 0x3FFFFFFF);
        } else {
            int seq = prefs.getInt(KEY_NOTIF_SEQ, 1000) + 1;
            if (seq > 9999) seq = 1000;
            prefs.edit().putInt(KEY_NOTIF_SEQ, seq).apply();
            notifId = seq;
        }

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (targetUrl != null && !targetUrl.isEmpty()) {
            launchIntent.putExtra("sisma_url", targetUrl);
        }

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(context, notifId, launchIntent, piFlags);

        Uri soundUri = Uri.parse(
            ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + context.getPackageName() + "/" + R.raw.sisma_notif
        );

        String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "SISMA Hijratulfata";
        String safeBody = (body != null) ? body.trim() : "";

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, NOTIFICATION_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_sisma)
            .setColor(0xFF0F74C7)
            .setContentTitle(safeTitle)
            .setContentText(safeBody)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setDefaults(NotificationCompat.DEFAULT_VIBRATE | NotificationCompat.DEFAULT_LIGHTS)
            .setSound(soundUri)
            .setContentIntent(pendingIntent);

        try {
            NotificationManagerCompat.from(context).notify(notifId, builder.build());
            return true;
        } catch (SecurityException ignored) {
            // Izin notifikasi dicabut oleh sistem
            return false;
        }
    }

    public static synchronized void checkServerAndNotify(Context context, boolean skipWhenForeground) {
        if (skipWhenForeground && MainActivity.isAppInForeground()) {
            return;
        }
        if (!hasNotificationPermission(context)) {
            return;
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String userEmail = prefs.getString(KEY_USER_EMAIL, "");
        String userName = prefs.getString(KEY_USER_NAME, "");
        String gasUrl = prefs.getString(KEY_GAS_WEBAPP_URL, "");
        String cleanGasUrl = gasUrl != null ? gasUrl.trim() : "";
        boolean useDirectGas = cleanGasUrl.startsWith("https://script.google.com/");
        String gasSep = cleanGasUrl.contains("?") ? "&" : "?";
        String summaryUrl = useDirectGas
            ? (cleanGasUrl + gasSep + "action=summary")
            : (BASE_URL + "/api/push/summary");
        try {
            String encEmail = URLEncoder.encode(userEmail != null ? userEmail : "", "UTF-8");
            String encName = URLEncoder.encode(userName != null ? userName : "", "UTF-8");
            summaryUrl = summaryUrl + (useDirectGas ? "&" : "?") + "email=" + encEmail + "&name=" + encName;
        } catch (Exception ignored) {
            // Gunakan URL dasar bila encode gagal
        }

        JSONObject summary = fetchJson(summaryUrl);
        JSONObject latestAnn = null;
        JSONObject latestReminder = null;
        int pendingTotal = -1;
        String pendingHash = "";
        String pendingMessage = "";

        if (summary != null) {
            latestAnn = summary.optJSONObject("latestAnnouncement");
            latestReminder = summary.optJSONObject("latestMemberReminder");
            if (summary.has("pendingTotal") && !summary.isNull("pendingTotal")) {
                pendingTotal = summary.optInt("pendingTotal", -1);
            }
            pendingHash = summary.optString("pendingHash", "").trim();
            pendingMessage = summary.optString("pendingMessage", "").trim();
        } else {
            // Fallback ke endpoint pengumuman jika server belum selesai deploy /api/push/summary
            String annUrl = useDirectGas
                ? (cleanGasUrl + gasSep + "action=announcements")
                : (BASE_URL + "/api/push/announcements");
            JSONObject annResp = fetchJson(annUrl);
            if (annResp != null) {
                if (annResp.has("latestNotifiableAnnouncement")) {
                    latestAnn = annResp.optJSONObject("latestNotifiableAnnouncement");
                } else {
                    JSONArray arr = annResp.optJSONArray("announcements");
                    if (arr != null && arr.length() > 0) {
                        latestAnn = arr.optJSONObject(0);
                    }
                }
            }
        }

        // 1. Cek pengumuman terbaru untuk semua anggota
        if (latestAnn != null) {
            String annId = latestAnn.optString("id", "").trim();
            String title = latestAnn.optString("title", "").trim();
            String body = latestAnn.optString("body", "").trim();
            String url = latestAnn.optString("url", "/").trim();
            String createdAt = latestAnn.optString("createdAt", "").trim();

            if (!annId.isEmpty() && !title.isEmpty() && !body.isEmpty()) {
                String lastAnnId = prefs.getString(KEY_LAST_ANN_ID, "");
                String recentAnnIds = prefs.getString(KEY_RECENT_ANN_IDS, "");
                long lastAnnTs = prefs.getLong(KEY_LAST_ANN_TS, 0L);
                long annTs = parseIsoTimestampMs(createdAt);
                boolean alreadyNotifiedAnn = annId.equals(lastAnnId) || containsPipeToken(recentAnnIds, annId);
                boolean isOlderThanSeen = annTs > 0L && lastAnnTs > 0L && annTs <= lastAnnTs;

                if (lastAnnId.isEmpty() && recentAnnIds.isEmpty()) {
                    // Pertama kali sinkronisasi: tampilkan jika pengumuman berumur < 24 jam
                    SharedPreferences.Editor ed = prefs
                        .edit()
                        .putString(KEY_LAST_ANN_ID, annId)
                        .putString(KEY_RECENT_ANN_IDS, prependPipeToken(recentAnnIds, annId, 900));
                    if (annTs > 0L) ed.putLong(KEY_LAST_ANN_TS, annTs);
                    ed.apply();
                    if (isRecentIsoTimestamp(createdAt, 24 * 60 * 60 * 1000L)) {
                        if (postStatusBarNotification(context, title, body, url, "sisma-ann-" + annId)) {
                            postDeliveryAck(context, annId);
                        }
                    }
                } else if (!alreadyNotifiedAnn && !isOlderThanSeen) {
                    SharedPreferences.Editor ed = prefs
                        .edit()
                        .putString(KEY_LAST_ANN_ID, annId)
                        .putString(KEY_RECENT_ANN_IDS, prependPipeToken(recentAnnIds, annId, 900));
                    if (annTs > 0L) ed.putLong(KEY_LAST_ANN_TS, Math.max(lastAnnTs, annTs));
                    ed.apply();
                    if (postStatusBarNotification(context, title, body, url, "sisma-ann-" + annId)) {
                        postDeliveryAck(context, annId);
                    }
                }
            }
        }

        // 2. Cek notifikasi pengingat khusus anggota yang login di perangkat ini
        if (latestReminder != null) {
            String remId = latestReminder.optString("id", "").trim();
            String title = latestReminder.optString("title", "").trim();
            String body = latestReminder.optString("body", "").trim();
            String url = latestReminder.optString("url", "/").trim();
            String createdAt = latestReminder.optString("createdAt", "").trim();

            if (!remId.isEmpty() && !title.isEmpty() && !body.isEmpty()) {
                String lastRemId = prefs.getString(KEY_LAST_REMINDER_ID, "");
                String recentRemIds = prefs.getString(KEY_RECENT_REM_IDS, "");
                boolean alreadyNotifiedRem = remId.equals(lastRemId) || containsPipeToken(recentRemIds, remId);
                if (lastRemId.isEmpty() && recentRemIds.isEmpty()) {
                    prefs
                        .edit()
                        .putString(KEY_LAST_REMINDER_ID, remId)
                        .putString(KEY_RECENT_REM_IDS, prependPipeToken(recentRemIds, remId, 900))
                        .apply();
                    if (isRecentIsoTimestamp(createdAt, 24 * 60 * 60 * 1000L)) {
                        if (postStatusBarNotification(context, title, body, url, "sisma-rem-" + remId)) {
                            postDeliveryAck(context, remId);
                        }
                    }
                } else if (!alreadyNotifiedRem) {
                    prefs
                        .edit()
                        .putString(KEY_LAST_REMINDER_ID, remId)
                        .putString(KEY_RECENT_REM_IDS, prependPipeToken(recentRemIds, remId, 900))
                        .apply();
                    if (postStatusBarNotification(context, title, body, url, "sisma-rem-" + remId)) {
                        postDeliveryAck(context, remId);
                    }
                }
            }
        }

        // 3. Cek pengajuan/tiket baru khusus Admin/Pengurus
        boolean isManager = prefs.getBoolean(KEY_IS_MANAGER, false);
        if (isManager && pendingTotal >= 0) {
            if (pendingTotal == 0) {
                // Jangan hapus riwayat hash/cooldown agar respon 0 sesaat tidak memicu notifikasi ulang
                prefs.edit().putInt(KEY_LAST_PENDING, 0).apply();
            } else {
                int prevPending = prefs.getInt(KEY_LAST_PENDING, -1);
                String lastPendingHash = prefs.getString(KEY_LAST_PENDING_HASH, "");
                String recentPendingHashes = prefs.getString(KEY_RECENT_PENDING_HASHES, "");
                long nowMs = System.currentTimeMillis();
                long lastFcmAlertTs = prefs.getLong(KEY_LAST_FCM_ALERT_TS, 0L);
                int lastNotifiedPending = prefs.getInt(KEY_LAST_PENDING_NOTIFIED, -1);
                long lastNotifiedPendingTs = prefs.getLong(KEY_LAST_PENDING_NOTIFIED_TS, 0L);
                boolean coveredByRecentFcm = lastFcmAlertTs > 0L && (nowMs - lastFcmAlertTs) < 45_000L;
                boolean samePendingHash =
                    !pendingHash.isEmpty() &&
                    (pendingHash.equals(lastPendingHash) || containsPipeToken(recentPendingHashes, pendingHash));
                boolean alreadyNotifiedSameCountRecently =
                    lastNotifiedPending == pendingTotal && (nowMs - lastNotifiedPendingTs) < 30 * 60 * 1000L;

                SharedPreferences.Editor ed = prefs.edit().putInt(KEY_LAST_PENDING, pendingTotal);
                if (prevPending < 0 && !pendingHash.isEmpty()) {
                    ed.putString(KEY_LAST_PENDING_HASH, pendingHash);
                    ed.putString(KEY_RECENT_PENDING_HASHES, prependPipeToken(recentPendingHashes, pendingHash, 900));
                }
                ed.apply();

                if (
                    prevPending >= 0 &&
                    pendingTotal > prevPending &&
                    !coveredByRecentFcm &&
                    !samePendingHash &&
                    !alreadyNotifiedSameCountRecently
                ) {
                    String bodyMsg = !pendingMessage.isEmpty()
                        ? pendingMessage
                        : "Ada " + pendingTotal + " pengajuan/tiket yang menunggu konfirmasi pengurus.";
                    if (postStatusBarNotification(
                        context,
                        "Pemberitahuan Baru SISMA",
                        bodyMsg,
                        "/",
                        "sisma-pending-summary"
                    )) {
                        SharedPreferences.Editor notifEd = prefs
                            .edit()
                            .putInt(KEY_LAST_PENDING_NOTIFIED, pendingTotal)
                            .putLong(KEY_LAST_PENDING_NOTIFIED_TS, nowMs);
                        if (!pendingHash.isEmpty()) {
                            notifEd.putString(KEY_LAST_PENDING_HASH, pendingHash);
                            notifEd.putString(
                                KEY_RECENT_PENDING_HASHES,
                                prependPipeToken(recentPendingHashes, pendingHash, 900)
                            );
                        }
                        notifEd.apply();
                    }
                }
            }
        }
    }

    private static long parseIsoTimestampMs(String iso) {
        if (iso == null || iso.length() < 19) return 0L;
        try {
            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US);
            sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
            Date parsed = sdf.parse(iso.substring(0, 19));
            return parsed != null ? parsed.getTime() : 0L;
        } catch (Exception ignored) {
            return 0L;
        }
    }

    private static boolean isRecentIsoTimestamp(String iso, long maxAgeMs) {
        long parsedMs = parseIsoTimestampMs(iso);
        if (parsedMs <= 0L) return false;
        long diff = System.currentTimeMillis() - parsedMs;
        return diff >= -60_000L && diff <= maxAgeMs;
    }

    private static JSONObject fetchJson(String endpoint) {
        HttpURLConnection conn = null;
        try {
            String currentUrl = endpoint;
            int code = -1;
            for (int hop = 0; hop < 5; hop++) {
                URL url = new URL(currentUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);
                conn.setUseCaches(false);
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("Cache-Control", "no-cache");
                conn.setRequestProperty("User-Agent", "SISMA-Android-Native/1.0");

                code = conn.getResponseCode();
                if (code == HttpURLConnection.HTTP_MOVED_PERM
                    || code == HttpURLConnection.HTTP_MOVED_TEMP
                    || code == HttpURLConnection.HTTP_SEE_OTHER
                    || code == 307
                    || code == 308) {
                    String location = conn.getHeaderField("Location");
                    conn.disconnect();
                    conn = null;
                    if (location == null || location.trim().isEmpty()) return null;
                    currentUrl = new URL(url, location.trim()).toString();
                    continue;
                }
                break;
            }
            if (conn == null || code < 200 || code >= 300) {
                return null;
            }
            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }
            return new JSONObject(sb.toString());
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    public static void registerFcmToken(Context context, String token) {
        if (context == null || token == null) return;
        String cleanToken = token.trim();
        if (cleanToken.length() < 10 || cleanToken.length() > 512) return;

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_FCM_TOKEN, cleanToken).apply();

        String userEmail = prefs.getString(KEY_USER_EMAIL, "");
        String userName = prefs.getString(KEY_USER_NAME, "");

        try {
            JSONObject payload = new JSONObject();
            payload.put("token", cleanToken);
            payload.put("platform", "android");
            if (userEmail != null && !userEmail.trim().isEmpty()) {
                payload.put("email", userEmail.trim().toLowerCase(Locale.US));
            }
            if (userName != null && !userName.trim().isEmpty()) {
                String cleanName = userName.trim();
                payload.put("name", cleanName);
                payload.put("label", cleanName.length() > 60 ? cleanName.substring(0, 60) : cleanName);
            }
            String gasUrl = prefs.getString(KEY_GAS_WEBAPP_URL, "");
            if (gasUrl != null && gasUrl.trim().startsWith("https://script.google.com/")) {
                JSONObject envelope = new JSONObject();
                envelope.put("action", "push/subscribe-native");
                envelope.put("payload", payload);
                postJson(gasUrl.trim(), envelope);
            } else {
                postJson(BASE_URL + "/api/push/subscribe-native", payload);
            }
        } catch (Exception ignored) {
            // Non-fatal; will retry on next session sync or token refresh
        }
    }

    public static void postDeliveryAck(Context context, String notificationId) {
        if (context == null || notificationId == null) return;
        String cleanNotifId = notificationId.trim();
        if (cleanNotifId.isEmpty()) return;

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String userEmail = prefs.getString(KEY_USER_EMAIL, "");
        String userName = prefs.getString(KEY_USER_NAME, "");
        String cleanEmail = userEmail != null ? userEmail.trim().toLowerCase(Locale.US) : "";
        String cleanName = userName != null ? userName.trim() : "";
        if (cleanEmail.isEmpty() && cleanName.isEmpty()) return;

        try {
            JSONObject payload = new JSONObject();
            payload.put("notificationId", cleanNotifId);
            if (!cleanEmail.isEmpty()) {
                payload.put("email", cleanEmail);
            }
            if (!cleanName.isEmpty()) {
                payload.put("name", cleanName);
            }
            String gasUrl = prefs.getString(KEY_GAS_WEBAPP_URL, "");
            if (gasUrl != null && gasUrl.trim().startsWith("https://script.google.com/")) {
                JSONObject envelope = new JSONObject();
                envelope.put("action", "push/ack");
                envelope.put("payload", payload);
                postJson(gasUrl.trim(), envelope);
            } else {
                postJson(BASE_URL + "/api/push/ack", payload);
            }
        } catch (Exception ignored) {
            // Non-fatal; polling summary also records receipt on next check
        }
    }

    private static boolean postJson(String endpoint, JSONObject payload) {
        HttpURLConnection conn = null;
        try {
            String currentUrl = endpoint;
            String method = "POST";
            byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            int code = -1;

            // Google Apps Script Web App membalas 302 redirect ke script.googleusercontent.com;
            // ikuti secara manual & ubah POST -> GET pada 301/302/303 agar simpan FCM token tidak gagal diam-diam.
            for (int hop = 0; hop < 5; hop++) {
                URL url = new URL(currentUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setRequestMethod(method);
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);
                conn.setUseCaches(false);
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("User-Agent", "SISMA-Android-Native/1.0");

                if ("POST".equals(method)) {
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "text/plain; charset=UTF-8");
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(bytes);
                        os.flush();
                    }
                }

                code = conn.getResponseCode();
                if (code == HttpURLConnection.HTTP_MOVED_PERM
                    || code == HttpURLConnection.HTTP_MOVED_TEMP
                    || code == HttpURLConnection.HTTP_SEE_OTHER
                    || code == 307
                    || code == 308) {
                    String location = conn.getHeaderField("Location");
                    conn.disconnect();
                    conn = null;
                    if (location == null || location.trim().isEmpty()) return false;
                    currentUrl = new URL(url, location.trim()).toString();
                    if (code != 307 && code != 308) {
                        method = "GET";
                    }
                    continue;
                }
                break;
            }

            if (conn == null || code < 200 || code >= 300) {
                return false;
            }
            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
                String respText = sb.toString().trim();
                if (respText.startsWith("{")) {
                    JSONObject obj = new JSONObject(respText);
                    if (obj.has("ok")) return obj.optBoolean("ok", false);
                }
            } catch (Exception ignored) {
                // Status 2xx tanpa JSON tetap dianggap berhasil
            }
            return true;
        } catch (Exception ignored) {
            return false;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }
}
