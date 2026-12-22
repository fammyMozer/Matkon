package com.matkon.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;

import org.json.JSONException;
import org.json.JSONObject;

/** The sound and vibration of the timers, chosen on this phone. */
final class TimerSound {
    private static final String CHANNEL = "timers";
    private static final long[] PATTERN = {0, 400, 200, 400};
    private static final AudioAttributes ALARM = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();

    private static final Handler main = new Handler(Looper.getMainLooper());
    private static MediaPlayer player;

    private TimerSound() {
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences("timer-sound", Context.MODE_PRIVATE);
    }

    /** Null means silent. */
    private static Uri uri(Context ctx) {
        String s = prefs(ctx).getString("uri", null);
        if (s == null) return RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        return s.isEmpty() ? null : Uri.parse(s);
    }

    private static boolean vibrates(Context ctx) {
        return prefs(ctx).getBoolean("vibrate", true);
    }

    static JSONObject describe(Context ctx, JSONObject into) throws JSONException {
        Uri u = uri(ctx);
        String title = "";
        if (u != null) {
            Ringtone r = RingtoneManager.getRingtone(ctx, u);
            title = r == null ? null : r.getTitle(ctx);
            if (title == null || title.isEmpty()) title = "צליל ההתראה של הטלפון";
        }
        return into.put("sound", title).put("vibrate", vibrates(ctx));
    }

    static Intent picker(Context ctx) {
        return new Intent(RingtoneManager.ACTION_RINGTONE_PICKER)
                .putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_ALL)
                .putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "צלצול הטיימר")
                .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true)
                .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, true)
                .putExtra(RingtoneManager.EXTRA_RINGTONE_DEFAULT_URI, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM))
                .putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, uri(ctx));
    }

    static void choose(Context ctx, Uri picked) {
        prefs(ctx).edit().putString("uri", picked == null ? "" : picked.toString()).apply();
    }

    static void setVibrate(Context ctx, boolean on) {
        prefs(ctx).edit().putBoolean("vibrate", on).apply();
    }

    /** Android never changes the sound of an existing channel, so each choice has a channel of its own. */
    static String channel(Context ctx) {
        Uri u = uri(ctx);
        boolean vibrate = vibrates(ctx);
        String id = CHANNEL + "-" + Integer.toHexString(String.valueOf(u).hashCode()) + (vibrate ? "-v" : "");
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        for (NotificationChannel old : nm.getNotificationChannels()) {
            if (old.getId().startsWith(CHANNEL) && !old.getId().equals(id)) nm.deleteNotificationChannel(old.getId());
        }
        NotificationChannel channel = new NotificationChannel(id, "טיימר", NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(u, u == null ? null : ALARM);
        channel.enableVibration(vibrate);
        if (vibrate) channel.setVibrationPattern(PATTERN);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(channel);
        return id;
    }

    // ---------- while the app is open ----------

    static void start(Context ctx) {
        stop(ctx);
        Uri u = uri(ctx);
        if (u != null && !play(ctx, u)) play(ctx, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM));
        if (vibrates(ctx)) {
            ctx.getSystemService(Vibrator.class).vibrate(VibrationEffect.createWaveform(new long[]{0, 400, 200, 400, 1000}, 0), ALARM);
        }
    }

    private static boolean play(Context ctx, Uri u) {
        MediaPlayer p = new MediaPlayer();
        try {
            p.setAudioAttributes(ALARM);
            p.setDataSource(ctx, u);
            p.setLooping(true);
            p.prepare();
            p.start();
            player = p;
            return true;
        } catch (Exception e) {
            p.release();   // for example, the file was deleted
            return false;
        }
    }

    static void stop(Context ctx) {
        main.removeCallbacksAndMessages(null);
        if (player != null) {
            player.release();
            player = null;
        }
        ctx.getSystemService(Vibrator.class).cancel();
    }

    static void test(Context ctx) {
        Context app = ctx.getApplicationContext();
        start(app);
        main.postDelayed(() -> stop(app), 4000);
    }
}
