package com.matkon.app;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.firestore.DocumentReference;
import com.google.firebase.firestore.DocumentSnapshot;
import com.google.firebase.firestore.FirebaseFirestore;
import com.google.firebase.firestore.FirebaseFirestoreSettings;
import com.google.firebase.firestore.MemoryCacheSettings;
import com.google.firebase.firestore.SetOptions;
import com.google.firebase.firestore.Source;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/** The daily backup to the user's own Google Drive. Runs in the background, a few checks a day. */
public class BackupWorker extends Worker {
    private static final String[] FIELDS = {"title", "source", "link", "links", "yield", "notes", "good", "categories", "sections",
            "timeNet", "timeTotal", "difficulty", "effort", "serve", "tools", "shareId", "baseHash"};

    public BackupWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences("backup", Context.MODE_PRIVATE);
    }

    static boolean isOn(Context ctx) {
        return prefs(ctx).getBoolean("on", false);
    }

    static void setOn(Context ctx, boolean on) {
        prefs(ctx).edit().putBoolean("on", on).remove("checked").remove("hash").apply();
    }

    static void schedule(Context ctx) {
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(BackupWorker.class, 6, TimeUnit.HOURS)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build();
        WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("matkon-backup", ExistingPeriodicWorkPolicy.KEEP, request);
    }

    private static FirebaseFirestore database() {
        FirebaseFirestore db = FirebaseFirestore.getInstance();
        try {
            // Nothing is kept on the device here; the user decides about that inside the app.
            db.setFirestoreSettings(new FirebaseFirestoreSettings.Builder()
                    .setLocalCacheSettings(MemoryCacheSettings.newBuilder().build()).build());
        } catch (IllegalStateException alreadyStarted) {
            // The settings were set by an earlier run.
        }
        return db;
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
        if (!isOn(ctx) || user == null || today.equals(prefs(ctx).getString("checked", ""))) return Result.success();
        try {
            AuthorizationResult auth = Tasks.await(
                    Identity.getAuthorizationClient(ctx).authorize(DriveFiles.request()), 60, TimeUnit.SECONDS);
            if (auth.hasResolution() || auth.getAccessToken() == null) {
                setOn(ctx, false);   // The permission was taken away: the app offers to turn it on again.
                return Result.success();
            }
            DocumentReference home = database().collection("users").document(user.getUid());
            List<DocumentSnapshot> docs = Tasks.await(home.collection("recipes").get(Source.SERVER), 120, TimeUnit.SECONDS).getDocuments();
            if (docs.isEmpty()) return Result.success();
            DocumentReference settings = home.collection("meta").document("settings");
            DocumentSnapshot choices = Tasks.await(settings.get(Source.SERVER), 60, TimeUnit.SECONDS);
            Object categories = choices.get("categories");
            Object lists = Tasks.await(home.collection("meta").document("lists").get(Source.SERVER), 60, TimeUnit.SECONDS).get("lists");

            JSONArray recipes = new JSONArray();
            for (DocumentSnapshot d : docs) {
                JSONObject r = new JSONObject().put("id", d.getId());
                for (String f : FIELDS) {
                    if (d.get(f) != null) r.put(f, toJson(d.get(f)));
                }
                recipes.put(r);
            }
            JSONObject data = new JSONObject().put("app", "Matkon").put("format", 1)
                    .put("categories", categories == null ? new JSONArray() : toJson(categories)).put("recipes", recipes);
            for (String f : new String[]{"groups", "products"}) {
                if (choices.get(f) != null) data.put(f, toJson(choices.get(f)));
            }
            if (lists instanceof Map && !((Map<?, ?>) lists).isEmpty()) data.put("lists", toJson(lists));
            int hash = data.toString().hashCode();

            Map<String, Object> drive = new HashMap<>();
            drive.put("auto", true);
            drive.put("checked", today);
            if (hash != prefs(ctx).getInt("hash", 0)) {
                data.put("savedAt", System.currentTimeMillis());
                DriveFiles.write(auth.getAccessToken(), today, data.toString());
                drive.put("date", today);
                drive.put("hash", "");
            }
            Tasks.await(settings.set(Collections.singletonMap("drive", drive), SetOptions.merge()), 60, TimeUnit.SECONDS);
            prefs(ctx).edit().putString("checked", today).putInt("hash", hash).apply();
            return Result.success();
        } catch (Exception e) {
            return getRunAttemptCount() < 5 ? Result.retry() : Result.success();
        }
    }

    private static Object toJson(Object v) throws JSONException {
        if (v instanceof Map) {
            JSONObject o = new JSONObject();
            for (Map.Entry<?, ?> e : ((Map<?, ?>) v).entrySet()) {
                if (e.getValue() != null) o.put(String.valueOf(e.getKey()), toJson(e.getValue()));
            }
            return o;
        }
        if (v instanceof List) {
            JSONArray a = new JSONArray();
            for (Object x : (List<?>) v) a.put(toJson(x));
            return a;
        }
        return v instanceof Number || v instanceof Boolean ? v : String.valueOf(v);
    }
}
