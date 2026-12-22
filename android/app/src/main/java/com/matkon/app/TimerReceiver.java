package com.matkon.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;

/** Cooking timers that ring even when the app is closed. */
public class TimerReceiver extends BroadcastReceiver {
    private static final String RING = "com.matkon.app.RING";
    private static final String STOP = "com.matkon.app.STOP";
    private static final String CHANNEL = "timers";

    private static PendingIntent open(Context ctx) {
        return PendingIntent.getActivity(ctx, 0,
                new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent action(Context ctx, String action, int id, String label) {
        Intent i = new Intent(ctx, TimerReceiver.class).setAction(action).putExtra("id", id).putExtra("label", label);
        return PendingIntent.getBroadcast(ctx, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void set(Context ctx, int id, long end, String label) {
        ctx.getSystemService(AlarmManager.class)
                .setAlarmClock(new AlarmManager.AlarmClockInfo(end, open(ctx)), action(ctx, RING, id, label));
    }

    static void cancel(Context ctx, int id) {
        ctx.getSystemService(AlarmManager.class).cancel(action(ctx, RING, id, ""));
        ctx.getSystemService(NotificationManager.class).cancel(id);
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        int id = intent.getIntExtra("id", 0);
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (STOP.equals(intent.getAction())) {
            nm.cancel(id);
            return;
        }
        if (!RING.equals(intent.getAction()) || MainActivity.visible) return;

        NotificationChannel channel = new NotificationChannel(CHANNEL, "טיימר", NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[]{0, 400, 200, 400});
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(channel);

        String label = intent.getStringExtra("label");
        PendingIntent stop = action(ctx, STOP, id, "");
        Notification n = new Notification.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle("⏰ הזמן עבר")
                .setContentText(label == null || label.isEmpty() ? "הטיימר הסתיים" : label)
                .setCategory(Notification.CATEGORY_ALARM)
                .setContentIntent(open(ctx))
                .setDeleteIntent(stop)
                .setAutoCancel(true)
                .addAction(new Notification.Action.Builder(null, "עצירה", stop).build())
                .build();
        n.flags |= Notification.FLAG_INSISTENT;   // rings until it is stopped
        nm.notify(id, n);
    }
}
