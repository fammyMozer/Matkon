package com.matkon.app;

import android.net.Uri;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;

import org.json.JSONException;
import org.json.JSONObject;

/** Messages between the recipe pages and the phone. Only Matkon's own page can use it. */
final class Bridge implements WebViewCompat.WebMessageListener {

    interface Handler {
        void handle(String op, JSONObject args, Reply reply) throws Exception;
    }

    /** The answer to one request. */
    static final class Reply {
        private final JavaScriptReplyProxy proxy;
        private final int id;

        Reply(JavaScriptReplyProxy proxy, int id) {
            this.proxy = proxy;
            this.id = id;
        }

        void ok() {
            ok(new JSONObject());
        }

        void ok(JSONObject data) {
            send("data", data);
        }

        void fail(String code) {
            send("error", code);
        }

        private void send(String key, Object value) {
            try {
                proxy.postMessage(new JSONObject().put("id", id).put(key, value).toString());
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        }
    }

    private final Handler handler;
    private JavaScriptReplyProxy page;

    Bridge(Handler handler) {
        this.handler = handler;
    }

    @Override
    public void onPostMessage(@NonNull WebView view, @NonNull WebMessageCompat message, @NonNull Uri sourceOrigin,
                              boolean isMainFrame, @NonNull JavaScriptReplyProxy replyProxy) {
        if (!isMainFrame || message.getData() == null) return;
        page = replyProxy;
        Reply reply = null;
        try {
            JSONObject msg = new JSONObject(message.getData());
            reply = new Reply(replyProxy, msg.getInt("id"));
            JSONObject args = msg.optJSONObject("args");
            handler.handle(msg.getString("op"), args == null ? new JSONObject() : args, reply);
        } catch (Exception e) {
            if (reply != null) reply.fail("failed: " + e.getMessage());
        }
    }

    /** Something that happened on the phone, not an answer to a request. */
    void event(String name, JSONObject data) {
        if (page == null) return;
        try {
            page.postMessage(new JSONObject().put("event", name).put("data", data).toString());
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }
}
