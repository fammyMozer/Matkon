package com.matkon.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.NotificationManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;

import org.json.JSONObject;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

/** Shows the Matkon pages, and gives them what only a phone app can do. */
public class MainActivity extends ComponentActivity {

    static final String HOST = "fammymozer.github.io";
    static final String HOME = "https://" + HOST + "/Matkon/";

    /** True while the app is on the screen. Then the page rings its own timers. */
    static volatile boolean visible = false;

    private WebView web;
    private Bridge bridge;
    private Speech speech;

    private Bridge.Reply driveReply;
    private Bridge.Reply saveReply;
    private Bridge.Reply soundReply;
    private String saveText;
    private Runnable afterMic;

    private final ActivityResultLauncher<IntentSenderRequest> driveConsent =
            registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), result -> {
                Bridge.Reply reply = driveReply;
                driveReply = null;
                if (reply == null) return;
                try {
                    AuthorizationResult auth = Identity.getAuthorizationClient(this)
                            .getAuthorizationResultFromIntent(result.getData());
                    giveToken(auth.getAccessToken(), reply);
                } catch (Exception e) {
                    reply.fail("no-permission");
                }
            });

    private final ActivityResultLauncher<String> createFile =
            registerForActivityResult(new ActivityResultContracts.CreateDocument("text/plain"), uri -> {
                Bridge.Reply reply = saveReply;
                saveReply = null;
                if (reply == null) return;
                if (uri == null) {
                    reply.fail("cancelled");
                    return;
                }
                try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                    if (out == null) throw new IllegalStateException("no file");
                    out.write(saveText.getBytes(StandardCharsets.UTF_8));
                    reply.ok();
                } catch (Exception e) {
                    reply.fail("failed: " + e.getMessage());
                }
                saveText = null;
            });

    private final ActivityResultLauncher<Intent> pickSound =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                Bridge.Reply reply = soundReply;
                soundReply = null;
                if (reply == null) return;
                if (result.getResultCode() != RESULT_OK || result.getData() == null) {
                    reply.fail("cancelled");
                    return;
                }
                try {
                    TimerSound.choose(this, result.getData().getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI));
                    reply.ok(TimerSound.describe(this, new JSONObject()));
                } catch (Exception e) {
                    reply.fail("failed: " + e.getMessage());
                }
            });

    private final ActivityResultLauncher<String> askMic =
            registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
                Runnable next = afterMic;
                afterMic = null;
                if (granted && next != null) next.run();
                else if (!granted) speech.report("error", "not-allowed");
            });

    private final ActivityResultLauncher<String> askNotifications =
            registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
                if (!granted) {
                    Toast.makeText(this, "בלי אישור להתראות, הטיימר יצלצל רק כשהאפליקציה פתוחה", Toast.LENGTH_LONG).show();
                }
            });

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString() + " MatkonApp/" + BuildInfo.version(this));

        web.setWebViewClient(new Client());
        bridge = new Bridge(this::onRequest);
        speech = new Speech(this, bridge);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                String url = web.getUrl();
                boolean home = url == null || url.endsWith("/Matkon/") || url.endsWith("#/");
                if (!home && web.canGoBack()) web.goBack();
                else moveTaskToBack(true);
            }
        });

        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            Toast.makeText(this, "צריך לעדכן את Android System WebView בחנות Google Play", Toast.LENGTH_LONG).show();
        } else {
            WebViewCompat.addWebMessageListener(web, "MatkonNative", Collections.singleton("https://" + HOST), bridge);
        }
        BackupWorker.schedule(this);
        if (saved == null || web.restoreState(saved) == null) web.loadUrl(HOME);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onStart() {
        super.onStart();
        visible = true;
        getSystemService(NotificationManager.class).cancelAll();
    }

    @Override
    protected void onStop() {
        visible = false;
        TimerSound.stop(this);
        speech.stop();
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        speech.destroy();
        web.destroy();
        super.onDestroy();
    }

    private static boolean isOurs(Uri u) {
        return "https".equals(u.getScheme()) && HOST.equals(u.getHost())
                && u.getPath() != null && u.getPath().startsWith("/Matkon/");
    }

    private void openOutside(Uri u) {
        String scheme = u.getScheme();
        if (!"https".equals(scheme) && !"http".equals(scheme) && !"mailto".equals(scheme)) return;
        try {
            startActivity(new Intent("mailto".equals(scheme) ? Intent.ACTION_SENDTO : Intent.ACTION_VIEW, u));
        } catch (Exception e) {
            Toast.makeText(this, "לא נמצאה אפליקציה מתאימה", Toast.LENGTH_LONG).show();
        }
    }

    private final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (!request.isForMainFrame() || isOurs(u)) return false;
            openOutside(u);
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            view.loadDataWithBaseURL(null, "<html dir=\"rtl\"><meta name=\"viewport\" content=\"width=device-width\">"
                    + "<body style=\"font-family:sans-serif;text-align:center;padding:30vh 24px 0;background:#fbf8f3;color:#2b2320\">"
                    + "<h2>אין חיבור לאינטרנט</h2><p>בפתיחה הראשונה Matkon צריכה אינטרנט.</p>"
                    + "<p><a href=\"" + HOME + "\" style=\"color:#b5532f;font-weight:bold\">ניסיון נוסף</a></p>",
                    "text/html", "utf-8", null);
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            recreate();
            return true;
        }
    }

    // ---------- requests from the page ----------

    private void onRequest(String op, JSONObject args, Bridge.Reply reply) throws Exception {
        switch (op) {
            case "hello": {
                FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
                reply.ok(TimerSound.describe(this, new JSONObject())
                        .put("version", BuildInfo.version(this))
                        .put("autoBackup", BackupWorker.isOn(this))
                        .put("email", user == null || user.getEmail() == null ? "" : user.getEmail()));
                break;
            }
            case "signIn":
                SignIn.start(this, reply);
                break;
            case "signOut":
                BackupWorker.setOn(this, false);
                SignIn.out(this);
                reply.ok();
                break;
            case "driveToken":
                driveToken(reply);
                break;
            case "autoBackup":
                BackupWorker.setOn(this, args.getBoolean("on"));
                reply.ok();
                break;
            case "keepAwake":
                if (args.getBoolean("on")) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                reply.ok();
                break;
            case "timerSet":
                if (Build.VERSION.SDK_INT >= 33
                        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS);
                }
                TimerReceiver.set(this, args.getInt("timer"), args.getLong("end"), args.optString("label"));
                reply.ok();
                break;
            case "timerCancel":
                TimerReceiver.cancel(this, args.getInt("timer"));
                reply.ok();
                break;
            case "soundPick":
                TimerSound.stop(this);
                soundReply = reply;
                pickSound.launch(TimerSound.picker(this));
                break;
            case "soundVibrate":
                TimerSound.setVibrate(this, args.getBoolean("on"));
                reply.ok();
                break;
            case "soundTest":
                TimerSound.test(this);
                reply.ok();
                break;
            case "ringStart":
                TimerSound.start(this);
                reply.ok();
                break;
            case "ringStop":
                TimerSound.stop(this);
                reply.ok();
                break;
            case "speechStart":
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    speech.start();
                } else {
                    afterMic = speech::start;
                    askMic.launch(Manifest.permission.RECORD_AUDIO);
                }
                reply.ok();
                break;
            case "speechStop":
                speech.stop();
                reply.ok();
                break;
            case "saveText":
                saveReply = reply;
                saveText = args.getString("text");
                createFile.launch(args.getString("name"));
                break;
            case "readClipboard": {
                ClipData clip = getSystemService(ClipboardManager.class).getPrimaryClip();
                CharSequence text = clip == null || clip.getItemCount() == 0 ? "" : clip.getItemAt(0).coerceToText(this);
                reply.ok(new JSONObject().put("text", text.toString()));
                break;
            }
            case "bars": {
                int color = Color.parseColor(args.getString("color"));
                boolean dark = args.getBoolean("dark");
                getWindow().setStatusBarColor(color);
                getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
                reply.ok();
                break;
            }
            default:
                reply.fail("unknown");
        }
    }

    private void driveToken(Bridge.Reply reply) {
        Identity.getAuthorizationClient(this).authorize(DriveFiles.request())
                .addOnSuccessListener(auth -> {
                    if (auth.hasResolution() && auth.getPendingIntent() != null) {
                        driveReply = reply;
                        driveConsent.launch(new IntentSenderRequest.Builder(auth.getPendingIntent().getIntentSender()).build());
                    } else {
                        giveToken(auth.getAccessToken(), reply);
                    }
                })
                .addOnFailureListener(e -> reply.fail("failed: " + e.getMessage()));
    }

    private static void giveToken(String token, Bridge.Reply reply) {
        try {
            if (token == null) reply.fail("no-permission");
            else reply.ok(new JSONObject().put("token", token));
        } catch (org.json.JSONException e) {
            reply.fail("failed");
        }
    }
}
