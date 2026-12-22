package com.matkon.app;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;

/** Dictation in Hebrew. The page gets the words as events. */
final class Speech implements RecognitionListener {
    private final Context ctx;
    private final Bridge bridge;
    private SpeechRecognizer recognizer;

    Speech(Context ctx, Bridge bridge) {
        this.ctx = ctx;
        this.bridge = bridge;
    }

    void start() {
        if (!SpeechRecognizer.isRecognitionAvailable(ctx)) {
            report("error", "service-not-allowed");
            return;
        }
        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(ctx);
            recognizer.setRecognitionListener(this);
        }
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "he-IL");
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        recognizer.startListening(i);
    }

    void stop() {
        if (recognizer != null) recognizer.stopListening();
    }

    void destroy() {
        if (recognizer != null) recognizer.destroy();
        recognizer = null;
    }

    void report(String kind, String text) {
        try {
            bridge.event("speech", new JSONObject().put("kind", kind).put("text", text));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String first(Bundle b) {
        ArrayList<String> list = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return list == null || list.isEmpty() ? "" : list.get(0);
    }

    @Override
    public void onPartialResults(Bundle partial) {
        report("partial", first(partial));
    }

    @Override
    public void onResults(Bundle results) {
        report("final", first(results));
        report("end", "");
    }

    @Override
    public void onError(int error) {
        // Silence simply ends this round; the page starts the next one while recording.
        boolean quiet = error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT;
        if (!quiet) report("error", "code-" + error);
        report("end", "");
    }

    @Override public void onReadyForSpeech(Bundle params) { }
    @Override public void onBeginningOfSpeech() { }
    @Override public void onRmsChanged(float rms) { }
    @Override public void onBufferReceived(byte[] buffer) { }
    @Override public void onEndOfSpeech() { }
    @Override public void onEvent(int type, Bundle params) { }
}
