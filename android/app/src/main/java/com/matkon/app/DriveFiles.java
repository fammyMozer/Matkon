package com.matkon.app;

import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.common.api.Scope;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Backup files in the user's Google Drive. Same folder and names as public/js/drive.js. */
final class DriveFiles {
    private static final String API = "https://www.googleapis.com/drive/v3/files";
    private static final String UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
    private static final String FOLDER = "Matkon";
    private static final String FOLDER_TYPE = "application/vnd.google-apps.folder";
    private static final int KEEP = 30;

    private DriveFiles() { }

    /** Access only to files that Matkon itself created. */
    static AuthorizationRequest request() {
        return AuthorizationRequest.builder()
                .setRequestedScopes(Collections.singletonList(new Scope("https://www.googleapis.com/auth/drive.file")))
                .build();
    }

    private static String call(String token, String method, String url, String type, String body) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(20000);
            c.setReadTimeout(60000);
            // HttpURLConnection has no PATCH; Google accepts it through this header.
            if ("PATCH".equals(method)) {
                c.setRequestMethod("POST");
                c.setRequestProperty("X-HTTP-Method-Override", "PATCH");
            } else {
                c.setRequestMethod(method);
            }
            c.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", type);
                try (OutputStream out = c.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
            }
            int code = c.getResponseCode();
            if (code < 200 || code > 299) throw new IOException("drive " + code);
            if (code == 204) return "";
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream all = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                for (int n; (n = in.read(buf)) > 0; ) all.write(buf, 0, n);
                return new String(all.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            c.disconnect();
        }
    }

    private static JSONArray find(String token, String query) throws IOException, JSONException {
        String url = API + "?pageSize=200&spaces=drive&orderBy=name%20desc&fields=files(id%2Cname)&q=" + URLEncoder.encode(query, "UTF-8");
        return new JSONObject(call(token, "GET", url, null, null)).getJSONArray("files");
    }

    /** Writes the backup of one day. A second backup on the same day replaces the first. */
    static void write(String token, String date, String content) throws IOException, JSONException {
        JSONArray folders = find(token, "name = '" + FOLDER + "' and mimeType = '" + FOLDER_TYPE + "' and trashed = false");
        String folder = folders.length() > 0 ? folders.getJSONObject(0).getString("id")
                : new JSONObject(call(token, "POST", API + "?fields=id", "application/json; charset=UTF-8",
                        new JSONObject().put("name", FOLDER).put("mimeType", FOLDER_TYPE).toString())).getString("id");

        String name = "matkon-backup-" + date + ".json";
        JSONArray files = find(token, "'" + folder + "' in parents and trashed = false");
        List<String> older = new ArrayList<>();
        String same = null;
        for (int i = 0; i < files.length(); i++) {
            JSONObject f = files.getJSONObject(i);
            if (name.equals(f.getString("name"))) same = f.getString("id");
            else if (f.getString("name").startsWith("matkon-backup-")) older.add(f.getString("id"));
        }
        if (same != null) {
            call(token, "PATCH", UPLOAD + "/" + same + "?uploadType=media", "application/json; charset=UTF-8", content);
        } else {
            String mark = "matkon" + System.currentTimeMillis();
            String meta = new JSONObject().put("name", name).put("mimeType", "application/json")
                    .put("parents", new JSONArray().put(folder)).toString();
            call(token, "POST", UPLOAD + "?uploadType=multipart", "multipart/related; boundary=" + mark,
                    "--" + mark + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + meta
                            + "\r\n--" + mark + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + content
                            + "\r\n--" + mark + "--");
        }
        // The backup is done. Old files that could not be removed now are removed next time.
        for (int i = KEEP - 1; i < older.size(); i++) {
            try {
                call(token, "DELETE", API + "/" + older.get(i), null, null);
            } catch (IOException ignored) { }
        }
    }
}
