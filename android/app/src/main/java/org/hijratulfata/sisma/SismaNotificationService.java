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
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public class SismaNotificationService extends Service {
    private static final int BG_NOTIF_ID = 7701;
    private static volatile boolean running = false;
    private ScheduledExecutorService scheduler;

    public static void startIfPermitted(Context context) {
        if (!SismaNotificationChecker.hasNotificationPermission(context)) {
            return;
        }
        SismaNotificationChecker.ensureChannels(context);
        Intent intent = new Intent(context, SismaNotificationService.class);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(context, intent);
            } else {
                context.startService(intent);
            }
        } catch (Exception ignored) {
            // Jika OS membatasi startForegroundService dari background, JobScheduler tetap berjalan
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        SismaNotificationChecker.ensureChannels(this);
        promoteToForeground();
        startPollingLoop();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        promoteToForeground();
        startPollingLoop();
        return START_STICKY;
    }

    private void promoteToForeground() {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(this, BG_NOTIF_ID, launchIntent, piFlags);

        Notification bgNotification = new NotificationCompat.Builder(this, SismaNotificationChecker.BG_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_sisma)
            .setColor(0xFF0F74C7)
            .setContentTitle("SISMA aktif")
            .setContentText("Siap menerima pemberitahuan di latar belakang")
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setSilent(true)
            .setOngoing(true)
            .setShowWhen(false)
            .setContentIntent(pendingIntent)
            .build();

        int fgsType = 0;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            fgsType = ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING;
        }
        try {
            ServiceCompat.startForeground(this, BG_NOTIF_ID, bgNotification, fgsType);
        } catch (Exception ignored) {
            stopSelf();
        }
    }

    private synchronized void startPollingLoop() {
        if (running && scheduler != null && !scheduler.isShutdown()) {
            return;
        }
        running = true;
        scheduler = Executors.newSingleThreadScheduledExecutor();
        scheduler.scheduleWithFixedDelay(
            () -> {
                try {
                    SismaNotificationChecker.checkServerAndNotify(getApplicationContext(), true);
                } catch (Exception ignored) {
                    // Jangan hentikan loop saat jaringan terputus sementara
                }
            },
            3,
            10,
            TimeUnit.SECONDS
        );
    }

    @Override
    public void onTimeout(int startId, int fgsType) {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
