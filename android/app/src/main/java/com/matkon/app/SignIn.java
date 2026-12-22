package com.matkon.app;

import android.app.Activity;
import android.os.CancellationSignal;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.GoogleAuthProvider;

import org.json.JSONException;
import org.json.JSONObject;

/** Google sign-in. The same sign-in opens the pages and lets the daily backup read the recipes. */
final class SignIn {
    private SignIn() { }

    static void start(Activity activity, Bridge.Reply reply) {
        GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(new GetSignInWithGoogleOption.Builder(
                        activity.getString(R.string.default_web_client_id)).build())
                .build();
        CredentialManager.create(activity).getCredentialAsync(activity, request, new CancellationSignal(),
                ContextCompat.getMainExecutor(activity),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse response) {
                        finish(response.getCredential(), reply);
                    }

                    @Override
                    public void onError(@NonNull GetCredentialException e) {
                        reply.fail(e instanceof GetCredentialCancellationException ? "cancelled"
                                : "failed: " + e.getType() + " " + e.getMessage());
                    }
                });
    }

    private static void finish(Credential credential, Bridge.Reply reply) {
        if (!(credential instanceof CustomCredential)
                || !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
            reply.fail("failed: credential type");
            return;
        }
        String idToken = GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken();
        FirebaseAuth.getInstance().signInWithCredential(GoogleAuthProvider.getCredential(idToken, null))
                .addOnSuccessListener(r -> {
                    try {
                        reply.ok(new JSONObject().put("idToken", idToken));
                    } catch (JSONException e) {
                        reply.fail("failed");
                    }
                })
                .addOnFailureListener(e -> reply.fail("failed: " + e.getMessage()));
    }

    static void out(Activity activity) {
        FirebaseAuth.getInstance().signOut();
        CredentialManager.create(activity).clearCredentialStateAsync(new ClearCredentialStateRequest(),
                new CancellationSignal(), ContextCompat.getMainExecutor(activity),
                new CredentialManagerCallback<Void, ClearCredentialException>() {
                    @Override
                    public void onResult(Void unused) { }

                    @Override
                    public void onError(@NonNull ClearCredentialException e) { }
                });
    }
}
