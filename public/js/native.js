// The Android app shows these same pages and adds what only a phone app can do.
// In a browser `isApp` is false and nothing here is used.
const port = window.MatkonNative;
export const isApp = !!port;
export const isAndroidBrowser = !isApp && /Android/i.test(navigator.userAgent);
export const app = { version: '', autoBackup: false };

let nextId = 1;
const waiting = new Map();
const on = {};

export function ask(op, args = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    port.postMessage(JSON.stringify({ id, op, args }));
  });
}
const tell = (op, args) => { if (isApp) ask(op, args).catch(e => console.warn(op, e)); };

if (isApp) {
  port.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.event) { on[m.event]?.(m.data); return; }
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error) w.reject(Object.assign(new Error(m.error), { code: `app/${m.error}` }));
    else w.resolve(m.data);
  };
}
export const ready = isApp ? ask('hello').then(d => Object.assign(app, d)).catch(e => console.warn('hello', e)) : Promise.resolve();

export async function setAutoBackup(v) { await ask('autoBackup', { on: v }); app.autoBackup = v; }
export const keepScreenOn = v => tell('keepAwake', { on: v });
export const setBars = (color, dark) => tell('bars', { color, dark });
export const setAlarm = t => tell('timerSet', { timer: t.nid, end: Math.round(t.end), label: t.label || '' });
// The timer sound chosen on this phone. Apps before 1.5.0 do not have it.
export const hasSound = () => isApp && typeof app.sound === 'string';
export const ringStart = () => tell('ringStart');
export const ringStop = () => tell('ringStop');
export const cancelAlarm = t => tell('timerCancel', { timer: t.nid });

// The phone's dictation, with the same shape as the browser's SpeechRecognition.
class AppSpeech {
  start() {
    on.speech = d => {
      if (d.kind === 'error') this.onerror?.({ error: d.text });
      else if (d.kind === 'end') this.onend?.();
      else {
        const r = [{ transcript: d.text }];
        r.isFinal = d.kind === 'final';
        this.onresult?.({ resultIndex: 0, results: [r] });
      }
    };
    tell('speechStart');
  }
  stop() { tell('speechStop'); }
}
export const Recognition = isApp ? AppSpeech : (window.SpeechRecognition || window.webkitSpeechRecognition);
