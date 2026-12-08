package org.hijratulfata.sisma;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public class SismaNotificationService extends Service {
    public static final int FOREGROUND_ID = 7701;
    private static final long POLL_INTERVAL_SECONDS = 10L;

    private ScheduledExecutorService scheduler;
    private volatile boolean isRunning = false;

    public static void startIfPermitted(Context context) {
        if (context == null) return;
        SismaNotificationChecker.ensureChannels(context);
        SismaPollJobService.schedulePeriodic(context);
        if (!SismaNotificationChecker.hasNotificationPermission(context)) {
            return;
        }
        try {
            Intent intent = new Intent(context, SismaNotificationService.class);
            ContextCompat.startForegroundService(context, intent);
        } catch (Exception ignored) {
            // Android 12+ dapat membatasi startForegroundService dari latar belakang;
            // SismaPollJobService tetap berjalan sebagai cadangan hingga aplikasi dibuka kembali.
        }
    }

    private Notification buildQuietForegroundNotification() {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(this, FOREGROUND_ID, launchIntent, piFlags);

        return new NotificationCompat.Builder(this, SismaNotificationChecker.BG_QUIET_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_sisma)
            .setColor(0xFF0F74C7)
            .setContentTitle("SISMA")
            .setContentText("Sinkronisasi notifikasi aktif")
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setVisibility(NotificationCompat.VISIBILITY_SECRET)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_DEFERRED)
            .setOngoing(true)
            .setSilent(true)
            .setShowWhen(false)
            .setContentIntent(pendingIntent)
            .build();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        SismaNotificationChecker.ensureChannels(this);
        Notification notif = buildQuietForegroundNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(FOREGROUND_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(FOREGROUND_ID, notif);
            }
        } catch (Exception ignored) {
            try {
                startForeground(FOREGROUND_ID, notif);
            } catch (Exception ignoredInner) {
                stopSelf();
                return;
            }
        }
        startPollingLoop();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!isRunning) {
            startPollingLoop();
        }
        return START_STICKY;
    }

    private synchronized void startPollingLoop() {
        if (isRunning) return;
        isRunning = true;
        scheduler = Executors.newSingleThreadScheduledExecutor();
        scheduler.scheduleWithFixedDelay(
            () -> {
                try {
                    SismaNotificationChecker.checkServerAndNotify(getApplicationContext(), true);
                } catch (Exception ignored) {
                    // Abaikan gangguan jaringan sementara
                }
            },
            3L,
            POLL_INTERVAL_SECONDS,
            TimeUnit.SECONDS
        );
    }

    @Override
    public void onTimeout(int startId, int fgsType) {
        // Android 15 (API 35) membatasi durasi dataSync FGS; jadwalkan ulang JobScheduler & hentikan dengan aman
        SismaPollJobService.schedulePeriodic(getApplicationContext());
        stopSelf();
    }

    @Override
    public void onDestroy() {
        isRunning = false;
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        SismaPollJobService.schedulePeriodic(getApplicationContext());
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
