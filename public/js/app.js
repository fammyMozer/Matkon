import { VERSION, ANDROID_VERSION, APK_URL, OWNER_EMAIL, APP_URL, INSTALL_URL, EMAILJS, GROUPS, DESSERTS, NOT_IN_FILTER } from './config.js';
import {
  isApp, isAndroidBrowser, app as phone, ready as phoneReady, ask, setAutoBackup, keepScreenOn, setBars, setAlarm, cancelAlarm, Recognition, hasSound, ringStart, ringStop
} from './native.js';
import {
  state, onChange, login, logout, watchAuth, isAdmin, sortedRecipes, saveRecipe,
  deleteRecipe, saveCategories, renameCategory, removeCategory, addAllowed,
  updateAllowed, removeAllowed, saveMyName, saveTheme,
  shareRecipe, shareAll, acceptItem, declineItem, appUsers, isAppUser, isChangedLocally, contentOf,
  deviceCopy, setDeviceCopy, TRASH_DAYS, watchTrash, restoreFromTrash, deleteForever,
  backupDue, backupNow, driveBackups, openBackup, restoreRecipes,
  groupOf, categoriesIn, knownTools, saveProduct, setGood,
  sortedLists, createList, saveList, deleteList, addToList, saveLine, orderLines,
  cookState, cookingNow, saveCooking, endCooking
} from './store.js';
import { esc, ingredientHtml, normalize, parseRecipes, fixQuantity, sortHe, stepHtml, safeLink, linksOf, linkLine, recipesToText, DETAILS, detailLines, splitTools } from './text.js';
import { parseQuery, partMatches, splitNames, DEFAULT_PRODUCTS } from './products.js';

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const appEl = $('#app');

// ---------- small UI helpers ----------

function toast(msg, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
}

// buttons: [{label, value, kind}] ; resolves with the value of the pressed button
function modal({ title = '', text = '', buttons = [], input = null }) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        ${title ? `<h2>${esc(title)}</h2>` : ''}
        ${text ? `<p>${esc(text)}</p>` : ''}
        ${input ? `<input class="field" type="${input.type || 'text'}" value="${esc(input.value || '')}" placeholder="${esc(input.placeholder || '')}" dir="auto">` : ''}
        <div class="modal-actions">
          ${buttons.map((b, i) => `<button class="btn ${b.kind || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const inp = $('input', wrap);
    if (inp) { inp.focus(); inp.select(); }
    const done = v => { wrap.remove(); resolve(v); };
    wrap.addEventListener('click', e => {
      if (e.target === wrap) return done(null);
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      const btn = buttons[+b.dataset.i];
      if (inp && btn.value === true) return done(inp.value.trim());
      done(btn.value);
    });
    if (inp) inp.addEventListener('keydown', e => { if (e.key === 'Enter') done(inp.value.trim()); });
  });
}
const confirmBox = (title, text, yes = 'אישור', kind = 'primary') =>
  modal({ title, text, buttons: [{ label: yes, value: true, kind }, { label: 'ביטול', value: false }] });
const promptBox = (title, value = '', placeholder = '') =>
  modal({ title, input: { value, placeholder }, buttons: [{ label: 'אישור', value: true, kind: 'primary' }, { label: 'ביטול', value: null }] });

function autoGrow(el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; }

// ---------- screen-awake lock (cooking mode) ----------

let wakeLock = null;
let wantWake = false;
async function keepAwake(on) {
  if (isApp) { if (on !== wantWake) keepScreenOn(on); wantWake = on; return; }
  wantWake = on;
  try {
    if (on && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      if (!wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch (e) { console.warn('wake lock', e); }
}
document.addEventListener('visibilitychange', () => { if (wantWake) keepAwake(true); });

// ---------- install as an app ----------

let installEvent = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installEvent = e;
  const h = location.hash || '#/';
  if (h === '#/' || h === '#' || h === '#/settings') route();
});
window.addEventListener('appinstalled', () => { installEvent = null; toast('האפליקציה הותקנה'); });
async function doInstall() {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice;
  installEvent = null;
  route();
}
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
const appOutdated = () => isApp && !!phone.version && newer(ANDROID_VERSION, phone.version);
function installBar() {
  if (isApp) return appOutdated()
    ? `<div class="install-bar"><span>יש גרסה חדשה של אפליקציית Matkon</span><span><a class="btn primary small" href="${APK_URL}" target="_blank">עדכון</a></span></div>` : '';
  if (localStorage.getItem('hideInstall') === '1') return '';
  if (isAndroidBrowser) return `<div class="install-bar"><span>יש אפליקציה של Matkon לטלפון, עם גיבוי יומי אוטומטי</span><span><a class="btn primary small" href="${INSTALL_URL}">התקנה</a> <button class="btn small" data-hide-install>לא עכשיו</button></span></div>`;
  return installEvent ? '<div class="install-bar"><span>אפשר להתקין את Matkon כאפליקציה במחשב</span><span><button class="btn primary small" data-install>התקנה</button> <button class="btn small" data-hide-install>לא עכשיו</button></span></div>' : '';
}
document.addEventListener('click', e => {
  if (e.target.closest('[data-install]')) doInstall();
  if (e.target.closest('[data-hide-install]')) { localStorage.setItem('hideInstall', '1'); e.target.closest('.install-bar').remove(); }
});

// ---------- recent ----------

function getRecent() { try { return JSON.parse(localStorage.getItem('recent') || '[]'); } catch { return []; } }
function pushRecent(id) {
  const list = [id, ...getRecent().filter(x => x !== id)].slice(0, 6);
  try { localStorage.setItem('recent', JSON.stringify(list)); } catch { /* ignore */ }
}

// ---------- look: light / dark mode and main color ----------

const PALETTE = {
  terracotta: { label: 'כתום', light: ['#b5532f', '#f6e3d9'], dark: ['#e07a52', '#3d2a21'] },
  olive: { label: 'ירוק', light: ['#4f7a3a', '#e3eddb'], dark: ['#8fc472', '#26331f'] },
  blue: { label: 'כחול', light: ['#2f62b5', '#dde6f6'], dark: ['#7aa5ec', '#1f2a3d'] },
  purple: { label: 'סגול', light: ['#7a4bb0', '#ebe0f5'], dark: ['#b48ce6', '#2f2440'] },
  rose: { label: 'ורוד', light: ['#b5406f', '#f6dde7'], dark: ['#e882ab', '#3d2130'] },
  teal: { label: 'טורקיז', light: ['#1f7f80', '#d6eeee'], dark: ['#5fc4c4', '#1a3333'] }
};
const DEFAULT_THEME = { mode: 'system', color: 'terracotta' };
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
let theme = (() => { try { return { ...DEFAULT_THEME, ...JSON.parse(localStorage.getItem('theme') || '{}') }; } catch { return { ...DEFAULT_THEME }; } })();

function applyTheme(t) {
  theme = { ...DEFAULT_THEME, ...(t || {}) };
  if (!PALETTE[theme.color]) theme.color = DEFAULT_THEME.color;
  const root = document.documentElement;
  if (theme.mode === 'system') delete root.dataset.mode; else root.dataset.mode = theme.mode;
  const dark = theme.mode === 'dark' || (theme.mode === 'system' && darkQuery.matches);
  const [accent, soft] = PALETTE[theme.color][dark ? 'dark' : 'light'];
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-soft', soft);
  root.style.setProperty('--accent-text', dark ? '#1b1715' : '#ffffff');
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = dark ? '#1b1715' : PALETTE[theme.color].light[0];
  setBars(dark ? '#1b1715' : '#fbf7f2', dark);
  try { localStorage.setItem('theme', JSON.stringify(theme)); } catch { /* ignore */ }
}
darkQuery.addEventListener('change', () => applyTheme(theme));
applyTheme(theme);

// ---------- invitations ----------

function inviteText(toName, fromName, email) {
  const subject = 'הוזמנת ל־Matkon';
  const body = [
    toName ? `היי ${toName},` : 'היי,',
    '',
    `${fromName || 'מנהל/ת האפליקציה'} הוסיף/ה אותך ל־Matkon. כל המתכונים במקום אחד, עם חיפוש לפי שם או רכיב ומצב הכנה נוח למטבח.`,
    '',
    'איך מתחילים:',
    `1. פותחים בטלפון את הקישור: ${INSTALL_URL}`,
    '2. מורידים ומתקינים את האפליקציה, לפי ההסבר שבדף.',
    `3. נכנסים עם חשבון ה־Google של הכתובת הזו: ${email}`,
    '',
    `אפשר להיכנס גם מהמחשב: ${APP_URL}`,
    '',
    'בתיאבון!',
    fromName || ''
  ].join('\n');
  return { subject, body };
}

async function sendInvite(u) {
  const from = state.profile.name || '';
  const { subject, body } = inviteText(u.name, from, u.email);
  if (EMAILJS.serviceId && EMAILJS.templateId && EMAILJS.publicKey) {
    try {
      const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service_id: EMAILJS.serviceId, template_id: EMAILJS.templateId, user_id: EMAILJS.publicKey,
          template_params: {
            to_email: u.email, to_name: u.name || '', from_name: from, subject, message: body,
            message_html: rtlHtml(body), app_link: APP_URL
          }
        })
      });
      if (res.ok) { toast('ההזמנה נשלחה'); return; }
      console.warn('emailjs', res.status, await res.text());
    } catch (e) { console.warn('emailjs', e); }
    toast('השליחה האוטומטית לא הצליחה. נפתחת אפליקציית המייל.');
  }
  openMail(u.email, subject, body);
}


// ---------- mail helpers (right-to-left) ----------

// Plain-text mail: each line is wrapped in right-to-left marks, so Hebrew mixed
// with English and numbers keeps its word order in any mail app.
const RLE = '\u202B', PDF = '\u202C';
const rtlText = text => text.split('\n').map(l => (l ? RLE + l + PDF : l)).join('\n');
const rtlHtml = text => `<div dir="rtl" style="direction:rtl;text-align:right;font-family:Arial,sans-serif;font-size:15px;line-height:1.6">${esc(text).replace(/\n/g, '<br>')}</div>`;
function openMail(to, subject, body) {
  location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(rtlText(body))}`;
}

function recipeAsText(r) {
  const lines = [r.title];
  if (r.source) lines.push(r.source);
  if (r.yield) lines.push(`כמות: ${r.yield}`);
  lines.push(...detailLines(r));
  const lastIng = (r.sections || []).findLastIndex(s => (s.ingredients || []).length);
  const tools = (r.tools || []).length ? `צריך עוד: ${r.tools.join(', ')}` : '';
  if (tools && lastIng < 0) lines.push(tools);
  (r.sections || []).forEach((s, si) => {
    lines.push('');
    if (s.title) lines.push(`${s.title}:`);
    if ((s.ingredients || []).length) { if (!s.title) lines.push('מצרכים:'); s.ingredients.forEach(x => lines.push(`- ${x}`)); }
    if (tools && si === lastIng) lines.push('', tools);
    if ((s.steps || []).length) { lines.push(''); if (!s.title || s.ingredients?.length) lines.push('אופן ההכנה:'); s.steps.forEach((x, i) => lines.push(`${i + 1}. ${x}`)); }
  });
  const links = linksOf(r);
  if (links.length) lines.push('', ...links.map((l, i) => linkLine(l.name || i ? l : { ...l, name: 'מקור' })));
  lines.push('', '', `נשלח מ־Matkon: ${APP_URL}`);
  return lines.join('\n');
}

// ---------- sharing ----------

// r: a recipe, or null to share all recipes
async function openShare(r) {
  const users = appUsers();
  const label = u => u.name || u.email;
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
    <h2>${r ? `שיתוף "${esc(r.title)}"` : 'שיתוף כל המתכונים'}</h2>
    ${users.length ? `<p class="muted small">משתמשי Matkon:</p><div class="chips wrap">${users.map(u => `<button class="chip" data-to="${esc(u.email)}">${esc(label(u))}</button>`).join('')}</div>` : ''}
    ${r ? `<p class="muted small">או כתובת מייל:</p><input class="field" type="email" dir="ltr" placeholder="name@gmail.com">` : ''}
    <p class="muted small" id="share-state"></p>
    <div class="modal-actions">${r ? '<button class="btn primary" data-send>שליחה</button>' : ''}<button class="btn" data-close>סגירה</button></div>
  </div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  const send = async email => {
    email = (email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('כתובת המייל לא תקינה');
    if (email === state.email) return toast('זו הכתובת שלך');
    const who = users.find(u => u.email === email);
    const st = $('#share-state', wrap);
    $$('button', wrap).forEach(b => { b.disabled = true; });
    try {
      if (!r) {
        if (!isAppUser(email)) { toast('אפשר לשתף את כל המתכונים רק עם משתמשי Matkon'); return; }
        const n = await shareAll(email, (d, t) => { st.textContent = `מכין ${d} מתוך ${t}…`; });
        close();
        toast(`${n} מתכונים נשלחו ל${who ? '־' + label(who) : '־' + email}. הם יתווספו אצלו/ה אחרי אישור.`, 4000);
      } else if (isAppUser(email)) {
        await shareRecipe(r, email);
        close();
        toast(`המתכון נשלח ל־${who ? label(who) : email}. הוא יתווסף אצלו/ה אחרי אישור.`, 3500);
      } else {
        close();
        if (await confirmBox('שליחה במייל', `${email} עוד לא משתמש/ת ב־Matkon. לשלוח את המתכון כטקסט במייל?`, 'שליחה במייל')) {
          openMail(email, `מתכון: ${r.title}`, recipeAsText(r));
        }
      }
    } catch (e) {
      console.error(e);
      toast('השיתוף לא הצליח. בדקו את החיבור ונסו שוב.');
    } finally {
      $$('button', wrap).forEach(b => { b.disabled = false; });
    }
  };
  wrap.addEventListener('click', e => {
    if (e.target === wrap || e.target.closest('[data-close]')) return close();
    const chip = e.target.closest('[data-to]');
    if (chip) return send(chip.dataset.to);
    if (e.target.closest('[data-send]')) send($('input', wrap).value);
  });
}

// ---------- inbox: recipes and updates shared with me ----------

function changesHtml(oldC, newC) {
  const rows = [];
  const lines = c => [...linksOf(c).map(linkLine), ...detailLines(c), ...((c.tools || []).length ? [`צריך עוד: ${c.tools.join(', ')}`] : []), ...(c.sections || []).flatMap(s => [...(s.title ? [`[${s.title}]`] : []), ...s.ingredients, ...s.steps])];
  if ((oldC.title || '') !== (newC.title || '')) rows.push(`<li class="del">${esc(oldC.title)}</li><li class="add">${esc(newC.title)}</li>`);
  ['source', 'yield'].forEach(k => { if ((oldC[k] || '') !== (newC[k] || '')) rows.push(`${oldC[k] ? `<li class="del">${esc(oldC[k])}</li>` : ''}${newC[k] ? `<li class="add">${esc(newC[k])}</li>` : ''}`); });
  const a = lines(oldC), b = lines(newC);
  const setA = new Set(a), setB = new Set(b);
  a.filter(x => !setB.has(x)).forEach(x => rows.push(`<li class="del">${esc(x)}</li>`));
  b.filter(x => !setA.has(x)).forEach(x => rows.push(`<li class="add">${esc(x)}</li>`));
  return rows.length ? `<ul class="diff">${rows.join('')}</ul>` : '<p class="muted small">אין הבדל בתוכן.</p>';
}

function renderInbox() {
  const local = id => [...state.recipes.values()].find(r => r.shareId === id);
  // An update to a recipe that is still waiting to be added is folded into that offer.
  const offered = new Set(state.inbox.flatMap(x => (x.type === 'recipe' ? [x.shareId] : x.type === 'all' ? x.items.map(y => y.shareId) : [])));
  const items = state.inbox.filter(x => !(x.type === 'update' && offered.has(x.shareId) && !local(x.shareId)));
  shell({
    back: '#/',
    title: 'הודעות',
    body: items.length ? items.map(it => {
      const from = `${esc(it.fromName || it.fromEmail)}</b> <bdi dir="ltr" class="muted small">${esc(it.fromEmail)}</bdi><b>`;
      if (it.type === 'all') return `<div class="card" data-item="${esc(it.id)}">
        <p><b>${from}</b> שיתף/ה איתך את כל המתכונים שלו/ה (<bdi>${it.count}</bdi>).</p>
        <p class="muted small">מתכונים שכבר יש לך לא יתווספו פעמיים.</p>
        <div class="row-btns"><button class="btn primary" data-accept>הוספת הכול</button><button class="btn" data-decline>לא תודה</button></div></div>`;
      if (it.type === 'recipe') return `<div class="card" data-item="${esc(it.id)}">
        <p><b>${from}</b> שיתף/ה איתך את המתכון <b>"${esc(it.title)}"</b>.</p>
        <div class="row-btns"><button class="btn" data-view>הצגה</button><button class="btn primary" data-accept>הוספה</button><button class="btn" data-decline>לא תודה</button></div></div>`;
      const mine = local(it.shareId);
      return `<div class="card" data-item="${esc(it.id)}">
        <p><b>${from}</b> עדכן/ה את המתכון <b>"${esc(it.title)}"</b>.</p>
        ${mine && isChangedLocally(mine) ? '<p class="warn">שינית את המתכון הזה אצלך. העדכון יחליף את השינויים שלך. הקטגוריות וההערות שלך יישארו.</p>' : ''}
        ${!mine ? '<p class="muted small">המתכון כבר לא נמצא אצלך. אישור יוסיף אותו מחדש.</p>' : ''}
        <details><summary>מה השתנה?</summary>${changesHtml(mine ? contentOf(mine) : {}, it.content)}</details>
        <div class="row-btns"><button class="btn primary" data-accept>עדכון</button><button class="btn" data-decline>להשאיר כמו שהוא</button></div></div>`;
    }).join('') : '<p class="empty muted">אין הודעות חדשות.</p>'
  });
  $('.content').addEventListener('click', async e => {
    const card = e.target.closest('[data-item]');
    if (!card) return;
    const it = state.inbox.find(x => x.id === card.dataset.item);
    if (!it) return;
    if (e.target.closest('[data-view]')) {
      const w = document.createElement('div');
      w.className = 'modal-wrap';
      w.innerHTML = `<div class="modal preview"><article class="recipe">${recipeBody({ ...it.content, categories: [] })}</article><div class="modal-actions"><button class="btn primary">סגירה</button></div></div>`;
      document.body.appendChild(w);
      w.addEventListener('click', ev => { if (ev.target === w || ev.target.closest('button')) w.remove(); });
      return;
    }
    const accept = e.target.closest('[data-accept]'), decline = e.target.closest('[data-decline]');
    if (!accept && !decline) return;
    $$('button', card).forEach(b => { b.disabled = true; });
    try {
      if (accept) { await acceptItem(it); toast(it.type === 'update' ? 'המתכון עודכן' : 'נוסף למתכונים שלך'); }
      else { await declineItem(it); }
    } catch (err) {
      console.error(err);
      toast('הפעולה לא הצליחה. נסו שוב.');
      $$('button', card).forEach(b => { b.disabled = false; });
    }
  });
}

// ---------- timers ----------

const timers = [];
let tickHandle = null, alarmCtx = null, alarmLoop = null;
const timersEl = document.createElement('div');
timersEl.className = 'timers';
document.body.appendChild(timersEl);

function minutesLabel(m) {
  if (m < 1) return `${Math.round(m * 60)} שניות`;
  if (m % 60 === 0 && m >= 60) return m === 60 ? 'שעה' : m === 120 ? 'שעתיים' : `${m / 60} שעות`;
  return m === 1 ? 'דקה' : `${m} דקות`;
}
const fmt = ms => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(x).padStart(2, '0')}`;
};

// Running timers survive a restart of the app.
function keepTimers() { try { localStorage.setItem('timers', JSON.stringify(timers.filter(t => !t.done))); } catch { /* ignore */ } }
function loadTimers() {
  try {
    JSON.parse(localStorage.getItem('timers') || '[]').forEach(t => { if (t.paused || t.end > Date.now()) timers.push(t); });
  } catch { /* ignore */ }
  keepTimers();
  if (timers.length) { tick(); if (!tickHandle) tickHandle = setInterval(tick, 500); }
}

function startTimer(minutes, label) {
  const ms = minutes * 60000;
  const t = { id: Date.now() + Math.random(), nid: Math.floor(Math.random() * 2e9) + 1, label, total: ms, end: Date.now() + ms, left: ms, paused: false, done: false };
  timers.push(t);
  keepTimers();
  setAlarm(t);
  toast(`טיימר של ${minutesLabel(minutes)} הופעל`);
  drawTimers();
  if (!tickHandle) tickHandle = setInterval(tick, 500);
}
function tick() {
  if (isApp && document.hidden) return;   // the phone itself rings when the app is not on the screen
  const now = Date.now();
  timers.forEach(t => {
    if (!t.paused && !t.done) {
      t.left = t.end - now;
      if (t.left <= 0) { t.done = true; keepTimers(); ring(t, isApp && t.left < -5000); }
    }
  });
  drawTimers();
  if (!timers.length) { clearInterval(tickHandle); tickHandle = null; }
}
// A small tag among the icons at the top, with the timer that ends first; a touch opens them all.
// A timer that ended is always in full.
let timersOpen = false, timersDrawn = '';
function drawTimers() {
  const live = timers.filter(t => !t.done).sort((a, b) => a.paused - b.paused || a.left - b.left);
  if (!live.length) timersOpen = false;
  const full = timers.filter(t => t.done || timersOpen);
  const key = JSON.stringify([timersOpen, full.map(t => [t.id, t.done, t.paused]), live.length]);
  // Drawn again only when something other than the time changed, so a touch is never lost.
  if (key !== timersDrawn) {
    timersDrawn = key;
    timersEl.innerHTML = full.map(t => `
    <div class="timer ${t.done ? 'done' : ''}" data-t="${t.id}">
      <span class="t-time" dir="ltr"></span>
      <span class="t-label">${esc(t.label || '')}</span>
      ${t.done ? '' : `<button class="mini" data-pause aria-label="${t.paused ? 'המשך' : 'השהיה'}">${t.paused ? '▶' : '❚❚'}</button>`}
      <button class="mini" data-stop aria-label="עצירה">${ICON.x}</button>
    </div>`).join('');
    const slot = $('.timer-slot');
    if (slot) slot.innerHTML = live.length ? `<button class="timer-tag" data-timers aria-expanded="${timersOpen}" aria-label="הצגת הטיימרים"><span dir="ltr"></span>${live.length > 1 ? `<small dir="ltr">+${live.length - 1}</small>` : ''}</button>` : '';
  }
  full.forEach(t => { $(`[data-t="${t.id}"] .t-time`, timersEl).textContent = t.done ? '0:00' : fmt(t.left); });
  const tag = $('.timer-tag span');
  if (tag && live.length) { tag.textContent = fmt(live[0].left); tag.parentElement.classList.toggle('paused', !!live[0].paused); }
}
timersEl.addEventListener('click', e => {
  const el = e.target.closest('[data-t]');
  if (!el) return;
  const i = timers.findIndex(t => String(t.id) === el.dataset.t);
  if (i < 0) return;
  const t = timers[i];
  if (e.target.closest('[data-stop]')) { timers.splice(i, 1); cancelAlarm(t); if (!timers.some(x => x.done)) silence(); }
  else if (e.target.closest('[data-pause]')) {
    if (t.paused) { t.end = Date.now() + t.left; t.paused = false; setAlarm(t); } else { t.left = t.end - Date.now(); t.paused = true; cancelAlarm(t); }
  }
  keepTimers();
  drawTimers();
});
// The tag opens and closes the timers; a touch anywhere else closes them.
document.addEventListener('click', e => {
  if (e.target.closest('[data-timers]')) timersOpen = !timersOpen;
  else if (!timersOpen || e.target.closest('.timers')) return;
  else { timersOpen = false; if (e.target.closest('.content')) { e.stopPropagation(); e.preventDefault(); } }   // only closes, marks nothing
  drawTimers();
}, true);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && timers.length) tick(); });

function beep() {
  try {
    alarmCtx = alarmCtx || new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25, 0.5].forEach(d => {
      const o = alarmCtx.createOscillator(), g = alarmCtx.createGain();
      o.frequency.value = 880; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, alarmCtx.currentTime + d);
      g.gain.exponentialRampToValueAtTime(0.4, alarmCtx.currentTime + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, alarmCtx.currentTime + d + 0.2);
      o.connect(g).connect(alarmCtx.destination);
      o.start(alarmCtx.currentTime + d); o.stop(alarmCtx.currentTime + d + 0.22);
    });
  } catch { /* no sound */ }
  if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
}
// quiet: the phone already rang for it while the app was closed.
function ring(t, quiet) {
  if (!quiet && hasSound()) ringStart();
  else if (!quiet) { beep(); if (!alarmLoop) alarmLoop = setInterval(beep, 1500); }
  modal({ title: '⏰ הזמן עבר', text: `הטיימר של ${minutesLabel(Math.round(t.total / 60000 * 100) / 100)}${t.label ? ` (${t.label})` : ''} הסתיים.`, buttons: [{ label: 'עצירה', value: true, kind: 'primary' }] })
    .then(() => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); if (!timers.some(x => x.done)) silence(); drawTimers(); });
}
function silence() { if (hasSound()) ringStop(); if (alarmLoop) { clearInterval(alarmLoop); alarmLoop = null; } }

// ---------- router ----------

let view = null;           // current view object {dirty(), save()}
let lastHash = location.hash || '#/';
let redraw = null;         // set by the list screens: draws them again when the data changes

function go(hash) { location.hash = hash; }

window.addEventListener('hashchange', async () => {
  const next = location.hash || '#/';
  if (view && view.dirty && view.dirty()) {
    history.replaceState(null, '', lastHash);
    const choice = await modal({
      title: 'יש שינויים שלא נשמרו',
      text: 'לשמור את השינויים לפני היציאה?',
      buttons: [
        { label: 'שמירה', value: 'save', kind: 'primary' },
        { label: 'יציאה בלי שמירה', value: 'discard', kind: 'danger' },
        { label: 'המשך עריכה', value: null }
      ]
    });
    if (choice === 'save') { if (await view.save()) { view = null; go(next); } else freshHome = false; return; }
    if (choice === 'discard') { view.discard && view.discard(); view = null; go(next); } else freshHome = false;
    return;
  }
  route();
});

window.addEventListener('beforeunload', e => {
  if (view && view.dirty && view.dirty()) { e.preventDefault(); e.returnValue = ''; }
});

function route() {
  const from = lastHash;
  lastHash = location.hash || '#/';
  rememberWay(from, lastHash);
  redraw = null;
  const parts = lastHash.replace(/^#\/?/, '').split('/').filter(Boolean);
  keepAwake(false);
  document.body.classList.remove('cooking');
  view = null;
  window.scrollTo(0, 0);

  if (!state.user) return renderLogin();
  if (!state.role) return renderNoAccess();

  const [a, b, c] = parts;
  if (!a) return renderHome();
  if (a === 'r' && b && !c) return renderRecipe(b);
  if (a === 'r' && b && c === 'cook') return renderCook(b);
  if (a === 'r' && b && c === 'edit') return renderEdit(b);
  if (a === 'lists') return renderLists();
  if (a === 'list' && !b) return openCurrentList();
  if (a === 'list' && c === 'add') return renderPick(b);
  if (a === 'list') return renderList(b, from === `#/list/${b}/add`);
  if (a === 'new') return renderEdit(null);
  if (a === 'add' && !b) return renderAdd();
  if (a === 'add' && b === 'paste') return renderPaste(false);
  if (a === 'add' && b === 'voice') return renderPaste(true);
  if (a === 'categories') return renderCategories();
  if (a === 'products') return renderProducts();
  if (a === 'users' && isAdmin()) return renderUsers();
  if (a === 'settings') return renderSettings();
  if (a === 'inbox') return renderInbox();
  if (a === 'mark') return renderMark();
  if (a === 'trash') return renderTrash();
  if (a === 'backup') return renderBackup();
  if (a === 'help') return renderHelp();
  return renderHome();
}

// The way back from a recipe: to the list it was opened from, or to the main screen.
const cameFrom = new Map(), cookFrom = new Map();   // recipe id -> address
function rememberWay(from, to) {
  const m = to.match(/^#\/r\/([^/]+)(\/cook)?$/);
  if (!m) return;
  const list = /^#\/list\/[^/]+$/.test(from) ? from : null;
  if (list) (m[2] ? cookFrom : cameFrom).set(m[1], list);
  else if (m[2] && from === `#/r/${m[1]}`) cookFrom.delete(m[1]);
  else if (!m[2] && !from.startsWith('#/r/')) cameFrom.delete(m[1]);
}

const listBtn = () => (/^#\/lists?(\/[^/]+)?$/.test(location.hash) ? '' : `<button class="icon-btn" data-go="#/list" aria-label="רשימת ההכנה" title="רשימת ההכנה">${ICON.list}</button>`);

function shell({ title = 'Matkon', back = null, actions = '', body = '', fab = false, cls = '' }) {
  appEl.className = cls;
  appEl.innerHTML = `
    <header class="top">
      ${back ? `<div class="nav-btns">
        <button class="icon-btn" data-go="${esc(back)}" aria-label="חזרה">${ICON.back}</button>
        <button class="icon-btn" data-go="#/" data-home aria-label="מסך הפתיחה">${ICON.home}</button>
        ${listBtn()}
        ${location.hash.startsWith('#/settings') ? '' : `<button class="icon-btn" data-go="#/settings" aria-label="הגדרות">${ICON.gear}</button>`}
        ${location.hash.startsWith('#/help') ? '' : `<button class="icon-btn" data-go="#/help" aria-label="עזרה">${ICON.help}</button>`}
      </div>` : '<span class="logo">Matkon</span>'}
      <h1 class="top-title">${back ? esc(title) : ''}</h1>
      <span class="timer-slot"></span>
      <div class="top-actions">${actions}</div>
    </header>
    <main class="content">${body}</main>
    ${fab ? `<button class="fab" data-go="#/add" aria-label="הוספת מתכון">${ICON.plus}</button>` : ''}`;
  timersDrawn = '';
  drawTimers();
}

appEl.addEventListener('click', e => {
  const g = e.target.closest('[data-go]');
  if (g) { e.preventDefault(); freshHome = g.hasAttribute('data-home'); go(g.dataset.go); }
});

const ICON = {
  back: '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="28" height="28"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  gear: '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.49.49 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 00-.48-.41h-3.84a.47.47 0 00-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 00-.59.22L2.74 8.87a.47.47 0 00.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.47.47 0 00-.12-.61l-2.01-1.58zM12 15.6a3.6 3.6 0 110-7.2 3.6 3.6 0 010 7.2z"/></svg>',
  home: '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 10.5L12 4l8 6.5V20h-5.5v-6h-5v6H4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  help: '<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.6 9.4a2.5 2.5 0 014.9.7c0 1.7-2.5 2.2-2.5 3.9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="17.2" r="1.2" fill="currentColor"/></svg>',
  list: '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M3.5 6.5l1.6 1.6L8 5M3.5 12.5l1.6 1.6L8 11M3.5 18.5l1.6 1.6L8 17M11.5 6.5h9M11.5 12.5h9M11.5 18.5h9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 6.5h16V20H4zM4 10.5h16M8 3.5v5M16 3.5v5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  share: '<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="18" cy="5.5" r="2.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="6" cy="12" r="2.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18" cy="18.5" r="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8.2 10.8l7.6-4M8.2 13.2l7.6 4" stroke="currentColor" stroke-width="2"/></svg>',
  timer: '<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="13.5" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 9.5v4l2.5 2M9.5 2.8h5M12 2.8V6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  inbox: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M3.5 13.5l2.6-7.2A1.5 1.5 0 017.5 5.3h9a1.5 1.5 0 011.4 1l2.6 7.2V19a1 1 0 01-1 1h-15a1 1 0 01-1-1z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M3.5 13.5H8l1.5 2.5h5l1.5-2.5h4.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.5 15.5L20 20" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  mic: '<svg viewBox="0 0 24 24" width="28" height="28"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  swap: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M7 7h11l-3-3M17 17H6l3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  eye: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.9"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};

// ---------- login / no access ----------

function renderLogin() {
  appEl.className = 'center-screen';
  appEl.innerHTML = `
    <div class="login">
      <img src="./icons/icon-192.png" alt="" width="96" height="96">
      <h1>Matkon</h1>
      <p>המתכונים של המשפחה</p>
      <button class="btn primary big" id="login">כניסה עם Google</button>
      <p class="muted small">גרסה <bdi>${VERSION}</bdi></p>
    </div>`;
  $('#login').onclick = async () => {
    try { await login(); } catch (e) {
      console.error(e);
      if (e.code === 'app/cancelled') return;
      toast(isApp ? `הכניסה לא הצליחה. ${e.message}` : 'הכניסה לא הצליחה. נסו שוב.', isApp ? 8000 : 2600);
    }
  };
}

function renderNoAccess() {
  appEl.className = 'center-screen';
  appEl.innerHTML = `
    <div class="login">
      <h1>אין עדיין הרשאה</h1>
      <p>החשבון <bdi dir="ltr">${esc(state.email)}</bdi> עוד לא אושר לשימוש באפליקציה.</p>
      <p>אפשר לבקש ממנהל/ת האפליקציה להוסיף אותו.</p>
      <button class="btn" id="logout">יציאה מהחשבון</button>
    </div>`;
  $('#logout').onclick = () => logout();
}

// ---------- home: search and browse ----------

const stored = (k, d) => { try { return JSON.parse(sessionStorage.getItem(k)) ?? d; } catch { return d; } };
const home = {
  q: sessionStorage.getItem('q') || '',
  partial: sessionStorage.getItem('partial') === '1',
  sel: stored('sel', {}),      // group id -> chosen values
  open: false,                 // the filter window
  list: ''                     // the list that is open in it
};
function saveHome() {
  sessionStorage.setItem('q', home.q);
  sessionStorage.setItem('partial', home.partial ? '1' : '');
  sessionStorage.setItem('sel', JSON.stringify(home.sel));
}

// Green, orange or grey: what is known about the recipe. A note for next time comes first.
const STATUS = { good: 'מוכר ומוצלח', fix: 'מצריך שיפור', none: 'עוד לא הוגדר' };
const statusOf = r => ((r.notes || '').trim() ? 'fix' : r.good ? 'good' : 'none');
const dot = r => `<span class="dot ${statusOf(r)}" role="img" aria-label="${STATUS[statusOf(r)]}" title="${STATUS[statusOf(r)]}"></span>`;

// Marks as known and good, or takes the mark off. With a note for next time, asks first.
async function toggleGood(r) {
  const was = statusOf(r);
  if (was === 'fix' && !await confirmBox('השיפור הצליח?', `המתכון יסומן "${STATUS.good}", וההערה לפעם הבאה תימחק: "${r.notes.trim()}"`, 'מחיקת ההערה וסימון')) return;
  try { await setGood(r.id, was !== 'good', was === 'fix'); } catch (e) { console.error(e); toast('השמירה לא הצליחה. בדקו את החיבור ונסו שוב.'); }
}

// The filter rows: the category groups, what was tried, and how the dish is served.
const SERVE = DETAILS.find(d => d.key === 'serve');
function filterGroups() {
  const groups = GROUPS.map(g => ({ ...g, items: categoriesIn(g).filter(c => !NOT_IN_FILTER.includes(c)), of: filterCats }));
  groups.push({ id: 'status', label: 'מה כבר ניסיתי', any: true, items: Object.values(STATUS), of: r => [STATUS[statusOf(r)]] });
  groups.push({ id: 'serve', label: 'הגשה', any: true, items: SERVE.options, of: r => (r.serve ? [r.serve] : []) });
  return groups;
}
// "מתוקים" on a cake or on cookies does not make them "other sweets".
function filterCats(r) {
  const cats = r.categories || [], { items, rest } = DESSERTS;
  return cats.some(c => c !== rest && items.includes(c)) ? cats.filter(c => c !== rest) : cats;
}
// The kinds of dessert that this list has. One alone needs no line above it.
const dessertsIn = g => { const d = DESSERTS.items.filter(c => g.items.includes(c)); return d.length > 1 ? d : []; };
const filterName = c => (c === DESSERTS.rest ? DESSERTS.restLabel : c);
// What is chosen in a list, as it is shown: all the desserts together are one choice.
function picked(g) {
  const on = chosen(g), d = dessertsIn(g);
  const all = d.length && d.every(c => on.includes(c));
  return [...(all ? [{ name: DESSERTS.label, values: d }] : []), ...on.filter(c => !(all && d.includes(c))).map(c => ({ name: filterName(c), values: [c] }))];
}
const chosen = g => (home.sel[g.id] || []).filter(x => g.items.includes(x));
const fits = (r, g) => {
  const want = chosen(g), has = g.of(r);
  return !want.length || (g.any ? want.some(x => has.includes(x)) : want.every(x => has.includes(x)));
};

// The home icon opens the screen as it is when the app starts. The back arrow keeps the search.
let freshHome = false;

function renderHome() {
  home.open = false;
  if (freshHome) { Object.assign(home, { q: '', partial: false, sel: {}, list: '' }); saveHome(); freshHome = false; }
  shell({
    actions: `${listBtn()}<button class="icon-btn" data-go="#/help" aria-label="עזרה">${ICON.help}</button><button class="icon-btn" data-go="#/settings" aria-label="הגדרות">${ICON.gear}</button>`,
    fab: true,
    body: `
      ${installBar()}
      <div id="inbox-bar"></div>
      <div id="backup-bar"></div>
      <div class="search-box">
        <span class="search-icon">${ICON.search}</span>
        <input id="q" type="search" placeholder="שם, או רכיבים עם פסיקים" aria-label="חיפוש לפי שם או רכיבים" value="${esc(home.q)}" autocomplete="off">
      </div>
      <div class="search-opts">
        <label class="check-line"><input type="checkbox" id="partial" ${home.partial ? 'checked' : ''}> מצא גם חלק ממילה</label>
        <span class="filter-btns"><button class="btn small" id="clear-all" hidden>ניקוי הכול</button><button class="btn small" id="toggle-filter"></button></span>
      </div>
      <button class="btn lists-btn" data-go="#/lists">${ICON.list} רשימות הכנה</button>
      <div id="cats"></div>
      <div id="recent"></div>
      <div id="list"></div>`
  });
  const q = $('#q');
  q.addEventListener('input', () => { home.q = q.value; saveHome(); drawHomeList(); });
  $('#partial').addEventListener('change', e => { home.partial = e.target.checked; saveHome(); drawHomeList(); });
  $('#toggle-filter').onclick = () => {
    home.open = !home.open;
    drawHomeList();
  };
  const toggle = (group, v) => {
    // Several values together (all the desserts): off only when all of them are on.
    const now = home.sel[group] || [], vs = v.split(',');
    home.sel[group] = vs.every(x => now.includes(x)) ? now.filter(x => !vs.includes(x)) : [...new Set([...now, ...vs])];
    saveHome();
    drawHomeList();
  };
  $('#clear-all').onclick = () => { home.sel = {}; saveHome(); drawHomeList(); };
  $('#list').addEventListener('click', e => {
    const u = e.target.closest('[data-unsel]');
    if (u) toggle(u.dataset.group, u.dataset.unsel);
    if (e.target.closest('[data-no-filter]')) { home.sel = {}; saveHome(); drawHomeList(); }
  });
  $('.content').addEventListener('click', e => {
    const r = state.recipes.get(e.target.closest('[data-add]')?.dataset.add);
    if (r) chooseList(r);
  });
  $('#cats').addEventListener('change', e => { if (e.target.dataset.cat) toggle(e.target.dataset.group, e.target.dataset.cat); });
  $('#cats').addEventListener('click', e => {
    const h = e.target.closest('[data-list]');
    if (h) { home.list = home.list === h.dataset.list ? '' : h.dataset.list; drawHomeList(); $(`#cats [data-list="${h.dataset.list}"]`)?.focus(); }
    if (e.target.closest('[data-filter-clear]')) { home.sel = {}; saveHome(); drawHomeList(); }
    if (e.target.closest('[data-filter-done]')) { home.open = false; drawHomeList(); window.scrollTo(0, 0); }
  });
  drawHomeList();
}

function drawInboxBar() {
  const el = $('#inbox-bar');
  if (!el) return;
  const local = new Set([...state.recipes.values()].map(r => r.shareId).filter(Boolean));
  const offered = new Set(state.inbox.flatMap(x => (x.type === 'recipe' ? [x.shareId] : x.type === 'all' ? x.items.map(y => y.shareId) : [])));
  const n = state.inbox.filter(x => !(x.type === 'update' && offered.has(x.shareId) && !local.has(x.shareId))).length;
  el.innerHTML = n ? `<a class="inbox-bar" href="#/inbox">${ICON.inbox}<span>${n === 1 ? 'יש הודעה חדשה: מתכון ששותף איתך' : `יש <bdi>${n}</bdi> הודעות חדשות על מתכונים ששותפו איתך`}</span></a>` : '';
}

// ---------- backup reminder ----------

const dayKey = () => new Date().toDateString();
function drawBackupBar() {
  const el = $('#backup-bar');
  if (!el) return;
  const first = !state.settings.drive;
  const hidden = localStorage.getItem('hideBackup');
  const show = hidden !== dayKey() && !((first || isApp) && hidden === 'never') && backupDue();
  el.innerHTML = show ? `<div class="install-bar"><span>${isApp ? 'להפעיל גיבוי יומי אוטומטי ל־Google Drive שלך?' : first ? 'לגבות את המתכונים ל־Google Drive שלך?' : 'יש שינויים שעוד לא גובו ל־Drive.'}</span>
    <span><button class="btn primary small" data-backup>${isApp ? 'הפעלה' : 'גיבוי'}</button> <button class="btn small" data-hide-backup>לא עכשיו</button></span></div>` : '';
}
document.addEventListener('click', e => {
  if (e.target.closest('[data-hide-backup]')) { localStorage.setItem('hideBackup', state.settings.drive && !isApp ? dayKey() : 'never'); drawBackupBar(); }
  const b = e.target.closest('[data-backup]');
  if (b) runBackup(b);
});
const DRIVE_ERRORS = {
  'auth/popup-closed-by-user': 'הגיבוי בוטל',
  'auth/cancelled-popup-request': 'הגיבוי בוטל',
  'auth/popup-blocked': 'הדפדפן חסם את החלון של Google. צריך לאשר חלונות קופצים לאתר.',
  'auth/user-mismatch': 'צריך לבחור את אותו חשבון Google שאיתו נכנסת לאפליקציה.',
  'drive/no-permission': 'בלי אישור הגישה ל־Drive אי אפשר לגבות. בחלון של Google צריך לסמן את ההרשאה.',
  'drive/api-off': 'הגיבוי ל־Drive עוד לא הופעל בהגדרות של Google. צריך לפנות למנהלת הראשית.'
};
const driveError = e => { console.error(e); toast(DRIVE_ERRORS[e.code] || 'הפעולה מול Drive לא הצליחה. בדקו את החיבור ונסו שוב.', 4500); };
async function runBackup(btn) {
  btn.disabled = true;
  try {
    const n = await backupNow();
    const turnedOn = isApp && !phone.autoBackup && !btn.dataset.once;
    if (turnedOn) await setAutoBackup(true);
    toast(turnedOn ? `הגיבוי היומי פעיל. ${n} מתכונים כבר נשמרו ב־Drive.` : `הגיבוי הושלם: ${n} מתכונים נשמרו ב־Drive`, 3500);
    if (location.hash === '#/backup') renderBackup(); else drawBackupBar();
  } catch (e) { driveError(e); btn.disabled = false; }
}

function drawHomeList() {
  drawInboxBar();
  drawBackupBar();
  const listEl = $('#list');
  if (!listEl) return;
  const all = sortedRecipes();
  const groups = filterGroups();
  const query = parseQuery(state.glossary, home.q);
  const hits = r => query.parts.filter(p => partMatches(state.glossary, r, p, home.partial));
  const textOk = new Map(all.map(r => [r, hits(r)]));
  const full = all.filter(r => textOk.get(r).length === query.parts.length);
  const active = groups.flatMap(g => picked(g).map(p => ({ g, ...p })));

  // The number next to a category: how many recipes of that kind fit everything else that is chosen.
  const toggleBtn = $('#toggle-filter');
  toggleBtn.textContent = active.length ? `סינון (${active.length})` : 'סינון';
  toggleBtn.setAttribute('aria-expanded', home.open);
  $('#clear-all').hidden = !active.length;
  const fitting = full.filter(r => groups.every(g => fits(r, g))).length;
  const catsEl = $('#cats'), focused = document.activeElement?.dataset?.cat, top = $('ul', catsEl)?.scrollTop || 0;
  $('#recent').hidden = $('#list').hidden = home.open;
  $('.fab').hidden = $('.lists-btn').hidden = home.open;
  catsEl.innerHTML = !home.open ? '' : `<div class="filter-box">${groups.map(g => {
    if (!g.items.length || (g.id === 'serve' && !all.some(r => r.serve))) return '';
    const pool = full.filter(r => groups.every(x => (x === g && g.any) || fits(r, x)));
    const on = chosen(g), open = home.list === g.id, sweets = dessertsIn(g);
    const line = (name, values, cls) => {
      const n = pool.filter(r => values.some(c => g.of(r).includes(c))).length, some = values.some(c => on.includes(c)), every = values.every(c => on.includes(c));
      return `<li class="${cls}"><label class="${n || some ? '' : 'none'}"><input type="checkbox" data-group="${g.id}" data-cat="${esc(values.join(','))}" ${every ? 'checked' : ''} ${some && !every ? 'data-some' : ''}><span>${esc(name)}</span><span class="count">${n}</span></label></li>`;
    };
    return `<div class="filter-list"><button data-list="${g.id}" aria-expanded="${open}"><b>${esc(g.label)}</b><span class="picked">${on.length ? esc(picked(g).map(p => p.name).join(', ')) : 'הכול'}</span><span class="arrow" aria-hidden="true">${open ? '▲' : '▼'}</span></button>
      ${open ? `<p class="how">${g.any ? 'כל סימון מוסיף מתכונים' : 'המתכון צריך להתאים לכל מה שמסומן'}</p><ul>${sweets.length ? line(DESSERTS.label, sweets, 'parent') + sweets.map(c => line(filterName(c), [c], 'child')).join('') : ''}${g.items.filter(c => !sweets.includes(c)).map(c => line(filterName(c), [c], '')).join('')}</ul>` : ''}</div>`;
  }).join('')}
    <div class="row-btns"><button class="btn primary" data-filter-done>${fitting === 0 ? 'אין מתכונים מתאימים' : fitting === 1 ? 'הצגת מתכון אחד' : `הצגת ${fitting} מתכונים`}</button>${active.length ? '<button class="btn" data-filter-clear>ניקוי הכול</button>' : ''}</div></div>`;
  if (home.open) {
    const ul = $('ul', catsEl);
    if (ul) ul.scrollTop = top;
    $$('[data-some]', catsEl).forEach(x => { x.indeterminate = true; });
    if (focused) $$('[data-cat]', catsEl).find(x => x.dataset.cat === focused)?.focus({ preventScroll: true });
  }

  const searching = home.q.trim() || active.length;
  const recentEl = $('#recent');
  const recent = getRecent().map(id => state.recipes.get(id)).filter(Boolean);
  recentEl.innerHTML = !searching && recent.length ? `
    <h2 class="section-title">נפתחו לאחרונה</h2>
    <ul class="names">${recent.map(r => nameItem(r)).join('')}</ul>
    <h2 class="section-title">כל המתכונים</h2>` : '';

  if (state.loadError) {
    listEl.innerHTML = `<div class="empty"><p>אין גישה למתכונים כרגע.</p>
      <p class="muted small">ייתכן שאין חיבור לאינטרנט, או שההגדרות ב־Firebase לא הושלמו. קוד: <bdi dir="ltr">${esc(state.loadError)}</bdi></p>
      <button class="btn" onclick="location.reload()">ניסיון נוסף</button></div>`;
    return;
  }
  if (!state.ready) { listEl.innerHTML = '<p class="muted">טוען…</p>'; return; }
  if (!all.length) {
    listEl.innerHTML = `<div class="empty"><p>עוד אין כאן מתכונים.</p>
      <button class="btn primary" data-go="#/add">הוספת מתכון</button></div>`;
    return;
  }
  const inFilter = r => groups.every(g => fits(r, g));
  const found = full.filter(inFilter);
  const filterBar = active.length
    ? `<div class="filter-bar"><span>מסונן לפי:</span>${active.map(({ g, name, values }) => `<button class="chip on" data-group="${g.id}" data-unsel="${esc(values.join(','))}" aria-label="ביטול ${esc(name)}">${esc(name)} ✕</button>`).join('')}</div>` : '';
  const list = rows => `<ul class="names">${rows}</ul>`;
  // The search did find recipes, and only the filter hides them.
  const hidden = home.q.trim() && active.length && !found.length ? full.length : 0;
  const outside = `<div class="empty"><p>${hidden === 1 ? 'נמצא מתכון אחד מחוץ לסינון.' : `נמצאו <bdi>${hidden}</bdi> מתכונים מחוץ לסינון.`}</p><button class="btn" data-no-filter>הצגה בלי הסינון</button></div>`;
  const nothing = hidden ? outside : '<p class="empty muted">לא נמצאו מתכונים.</p>';
  if (query.list) {
    // Several ingredients: first the recipes that have them all, then those that miss some.
    const missing = r => query.parts.filter(p => !textOk.get(r).includes(p));
    const least = Math.ceil(query.parts.length / 2);
    const some = all.filter(r => inFilter(r) && textOk.get(r).length < query.parts.length && textOk.get(r).length >= least)
      .sort((a, b) => missing(a).length - missing(b).length);
    listEl.innerHTML = filterBar
      + `<h2 class="section-title">יש בהם הכול (<bdi>${found.length}</bdi>)</h2>${found.length ? list(found.map(r => nameItem(r)).join('')) : hidden ? outside : '<p class="muted small">אין מתכון עם כל הרכיבים האלה.</p>'}`
      + (some.length ? `<h2 class="section-title">יש בהם חלק (<bdi>${some.length}</bdi>)</h2>${list(some.map(r => nameItem(r, `חסר: ${missing(r).map(p => p.label).join(', ')}`)).join(''))}` : '');
    return;
  }
  listEl.innerHTML = filterBar + (found.length
    ? `${searching ? `<p class="muted small">${found.length === 1 ? 'נמצא מתכון אחד' : `נמצאו <bdi>${found.length}</bdi> מתכונים`}</p>` : ''}${list(found.map(r => nameItem(r)).join(''))}`
    : nothing);
}

let titleCountCache = null;
onChange(() => { titleCountCache = null; });
function titleCounts() {
  if (!titleCountCache) {
    titleCountCache = {};
    state.recipes.forEach(r => { const k = normalize(r.title); titleCountCache[k] = (titleCountCache[k] || 0) + 1; });
  }
  return titleCountCache;
}
const endCookBtn = r => `<button data-end-cook="${esc(r.id)}" aria-label="${esc(r.title)}: סיום הכנה" title="סיום הכנה">${ICON.check}</button>`;
function nameItem(r, note = '') {
  const dup = titleCounts()[normalize(r.title)] > 1;
  return `<li class="with-add"><a href="#/r/${esc(r.id)}">${dot(r)}${esc(r.title)}${dup && r.source ? ` <span class="src">${esc(r.source)}</span>` : ''}${note ? `<span class="miss">${esc(note)}</span>` : ''}</a>${cookState(r.id) ? endCookBtn(r) : ''}<button data-add="${esc(r.id)}" aria-label="הוספת ${esc(r.title)} לרשימת הכנה" title="הוספה לרשימת הכנה">${ICON.plus}</button></li>`;
}

// ---------- going over many recipes: mark, rename, look, delete ----------

function renderMark() {
  shell({
    back: '#/settings',
    title: 'סימון מתכונים',
    body: `<ul class="hint how-to">
        <li><b>העיגול:</b> סימון "${STATUS.good}", או ביטול.</li>
        <li><b>השם:</b> שינוי שם.</li>
        <li><b>העין:</b> הצגת המתכון, ומחיקה.</li></ul>
      <p class="legend" id="mark-count"></p>
      <ul class="names marks" id="mark-list"></ul>`
  });
  const list = $('#mark-list');
  let editing = null;   // the id of the recipe whose name is open for a change
  const rowOf = id => $$('[data-row]', list).find(li => li.dataset.row === id);
  const count = () => {
    const all = [...state.recipes.values()];
    $('#mark-count').innerHTML = Object.entries(STATUS).map(([k, name]) => `<span><span class="dot ${k}"></span>${name}: <bdi>${all.filter(r => statusOf(r) === k).length}</bdi></span>`).join('');
  };
  const row = r => (editing === r.id
    ? `<form class="rename"><input class="field" value="${esc(r.title)}" aria-label="שם המתכון" enterkeyhint="done"><button class="mini" aria-label="שמירת השם">${ICON.check}</button><button type="button" class="mini" data-cancel aria-label="ביטול">${ICON.x}</button></form>`
    : `<button data-mark aria-pressed="${statusOf(r) === 'good'}" aria-label="סימון ${esc(r.title)} כמוכר ומוצלח">${dot(r)}</button>
      <button data-name title="שינוי שם">${esc(r.title)}${r.source ? ` <span class="src">${esc(r.source)}</span>` : ''}</button>
      <button data-peek aria-label="הצגת ${esc(r.title)}">${ICON.eye}</button>`);
  const draw = () => {
    list.innerHTML = state.ready ? sortedRecipes().map(r => `<li data-row="${esc(r.id)}">${row(r)}</li>`).join('') : '<li class="muted wait">טוען…</li>';
    count();
  };
  const redraw = id => { const li = rowOf(id), r = state.recipes.get(id); if (li && r) li.innerHTML = row(r); };
  draw();
  // The rows stay where they are, also after a new name; only what changed is drawn again.
  const off = onChange(what => {
    if (what !== 'recipes') return;
    const rows = $$('[data-row]', list), ids = new Set(rows.map(li => li.dataset.row));
    if (!editing && [...state.recipes.keys()].some(id => !ids.has(id))) { draw(); return; }
    rows.forEach(li => {
      if (!state.recipes.has(li.dataset.row)) { if (editing === li.dataset.row) editing = null; li.remove(); } else if (li.dataset.row !== editing) redraw(li.dataset.row);
    });
    count();
  });
  const leave = () => { if (location.hash !== '#/mark') { off(); window.removeEventListener('hashchange', leave); } };
  window.addEventListener('hashchange', leave);

  const typed = () => $('.rename input', list)?.value.trim() ?? '';
  const changed = () => !!editing && state.recipes.has(editing) && typed() !== state.recipes.get(editing).title;
  const close = () => { const id = editing; editing = null; if (id) redraw(id); };
  async function saveName() {
    const id = editing, name = typed(), r = state.recipes.get(id);
    if (!r || !changed()) { close(); return true; }
    if (!name) { toast('צריך לתת למתכון שם'); return false; }
    const k = normalize(name);
    if ([...state.recipes.values()].some(x => x.id !== id && normalize(x.title) === k)
      && !await confirmBox('השם כבר קיים', `כבר יש מתכון בשם "${name}". להמשיך?`, 'שמירת השם')) return false;
    try { await saveRecipe({ ...r, title: name }); } catch (e) { console.error(e); toast('השמירה לא הצליחה. בדקו את החיבור ונסו שוב.'); return false; }
    close();
    toast('השם נשמר');
    return true;
  }
  view = { dirty: changed, save: saveName, discard: close };

  list.addEventListener('submit', e => { e.preventDefault(); saveName(); });
  list.addEventListener('keydown', e => { if (e.key === 'Escape' && editing) close(); });
  list.addEventListener('click', async e => {
    const id = e.target.closest('[data-row]')?.dataset.row, r = state.recipes.get(id);
    if (!r) return;
    if (e.target.closest('[data-cancel]')) close();
    if (e.target.closest('[data-mark]')) toggleGood(r);
    if (e.target.closest('[data-peek]')) peek(r);
    if (e.target.closest('[data-name]')) {
      if (editing && !await saveName()) return;
      editing = id;
      redraw(id);
      const input = $('.rename input', list);
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });
}

// The recipe in a window over the list.
function peek(r) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal preview" role="dialog" aria-modal="true"><article class="recipe">${recipeBody(r, false, true)}</article>
    <div class="modal-actions"><button class="btn primary" data-close>סגירה</button><button class="btn danger" data-del>מחיקה</button></div></div>`;
  document.body.appendChild(wrap);
  const close = () => { wrap.remove(); window.removeEventListener('hashchange', close); };
  window.addEventListener('hashchange', close);
  wrap.addEventListener('click', async e => {
    if (e.target === wrap || e.target.closest('[data-close]')) close();
    if (e.target.closest('[data-del]') && await askDelete(r)) close();
  });
}

// Asks twice, then moves the recipe to the recycle bin.
async function askDelete(r) {
  if (!await confirmBox('מחיקת מתכון', `למחוק את "${r.title}"?`, 'מחיקה', 'danger')) return false;
  if (!await confirmBox('האם את/ה בטוח/ה?', `האם את/ה בטוח/ה שברצונך למחוק את המתכון? אפשר יהיה לשחזר אותו מסל המחזור במשך ${TRASH_DAYS} יום.`, 'כן, למחוק', 'danger')) return false;
  try { await deleteRecipe(r.id); } catch (e) { console.error(e); toast('המחיקה לא הצליחה. בדקו את החיבור ונסו שוב.'); return false; }
  toast('המתכון עבר לסל המחזור');
  return true;
}

// ---------- recipe: browsing ----------

// peeking: only to look at, with nothing to press.
function recipeBody(r, cook = false, peeking = false) {
  const meta = [];
  if (r.source) meta.push(`<p class="src-line">${esc(r.source)}</p>`);
  if (r.yield) meta.push(`<p class="yield">כמות: ${esc(r.yield)}</p>`);
  const links = linksOf(r);
  if (links.length) meta.push(`<p class="links">${links.map((l, i) => `<a class="ext" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name || (i ? new URL(l.url).hostname : 'קישור למתכון המקורי'))}</a>`).join('')}</p>`);
  const cats = (r.categories || []).length && !cook
    ? `<div class="chips">${r.categories.map(c => `<span class="chip static">${esc(c)}</span>`).join('')}</div>` : '';
  const facts = cook ? [] : DETAILS.filter(d => r[d.key]);
  if (facts.length) meta.push(`<dl class="facts">${facts.map(d => `<div><dt>${esc(d.label)}</dt><dd>${esc(r[d.key])}</dd></div>`).join('')}</dl>`);
  const tools = (r.tools || []).length ? `<p class="tools"><b>צריך עוד:</b> ${esc(r.tools.join(', '))}</p>` : '';
  const lastIng = (r.sections || []).findLastIndex(s => (s.ingredients || []).length);
  let stepNo = 0;
  const secs = (r.sections || []).map((s, si) => {
    const ing = (s.ingredients || []).map((x, i) => `<li data-k="i${si}-${i}">${cook ? `<span class="tick">${ICON.check}</span>` : ''}<span class="txt">${ingredientHtml(x)}</span></li>`).join('');
    const steps = (s.steps || []).map((x, i) => { stepNo++; return `<li data-k="s${si}-${i}">${cook ? `<span class="tick">${ICON.check}</span>` : ''}<span class="num">${stepNo}</span><span class="txt">${stepHtml(x, cook)}</span></li>`; }).join('');
    // While cooking, what is done disappears, and a small count next to the title brings it back.
    const head = (title, tag, list) => `<div class="part-head"><${tag}>${esc(title)}</${tag}><button class="done-count" data-done-of="${list}" aria-expanded="false" hidden></button></div>`;
    if (cook) return `<section class="part">
      ${ing ? `${head(s.title || 'רכיבים', s.title ? 'h3' : 'h4', `i${si}`)}<ul class="ing" data-list="i${si}">${ing}</ul>` : ''}
      ${si === lastIng ? tools : ''}
      ${steps ? `${s.title && !ing ? head(s.title, 'h3', `s${si}`) : head('אופן ההכנה', 'h4', `s${si}`)}<ol class="steps" data-list="s${si}">${steps}</ol>` : ''}
    </section>`;
    return `<section class="part">
      ${s.title ? `<h3>${esc(s.title)}</h3>` : ''}
      ${ing ? `<ul class="ing" data-list="i${si}">${ing}</ul>` : ''}
      ${si === lastIng ? tools : ''}
      ${steps ? `${!s.title && ing ? '<h4>אופן ההכנה</h4>' : ''}<ol class="steps" data-list="s${si}">${steps}</ol>` : ''}
    </section>`;
  }).join('');
  // A recipe that is only offered to me has no id yet, and nothing to mark.
  const status = r.id && !cook && !peeking ? `<p class="status"><span>${STATUS[statusOf(r)]}</span><button class="btn small" data-good>${statusOf(r) === 'good' ? 'ביטול הסימון' : 'סימון כמוכר ומוצלח'}</button><button class="btn small" data-to-list>הוספה לרשימה</button></p>` : '';
  const next = (r.notes || '').trim() ? `<div class="next-time"><b>הערות לפעם הבאה</b><p>${esc(r.notes.trim())}</p></div>` : '';
  return `<div class="title-row">${r.id ? dot(r) : ''}<h1 class="recipe-title">${esc(r.title)}</h1></div>${status}${next}${meta.join('')}${cats}${lastIng < 0 ? tools : ''}${secs}`;
}

function renderRecipe(id) {
  const r = state.recipes.get(id);
  if (!r) return waitFor(id, () => renderRecipe(id));
  pushRecent(id);
  shell({
    back: cameFrom.get(id) || '#/',
    title: '',
    actions: `<button class="icon-btn" id="share" aria-label="שיתוף המתכון">${ICON.share}</button>`,
    body: `<article class="recipe">${recipeBody(r)}</article>
      <div class="bottom-bar">
        <button class="btn primary big" data-go="#/r/${esc(id)}/cook" data-start-cook="${esc(id)}">${cookLabel(id)}</button>
        <button class="btn big" data-go="#/r/${esc(id)}/edit">עריכה</button>
      </div>`
  });
  $('#share').onclick = () => openShare(r);
  $('[data-good]').onclick = () => toggleGood(r);
  $('[data-to-list]').onclick = () => chooseList(r);
}

function waitFor(id, again, also = () => true) {
  shell({ back: '#/', body: '<p class="muted">טוען…</p>' });
  const missing = () => { if (state.ready && !state.recipes.has(id)) $('.content').innerHTML = '<p class="empty">המתכון לא נמצא.</p>'; };
  missing();
  const off = onChange(() => {
    if (!location.hash.includes(id)) return off();
    if (state.recipes.has(id) && also()) { off(); again(); } else missing();
  });
}

// ---------- recipe: cooking mode ----------

const COOK_MIN = 16, COOK_MAX = 44;
// What is marked in each recipe is kept in the account, until "סיום הכנה" or until the recipe is marked
// as done in a list. Only the place on the screen stays on this device, because screens differ in size.
function cookPlaces() { try { return JSON.parse(localStorage.getItem('cookPlace') || '{}') || {}; } catch { return {}; } }
function keepPlace(id, y) {
  const all = cookPlaces();
  if (y) all[id] = y; else delete all[id];
  try { localStorage.setItem('cookPlace', JSON.stringify(all)); } catch { /* ignore */ }
}
// Before 1.9.0 the marks were kept on each device. They move to the account once. A recipe that was only
// opened, with nothing marked, or that is already marked as done in a list, is not in the middle of cooking.
function moveOldCooking() {
  if (!state.ready || state.loadError || !state.listsReady || !state.cookingReady) return;
  let old;
  try { old = JSON.parse(localStorage.getItem('cooking') || 'null'); localStorage.removeItem('cooking'); } catch { return; }
  if (!old) return;
  const finished = new Set([...state.lists.values()].flatMap(l => l.items.filter(x => x.done).map(x => x.r)));
  Object.entries(old).forEach(([id, c]) => {
    if (!c || !Object.keys(c.done || {}).length || !state.recipes.has(id) || finished.has(id) || state.cooking.get(id) === null) return;
    keepPlace(id, c.y);
    trySave(saveCooking(id, { ...c.done, ...cookState(id)?.done }));
  });
}

const cookLabel = id => (cookState(id) ? 'המשך הכנה' : 'התחל הכנה');
function cookSize() { const v = +localStorage.getItem('cookSize'); return v >= COOK_MIN && v <= COOK_MAX ? v : 24; }

function renderCook(id) {
  const r = state.recipes.get(id);
  if (!r || !state.cookingReady) return waitFor(id, () => renderCook(id), () => state.cookingReady);
  const back = cookFrom.get(id) || cameFrom.get(id) || `#/r/${id}`;   // a recipe of a list goes back to the list
  shell({
    back,
    title: '',
    cls: 'cook-mode',
    actions: `
      <button class="icon-btn" id="add-timer" aria-label="טיימר">${ICON.timer}</button>
      <button class="icon-btn txt-btn" id="smaller" aria-label="הקטנת אות">א-</button>
      <button class="icon-btn txt-btn" id="bigger" aria-label="הגדלת אות">א+</button>`,
    body: `<article class="recipe cook">${recipeBody(r, true)}</article>
      <div class="bottom-bar"><button class="btn big" id="end-cook">סיום הכנה</button></div>`
  });
  document.body.classList.add('cooking');
  const art = $('.recipe.cook');
  const setSize = v => { art.style.fontSize = v + 'px'; localStorage.setItem('cookSize', v); };
  setSize(cookSize());
  $('#smaller').onclick = () => setSize(Math.max(COOK_MIN, cookSize() - 2));
  $('#bigger').onclick = () => setSize(Math.min(COOK_MAX, cookSize() + 2));
  keepAwake(true);
  $('#end-cook').onclick = () => { leave(); trySave(endCooking(id)); go(back); };

  $('#add-timer').onclick = async () => {
    const v = await modal({ title: 'טיימר', input: { type: 'number', placeholder: 'כמה דקות?' }, buttons: [{ label: 'הפעלה', value: true, kind: 'primary' }, { label: 'ביטול', value: null }] });
    const n = parseFloat(v);
    if (n > 0) startTimer(n, r.title);
  };
  art.addEventListener('click', async e => {
    const tl = e.target.closest('.time-link');
    if (tl) {
      e.stopPropagation();
      const min = +tl.dataset.min, max = +tl.dataset.max;
      let n = min;
      if (max > min) {
        n = await modal({ title: 'כמה זמן?', text: 'במתכון כתוב טווח. לכמה להפעיל את הטיימר?', buttons: [
          { label: minutesLabel(min), value: min, kind: 'primary' }, { label: minutesLabel(max), value: max, kind: 'primary' }, { label: 'ביטול', value: null }] });
        if (!n) return;
      }
      startTimer(n, r.title);
      return;
    }
    if (e.target.closest('[data-reset-ing]')) {
      $$('ul.ing', art).forEach(list => { $$('li.done', list).forEach(x => x.classList.remove('done', 'leaving')); arrange(list); });
      keepMarks();
      return;
    }
    const count = e.target.closest('[data-done-of]');
    if (count) { const list = $(`[data-list="${count.dataset.doneOf}"]`, art); list.classList.toggle('show-done'); arrange(list); return; }
    const li = e.target.closest('li[data-k]');
    if (!li) return;
    // The mark is seen for a moment before the line goes, so a second touch does not fall on the next line.
    const on = li.classList.toggle('done');
    li.classList.toggle('leaving', on);
    if (on) setTimeout(() => { li.classList.remove('leaving'); arrange(li.parentElement); }, 450);
    arrange(li.parentElement);
    keepMarks();
  });
  function arrange(list) {
    // The done lines are hidden. A touch on the count shows them right under the title, where it is seen,
    // and not after all the lines that are left. Each part stays in the original order.
    const items = $$('li[data-k]', list).sort((a, b) => order(a) - order(b));
    const done = items.filter(x => x.classList.contains('done'));
    const gone = done.filter(x => !x.classList.contains('leaving'));
    if (!done.length) list.classList.remove('show-done');
    const shown = list.classList.contains('show-done');
    $$('.done-sep', list).forEach(x => x.remove());
    if (gone.length && shown) {
      const sep = document.createElement('li');
      sep.className = 'done-sep';
      sep.innerHTML = `בוצע${list.matches('.ing') ? '<button class="btn small" data-reset-ing>החזרת כל הרכיבים</button>' : ''}`;
      list.appendChild(sep);
    }
    gone.forEach(x => list.appendChild(x));
    items.filter(x => !gone.includes(x)).forEach(x => list.appendChild(x));
    const count = $(`[data-done-of="${list.dataset.list}"]`, art);
    count.hidden = !done.length;
    count.setAttribute('aria-expanded', shown);
    count.innerHTML = `בוצעו <bdi>${done.length}</bdi> ${shown ? '▴' : '▾'}`;
  }
  const order = li => +li.dataset.k.split('-')[1];

  // The words are kept with every mark, so it stays on its own line also after an edit.
  const words = k => { const [s, i] = k.slice(1).split('-'); return r.sections[s][k[0] === 'i' ? 'ingredients' : 'steps'][i]; };
  const lines = $$('li[data-k]', art);
  const keepMarks = () => trySave(saveCooking(id, Object.fromEntries($$('li.done', art).map(li => [li.dataset.k, words(li.dataset.k)]))));
  // Shows what is marked, also when it was marked just now on another device.
  function showMarks(done) {
    const on = new Set();
    Object.entries(done).forEach(([k, text]) => {
      const same = li => !on.has(li) && li.dataset.k[0] === k[0] && words(li.dataset.k) === text;
      const li = lines.find(x => x.dataset.k === k && same(x)) || lines.find(same);
      if (li) on.add(li);
    });
    const changed = lines.filter(li => li.classList.contains('done') !== on.has(li));
    changed.forEach(li => { li.classList.toggle('done', on.has(li)); li.classList.remove('leaving'); });
    return changed.length > 0;
  }
  const arrangeAll = () => $$('[data-list]', art).forEach(arrange);
  const started = cookState(id);
  if (started) showMarks(started.done);
  else { keepPlace(id, 0); trySave(saveCooking(id)); }
  arrangeAll();
  window.scrollTo(0, cookPlaces()[id] || 0);
  const here = location.hash;
  let timer = null;
  const onScroll = () => {
    if (location.hash !== here || !art.isConnected) return;
    const y = Math.round(window.scrollY);
    clearTimeout(timer);
    timer = setTimeout(() => { if (cookState(id)) keepPlace(id, y); }, 150);
  };
  const off = onChange(what => {
    if (what !== 'cooking') return;
    if (location.hash !== here || !art.isConnected) { leave(); return; }
    const now = cookState(id);
    if (now) { if (showMarks(now.done)) arrangeAll(); return; }
    leave();
    toast('ההכנה של המתכון הזה הסתיימה במכשיר אחר', 3500);
    go(back);
  });
  function leave() { off(); clearTimeout(timer); window.removeEventListener('scroll', onScroll); }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('hashchange', leave, { once: true });
}

// ---------- lists of what to prepare ----------

const SAVE_FAILED = 'השמירה לא הצליחה. בדקו את החיבור ונסו שוב.';
const trySave = async p => { try { await p; return true; } catch (e) { console.error(e); toast(SAVE_FAILED); return false; } };
// Dates are kept as YYYY-MM-DD and shown as DD/MM/YY.
const shortDate = d => (d ? d.slice(2).split('-').reverse().join('/') : '');
const dateHtml = d => (d ? `<bdi dir="ltr">${esc(shortDate(d))}</bdi>` : '');
// What was typed, as YYYY-MM-DD. '' when empty, null when it is not a date.
function readDate(s) {
  if (!s.trim()) return '';
  const m = s.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/) || s.trim().match(/^(\d{2})(\d{2})(\d{2})$/);
  if (!m) return null;
  const iso = `${m[3].length === 2 ? '20' : ''}${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(`${iso}T12:00Z`);
  return !isNaN(d) && d.toISOString().slice(0, 10) === iso ? iso : null;
}
const progress = l => (l.items.length ? `<bdi>${l.items.filter(x => x.done).length}</bdi> מתוך <bdi>${l.items.length}</bdi> בוצעו` : 'רשימה ריקה');
const setLastList = id => { try { localStorage.setItem('lastList', id); } catch { /* ignore */ } };
const asEntry = r => ({ r: r.id, title: r.title });

// The icon at the top leads straight to the list that was open last.
function openCurrentList() {
  shell({ back: '#/', title: 'רשימת הכנה', body: '<p class="muted">טוען…</p>' });
  const open = () => {
    if (!state.listsReady) return;
    let last = null;
    try { last = localStorage.getItem('lastList'); } catch { /* ignore */ }
    const l = state.lists.get(last) || (state.lists.size === 1 ? sortedLists()[0] : null);
    location.replace(l ? `#/list/${l.id}` : '#/lists');
  };
  redraw = open;
  open();
}

// Asks for a name and a date. Resolves with {name, date}, or null.
function listDialog(title, { name = '', date = '' } = {}, yes = 'שמירה') {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<form class="modal" role="dialog" aria-modal="true"><h2>${esc(title)}</h2>
      <label class="lbl">שם הרשימה<input class="field" name="name" value="${esc(name)}" placeholder="למשל: ארוחת בוקר" autocomplete="off"></label>
      <label class="lbl" for="list-date">תאריך (לא חובה)</label>
      <div class="date-line"><input class="field" id="list-date" name="date" dir="ltr" inputmode="numeric" placeholder="DD/MM/YY" maxlength="10" value="${esc(shortDate(date))}" autocomplete="off"><span class="mini date-pick">${ICON.calendar}<input type="date" name="pick" value="${esc(date)}" aria-label="בחירה מלוח שנה"></span></div>
      <div class="modal-actions"><button class="btn primary">${esc(yes)}</button><button type="button" class="btn" data-no>ביטול</button></div></form>`;
    document.body.appendChild(wrap);
    const f = $('form', wrap);
    f.elements.name.focus();
    f.elements.pick.addEventListener('change', e => { f.elements.date.value = shortDate(e.target.value); });
    f.elements.date.addEventListener('input', e => {
      const x = e.target;
      if (!e.inputType?.startsWith('delete') && /^\d{2}(\/\d{2})?$/.test(x.value)) x.value += '/';
      if (readDate(x.value)) f.elements.pick.value = readDate(x.value);
    });
    const done = v => { wrap.remove(); window.removeEventListener('hashchange', leave); resolve(v); };
    const leave = () => done(null);
    window.addEventListener('hashchange', leave);
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-no]')) done(null); });
    f.addEventListener('submit', e => {
      e.preventDefault();
      const v = f.elements.name.value.trim();
      if (!v) { toast('צריך לתת לרשימה שם'); f.elements.name.focus(); return; }
      const day = readDate(f.elements.date.value);
      if (day === null) { toast('התאריך לא תקין. כותבים אותו כך: 26/12/26'); f.elements.date.focus(); return; }
      done({ name: v, date: day });
    });
  });
}
async function newList(entries = [], start = {}, title = 'רשימה חדשה') {
  const v = await listDialog(title, start, 'יצירה');
  if (!v) return null;
  try { return await createList(v.name, v.date, entries); } catch (e) { console.error(e); toast(SAVE_FAILED); return null; }
}

// Recipes in the middle of cooking that are not in this list, so there is always a way back to them.
function cookingNowHtml(l = null) {
  const list = cookingNow().filter(r => !l || !l.items.some(x => x.r === r.id));
  return list.length ? `<h2 class="section-title">בהכנה עכשיו</h2><ul class="names">${list.map(r => `<li class="with-add"><a href="#/r/${esc(r.id)}/cook">${dot(r)}${esc(r.title)}</a>${endCookBtn(r)}</li>`).join('')}</ul>` : '';
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-end-cook]');
  if (!b) return;
  const saved = trySave(endCooking(b.dataset.endCook));
  redraw?.();
  if (await saved) toast('ההכנה הסתיימה');
});

function renderLists() {
  shell({
    back: '#/',
    title: 'רשימות הכנה',
    body: '<button class="btn primary" id="new-list">רשימה חדשה</button><div id="lists"></div>'
  });
  $('#new-list').onclick = async () => { const id = await newList(); if (id) go(`#/list/${id}`); };
  redraw = () => {
    const all = sortedLists();
    $('#lists').innerHTML = !state.listsReady ? '<p class="muted">טוען…</p>' : (all.length
      ? `<ul class="names lists">${all.map(l => `<li><a href="#/list/${esc(l.id)}"><b>${esc(l.name)}</b><span class="miss">${[dateHtml(l.date), progress(l)].filter(Boolean).join(' · ')}</span></a></li>`).join('')}</ul>`
      : '<p class="empty muted">עוד אין רשימות. ברשימה אפשר לרכז את כל מה שמתכננים להכין לאירוע, ולסמן V על מה שכבר בוצע.</p>') + cookingNowHtml();
  };
  redraw();
}

// Two modes: working with the list (marking, opening recipes) and building it.
// An empty list opens for building, any other for working. building: back from choosing recipes.
function renderList(id, building = false) {
  setLastList(id);
  let mode = building ? 'edit' : '';
  shell({
    back: '#/lists',
    title: 'רשימת הכנה',
    body: `<div class="seg" id="plan-mode" hidden><button data-mode="work">הכנה</button><button data-mode="edit">עריכה</button></div>
      <div id="plan"></div>
      <div id="plan-add" hidden>
        <button class="btn primary" data-go="#/list/${esc(id)}/add">הוספת מתכונים</button>
        <form class="name-row" id="free"><input class="field" placeholder="שם מתכון או שורה חופשית" aria-label="שם מתכון או שורה חופשית" autocomplete="off" enterkeyhint="done"><button class="btn">הוספה</button></form>
        <div id="suggest"></div>
      </div>
      <div id="plan-now"></div>
      <div class="row-btns" id="plan-acts" hidden>
        <button class="btn" id="plan-again">שימוש חוזר</button><button class="btn danger" id="plan-del">מחיקת הרשימה</button>
      </div>`
  });
  const el = $('#plan');
  const list = () => state.lists.get(id);
  const line = x => {
    const r = x.r && state.recipes.get(x.r), gone = x.r && !r && state.ready, busy = r && cookState(r.id);
    const name = x.r ? (r ? r.title : x.title) : x.text;
    const dup = r && r.source && titleCounts()[normalize(r.title)] > 1 ? ` <span class="src">${esc(r.source)}</span>` : '';
    const label = `<span class="txt">${esc(name)}</span>${dup}${gone ? ' <span class="src">המתכון נמחק</span>' : ''}${busy ? ' <span class="busy">בהכנה</span>' : ''}`;
    const cls = x.done ? 'done' : '';
    if (mode === 'edit') return `<li data-line="${esc(x.id)}" class="${cls}"><div class="cell"><button class="what" data-more aria-haspopup="dialog">${label}</button>${x.note ? `<button class="line-note" data-note title="שינוי ההערה">${esc(x.note)}</button>` : ''}</div>
      <button class="drag" aria-label="${esc(name)}: שינוי הסדר, בגרירה או בחצי המקלדת" title="גרירה לשינוי הסדר">⠿</button></li>`;
    return `<li data-line="${esc(x.id)}" class="${cls}"><button class="tick-btn" data-tick aria-pressed="${x.done}" aria-label="סימון ${esc(name)} כבוצע"><span class="tick">${ICON.check}</span></button>
      <div class="cell">${r ? `<a class="what" href="#/r/${esc(r.id)}${busy ? '/cook' : ''}">${label}</a>` : `<span class="what">${label}</span>`}${x.note ? `<span class="line-note">${esc(x.note)}</span>` : ''}</div></li>`;
  };
  let dragging = false;
  redraw = () => {
    if (dragging) return;   // it is drawn when the line is dropped
    if (!state.listsReady) { el.innerHTML = '<p class="muted">טוען…</p>'; return; }
    const l = list();
    if (l && !mode) mode = l.items.length ? 'work' : 'edit';
    const edit = mode === 'edit';
    $('#plan-mode').hidden = !l;
    $$('#plan-mode button').forEach(b => { b.classList.toggle('on', b.dataset.mode === mode); b.setAttribute('aria-pressed', b.dataset.mode === mode); });
    $('#plan-add').hidden = $('#plan-acts').hidden = !l || !edit;
    if (!l) { el.innerHTML = '<p class="empty">הרשימה לא נמצאה.</p>'; $('#plan-now').innerHTML = ''; return; }
    const open = edit ? l.items : l.items.filter(x => !x.done), done = edit ? [] : l.items.filter(x => x.done);
    const focus = document.activeElement?.closest?.('[data-line]')?.dataset.line;
    const which = ['tick-btn', 'what', 'drag'].find(c => document.activeElement?.classList.contains(c));
    el.innerHTML = `<h1 class="recipe-title">${edit ? `<button class="plan-name" data-rename title="שינוי שם ותאריך">${esc(l.name)} ${ICON.pencil}</button>` : esc(l.name)}</h1>
      <p class="muted plan-info">${[l.date && edit ? `<button class="plan-date" data-rename title="שינוי שם ותאריך">${dateHtml(l.date)}</button>` : dateHtml(l.date), progress(l)].filter(Boolean).join(' · ')}</p>
      ${l.items.length ? `<div class="plan"><ul id="plan-open">${open.map(line).join('')}</ul>${done.length ? `<ul><li class="done-sep">בוצע</li>${done.map(line).join('')}</ul>` : ''}</div>` : ''}`;
    $('#plan-now').innerHTML = edit ? '' : cookingNowHtml(l);
    if (focus && which) $$('[data-line]', el).find(li => li.dataset.line === focus)?.querySelector(`.${which}`)?.focus({ preventScroll: true });
    if (edit && open.length > 1) sortable($('#plan-open'));
  };
  // The same dragging as in superNeat: by the handle at the end of the line.
  async function sortable(ul) {
    try { if (!window.Sortable) await import('./vendor/Sortable.min.js'); } catch (e) { console.error(e); return; }
    if (!ul.isConnected) return;
    window.Sortable.create(ul, {
      handle: '.drag', animation: 150, forceFallback: true, fallbackTolerance: 3, ghostClass: 'drag-ghost', chosenClass: 'drag-chosen',
      onStart: () => { dragging = true; },
      onEnd: async e => {
        dragging = false;
        const l = list(), ids = $$('[data-line]', ul).map(li => li.dataset.line);
        // Something changed on another device meanwhile: its lines stay in the list.
        const now = l ? l.items.map(x => x.id) : [];
        const order = [...ids.filter(x => now.includes(x)), ...now.filter(x => !ids.includes(x))];
        if (!l || e.oldIndex === e.newIndex || !await trySave(orderLines(l, order))) redraw?.();
      }
    });
  }
  redraw();

  el.addEventListener('click', async e => {
    const l = list();
    if (!l) return;
    if (e.target.closest('[data-rename]')) {
      const v = await listDialog('שינוי שם ותאריך', l);
      if (v) trySave(saveList(id, v));
      return;
    }
    const x = l.items.find(i => i.id === e.target.closest('[data-line]')?.dataset.line);
    if (!x) return;
    // Marking a recipe as done, or taking it off the list, also ends its cooking.
    if (e.target.closest('[data-tick]')) {
      trySave(Promise.all([saveLine(id, x.id, { done: !x.done }), !x.done && x.r ? endCooking(x.r) : null]));
    }
    if (e.target.closest('[data-note]')) editNote(x);
    if (e.target.closest('[data-more]')) lineMenu(x);
  });
  el.addEventListener('keydown', e => {
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key], l = list();
    if (!by || !l || !e.target.closest('.drag')) return;
    e.preventDefault();
    const order = l.items.map(i => i.id), i = order.indexOf(e.target.closest('[data-line]').dataset.line), to = i + by;
    if (to < 0 || to >= order.length) return;
    [order[i], order[to]] = [order[to], order[i]];
    trySave(orderLines(l, order));
  });
  async function editNote(x) {
    const v = await promptBox('הערה לשורה', x.note, 'למשל: להכין בערב');
    if (typeof v === 'string' && v !== x.note && list()) trySave(saveLine(id, x.id, { note: v }));
  }
  async function lineMenu(x) {
    const r = x.r && state.recipes.get(x.r);
    const v = await modal({ title: r ? r.title : x.title || x.text, buttons: [
      { label: 'הערה', value: 'note', kind: 'primary' }, { label: 'מחיקה', value: 'off', kind: 'danger' }, { label: 'ביטול', value: null }] });
    if (v === 'note') editNote(x);
    if (v === 'off' && await trySave(Promise.all([saveLine(id, x.id, null), x.r ? endCooking(x.r) : null]))) toast(r ? 'נמחק מהרשימה. המתכון עצמו נשאר.' : 'נמחק מהרשימה');
  }
  $('#plan-mode').onclick = e => {
    const b = e.target.closest('[data-mode]');
    if (b && b.dataset.mode !== mode) { mode = b.dataset.mode; redraw(); window.scrollTo(0, 0); }
  };
  // While typing, the recipes that fit are offered below; "הוספה" adds the words as they are.
  const SUGGEST = 8;
  const suggest = () => {
    const l = list(), q = $('#free input').value.trim(), out = $('#suggest');
    if (!l || !q || !state.ready) { out.innerHTML = ''; return; }
    const parts = parseQuery(state.glossary, q).parts, all = sortedRecipes();
    const words = normalize(q).split(' ');
    const inName = r => { const t = normalize(r.title); return words.every(w => t.includes(w)); };
    // First by the name, then by the ingredients.
    const found = all.filter(r => inName(r) || (parts.length && parts.every(p => partMatches(state.glossary, r, p, false)))).sort((a, b) => inName(b) - inName(a));
    const inList = new Set(l.items.map(x => x.r));
    out.innerHTML = found.length ? `<h2 class="section-title">מתכונים מתאימים - לחיצה מוסיפה לרשימה</h2><ul class="menu">${found.slice(0, SUGGEST).map(r => {
      const has = inList.has(r.id), dup = titleCounts()[normalize(r.title)] > 1 && r.source;
      return `<li><button type="button" data-suggest="${esc(r.id)}" ${has ? 'disabled' : ''}>${dot(r)}${esc(r.title)}${dup ? ` <span class="src">${esc(r.source)}</span>` : ''}${has ? ' <span class="src">כבר ברשימה</span>' : ''}</button></li>`;
    }).join('')}</ul>${found.length > SUGGEST ? `<p class="muted small">ועוד <bdi>${found.length - SUGGEST}</bdi>. כדאי להמשיך להקליד, או ללחוץ "הוספת מתכונים".</p>` : ''}` : '';
  };
  $('#free input').addEventListener('input', suggest);
  $('#suggest').addEventListener('click', async e => {
    const r = state.recipes.get(e.target.closest('[data-suggest]')?.dataset.suggest), l = list(), input = $('#free input');
    if (!r || !l || l.items.some(x => x.r === r.id)) return;
    input.value = '';
    suggest();
    input.focus();
    if (await trySave(addToList(l, [asEntry(r)]))) toast(`"${r.title}" נוסף לרשימה`);
  });
  $('#free').addEventListener('submit', async e => {
    e.preventDefault();
    const input = $('#free input'), text = input.value.trim();
    if (!text || !list()) return;
    input.value = '';
    suggest();
    if (!await trySave(addToList(list(), [{ text }])) && !input.value) input.value = text;
  });
  $('#plan-again').onclick = async () => {
    const l = list();
    const copy = l.items.filter(x => !x.r || !state.ready || state.recipes.has(x.r)).map(x => ({ ...(x.r ? { r: x.r, title: state.recipes.get(x.r)?.title || x.title } : { text: x.text }), note: x.note }));
    const made = await newList(copy, { name: l.name }, 'רשימה חדשה מאותם מתכונים');
    if (made) { toast('הרשימה החדשה מוכנה'); go(`#/list/${made}`); }
  };
  $('#plan-del').onclick = async () => {
    const l = list();
    if (!await confirmBox('מחיקת רשימה', `למחוק את הרשימה "${l.name}"? המתכונים עצמם לא יימחקו.`, 'מחיקה', 'danger')) return;
    if (!await confirmBox('האם את/ה בטוח/ה?', 'אי אפשר יהיה לשחזר את הרשימה.', 'כן, למחוק', 'danger')) return;
    if (await trySave(Promise.all([deleteList(id), endCooking(l.items.filter(x => x.r).map(x => x.r))]))) { toast('הרשימה נמחקה'); go('#/lists'); }
  };
}

// Choosing several recipes for a list.
function renderPick(id) {
  const chosenIds = new Set();
  let q = '';
  shell({
    back: `#/list/${id}`,
    title: 'הוספת מתכונים',
    body: `<div class="search-box"><span class="search-icon">${ICON.search}</span>
        <input id="pick-q" type="search" placeholder="שם, או רכיבים עם פסיקים" aria-label="חיפוש מתכון" autocomplete="off"></div>
      <div id="pick"></div>
      <div class="bottom-bar"><button class="btn primary big" id="pick-add"></button></div>`
  });
  const count = () => {
    const n = chosenIds.size, b = $('#pick-add');
    b.disabled = !n;
    b.textContent = !n ? 'סמנו מתכונים להוספה' : n === 1 ? 'הוספת מתכון אחד לרשימה' : `הוספת ${n} מתכונים לרשימה`;
  };
  redraw = () => {
    const l = state.lists.get(id), el = $('#pick');
    if (!state.ready || !state.listsReady) { el.innerHTML = '<p class="muted">טוען…</p>'; count(); return; }
    if (!l) { el.innerHTML = '<p class="empty">הרשימה לא נמצאה.</p>'; chosenIds.clear(); count(); return; }
    const parts = parseQuery(state.glossary, q).parts, all = sortedRecipes();
    const find = partial => all.filter(r => parts.every(p => partMatches(state.glossary, r, p, partial)));
    let found = find(false);
    if (!found.length) found = find(true);   // a word that is still being typed
    const inList = new Set(l.items.map(x => x.r));
    el.innerHTML = found.length ? `<ul class="names pick">${found.map(r => {
      const has = inList.has(r.id), dup = titleCounts()[normalize(r.title)] > 1 && r.source;
      return `<li><label><input type="checkbox" value="${esc(r.id)}" ${has || chosenIds.has(r.id) ? 'checked' : ''} ${has ? 'disabled' : ''}>${dot(r)}<span>${esc(r.title)}${dup ? ` <span class="src">${esc(r.source)}</span>` : ''}${has ? ' <span class="src">כבר ברשימה</span>' : ''}</span></label></li>`;
    }).join('')}</ul>` : '<p class="empty muted">לא נמצאו מתכונים.</p>';
    count();
  };
  redraw();
  $('#pick-q').addEventListener('input', e => { q = e.target.value; redraw(); });
  $('#pick').addEventListener('change', e => { if (e.target.checked) chosenIds.add(e.target.value); else chosenIds.delete(e.target.value); count(); });
  async function save() {
    const l = state.lists.get(id), entries = [...chosenIds].map(x => state.recipes.get(x)).filter(Boolean).map(asEntry);
    if (!l) return true;
    if (!await trySave(addToList(l, entries))) return false;
    chosenIds.clear();
    return true;
  }
  view = { dirty: () => chosenIds.size > 0, save };
  $('#pick-add').onclick = async () => {
    $('#pick-add').disabled = true;
    if (await save()) go(`#/list/${id}`); else count();
  };
}

// From an open recipe: which list to add it to.
function chooseList(r) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal preview" role="dialog" aria-modal="true"><h2>לאיזו רשימה להוסיף?</h2>
    <ul class="menu">${sortedLists().map(l => { const has = l.items.some(x => x.r === r.id); return `<li><button data-id="${esc(l.id)}" ${has ? 'disabled' : ''}>${esc(l.name)}<span class="miss">${has ? 'כבר ברשימה' : dateHtml(l.date)}</span></button></li>`; }).join('')}</ul>
    <div class="modal-actions"><button class="btn primary" data-new>רשימה חדשה</button><button class="btn" data-no>ביטול</button></div></div>`;
  document.body.appendChild(wrap);
  const close = () => { wrap.remove(); window.removeEventListener('hashchange', close); };
  window.addEventListener('hashchange', close);
  wrap.addEventListener('click', async e => {
    const b = e.target.closest('[data-id]');
    if (e.target === wrap || e.target.closest('[data-no]')) close();
    else if (e.target.closest('[data-new]')) {
      close();
      const id = await newList([asEntry(r)]);
      if (id) { setLastList(id); toast('המתכון נוסף לרשימה החדשה'); }
    } else if (b) {
      const l = state.lists.get(b.dataset.id);
      close();
      if (l && await trySave(addToList(l, [asEntry(r)]))) { setLastList(l.id); toast(`המתכון נוסף לרשימה "${l.name}"`); }
    }
  });
}

// ---------- recipe: edit / new ----------

let drafts = [];   // recipes waiting to be saved after a paste
const blankSection = () => ({ title: '', ingredients: [''], steps: [''] });

function renderEdit(id) {
  let r;
  let draftInfo = '';
  if (id) {
    const orig = state.recipes.get(id);
    if (!orig) return waitFor(id, () => renderEdit(id));
    r = structuredClone({ ...orig, _search: undefined });
  } else if (drafts.length) {
    r = drafts[0].recipe;
    draftInfo = drafts[0].total > 1 ? `מתכון <bdi>${drafts[0].n}</bdi> מתוך <bdi>${drafts[0].total}</bdi>` : '';
  } else {
    r = { title: '', source: '', link: '', yield: '', notes: '', categories: [], tools: [], sections: [blankSection()] };
  }
  r.tools = r.tools || [];
  r.links = linksOf(r);
  if (!r.links.length) r.links.push({ name: '', url: '' });
  DETAILS.forEach(d => { r[d.key] = r[d.key] || ''; });
  r.categories = r.categories || [];
  r.flags = r.flags || { ingredients: [], steps: [] };
  if (!r.sections || !r.sections.length) r.sections = [blankSection()];
  r.sections.forEach(s => { if (!s.ingredients.length) s.ingredients.push(''); if (!s.steps.length) s.steps.push(''); });
  const startJson = JSON.stringify(r);
  let dirty = !id && drafts.length > 0;

  const backTo = id ? `#/r/${id}` : '#/';
  shell({
    back: backTo,
    title: id ? 'עריכת מתכון' : 'מתכון חדש',
    body: `<form id="edit" class="edit" autocomplete="off"></form>`
  });
  const form = $('#edit');

  function draw() {
    form.innerHTML = `
      ${draftInfo ? `<p class="draft-info">${draftInfo}</p>` : ''}
      ${r.flags.ingredients.length || r.flags.steps.length ? '<p class="hint flag-hint">שורות מסומנות בצהוב: כדאי לבדוק אם הן במקום הנכון. הכפתור ⇄ מעביר שורה בין רכיבים לאופן הכנה.</p>' : ''}
      <label class="lbl">שם המתכון<input class="field" name="title" value="${esc(r.title)}" required></label>
      <label class="lbl">תיאור או מקור<input class="field" name="source" value="${esc(r.source)}"></label>
      <label class="lbl">כמות<input class="field" name="yield" value="${esc(r.yield)}" placeholder="למשל: 2 עוגות"></label>
      <div class="lbl">קישורים</div>
      ${r.links.map((l, i) => `<div class="link-line">
        <input class="field" data-link-name="${i}" value="${esc(l.name)}" placeholder="שם, למשל: סרטון" aria-label="שם הקישור">
        <input class="field" data-link-url="${i}" value="${esc(l.url)}" dir="ltr" inputmode="url" placeholder="https://" aria-label="כתובת הקישור">
        <button type="button" class="mini" data-link-off="${i}" title="מחיקת הקישור">${ICON.x}</button>
      </div>`).join('')}
      <button type="button" class="btn ghost small" id="add-link">+ קישור</button>
      <div class="row2">${DETAILS.filter(d => !d.options).map(d => `<label class="lbl">${d.field}<input class="field" name="${d.key}" value="${esc(r[d.key])}" placeholder="${d.hint}"></label>`).join('')}</div>
      <div class="row3">${DETAILS.filter(d => d.options).map(d => `<label class="lbl">${d.field}${d.about ? `<span class="about">${d.about}</span>` : '<span class="about">באיזו טמפרטורה אוכלים</span>'}
        <select class="field" name="${d.key}"><option value="">לא נבחר</option>${d.options.map(o => `<option ${r[d.key] === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`).join('')}</div>
      <div class="lbl">קטגוריות</div>
      <div class="chips wrap" id="cat-chips">
        ${GROUPS.flatMap(categoriesIn).map(c => `<button type="button" class="chip ${r.categories.includes(c) ? 'on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}
        <button type="button" class="chip add" id="new-cat">+ קטגוריה חדשה</button>
      </div>
      ${r.sections.map((s, si) => sectionHtml(s, si)).join('')}
      <button type="button" class="btn ghost" id="add-sec">+ חלק נוסף (למשל: מילוי, ציפוי)</button>
      <div class="lbl">צריך עוד (כלים וציוד)</div>
      <div id="tools"></div>
      <label class="lbl">הערות לפעם הבאה<span class="about">מה לשנות, למשל: יותר מדי מתוק. המתכון יסומן בעיגול כתום. הערות אחרות כותבים בסוף אופן ההכנה.</span><textarea class="field" name="notes" rows="3">${esc(r.notes)}</textarea></label>
      <div class="bottom-bar">
        <button type="submit" class="btn primary big">${drafts.length > 1 && !id ? 'שמירה והבא' : 'שמירה'}</button>
        <button type="button" class="btn big" id="cancel">ביטול</button>
      </div>
      ${id ? '<button type="button" class="btn danger-link" id="del">מחיקת המתכון</button>' : ''}
      ${!id && drafts.length > 1 ? '<button type="button" class="btn danger-link" id="skip">דילוג על המתכון הזה</button>' : ''}`;
    drawTools();
    $$('textarea', form).forEach(autoGrow);
  }

  // Chosen tools, a box to type in, and what was used before.
  let toolText = '';
  function drawTools(focus) {
    $('#tools', form).innerHTML = `
      ${r.tools.length ? `<div class="chips wrap">${r.tools.map((t, i) => `<button type="button" class="chip on" data-tool-off="${i}" aria-label="הסרת ${esc(t)}">${esc(t)} ✕</button>`).join('')}</div>` : ''}
      <div class="name-row"><input class="field" id="tool-in" value="${esc(toolText)}" placeholder="למשל: קערה גדולה" enterkeyhint="done" aria-label="הוספת כלי"><button type="button" class="btn" id="tool-add">הוספה</button></div>
      <div class="chips wrap" id="tool-tips"></div>`;
    drawToolTips();
    if (focus) $('#tool-in', form).focus();
  }
  function drawToolTips() {
    const k = normalize(toolText);
    $('#tool-tips', form).innerHTML = knownTools().filter(t => !r.tools.includes(t) && normalize(t).includes(k)).slice(0, 10)
      .map(t => `<button type="button" class="chip add" data-tool="${esc(t)}">+ ${esc(t)}</button>`).join('');
  }
  function addTools(text) {
    const add = splitTools(text).filter(t => !r.tools.includes(t));
    toolText = '';
    if (add.length) { r.tools.push(...add); dirty = true; }
  }

  function sectionHtml(s, si) {
    const flagged = (kind, li) => r.flags[kind].includes(`${si}:${li}`) ? 'flag' : '';
    const rows = (kind, list) => list.map((v, li) => `
      <div class="line ${flagged(kind, li)}" data-sec="${si}" data-kind="${kind}" data-i="${li}">
        <textarea class="field" rows="1" data-line>${esc(v)}</textarea>
        <button type="button" class="mini" data-act="swap" title="העברה ל${kind === 'ingredients' ? 'אופן ההכנה' : 'רכיבים'}">${ICON.swap}</button>
        <button type="button" class="mini" data-act="del" title="מחיקת השורה">${ICON.x}</button>
      </div>`).join('');
    return `
      <fieldset class="sec" data-sec="${si}">
        <div class="sec-head">
          <input class="field sec-title" data-sec-title="${si}" value="${esc(s.title)}" placeholder="${r.sections.length > 1 ? 'שם החלק (למשל: בצק)' : 'שם החלק (לא חובה)'}">
          ${r.sections.length > 1 ? `<button type="button" class="mini" data-act="del-sec" data-sec="${si}" title="מחיקת החלק">${ICON.x}</button>` : ''}
        </div>
        <div class="lbl">רכיבים</div>
        ${rows('ingredients', s.ingredients)}
        <button type="button" class="btn ghost small" data-act="add" data-sec="${si}" data-kind="ingredients">+ רכיב</button>
        <div class="lbl">אופן ההכנה</div>
        ${rows('steps', s.steps)}
        <button type="button" class="btn ghost small" data-act="add" data-sec="${si}" data-kind="steps">+ שלב</button>
      </fieldset>`;
  }

  // Keeps r in step with what is typed.
  function collect() {
    const f = new FormData(form);
    ['title', 'source', 'yield', 'notes', ...DETAILS.map(d => d.key)].forEach(k => { r[k] = (f.get(k) || '').toString(); });
    r.links.forEach((l, i) => { l.name = $(`[data-link-name="${i}"]`, form).value; l.url = $(`[data-link-url="${i}"]`, form).value; });
    $$('[data-sec-title]', form).forEach(inp => { r.sections[+inp.dataset.secTitle].title = inp.value; });
    $$('.line', form).forEach(l => {
      r.sections[+l.dataset.sec][l.dataset.kind][+l.dataset.i] = $('textarea', l).value;
    });
  }
  const clearFlags = () => { r.flags = { ingredients: [], steps: [] }; };

  form.addEventListener('input', e => {
    dirty = true;
    if (e.target.id === 'tool-in') {
      toolText = e.target.value;
      if (/[,،]/.test(toolText)) { addTools(toolText); drawTools(true); } else drawToolTips();
    }
    if (e.target.matches('textarea')) autoGrow(e.target);
  });
  form.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.target.id !== 'tool-in') return;
    e.preventDefault();
    addTools(toolText);
    drawTools(true);
  });
  form.addEventListener('click', async e => {
    const tool = e.target.closest('[data-tool]'), off = e.target.closest('[data-tool-off]');
    if (tool) { addTools(tool.dataset.tool); drawTools(); return; }
    if (off) { r.tools.splice(+off.dataset.toolOff, 1); dirty = true; drawTools(); return; }
    if (e.target.closest('#tool-add')) { addTools(toolText); drawTools(true); return; }
    const chip = e.target.closest('[data-cat]');
    if (chip) {
      collect();
      const c = chip.dataset.cat;
      r.categories = r.categories.includes(c) ? r.categories.filter(x => x !== c) : [...r.categories, c];
      chip.classList.toggle('on');
      dirty = true;
      return;
    }
    if (e.target.closest('#new-cat')) {
      collect();
      const name = await newCategory();
      if (name) {
        if (!r.categories.includes(name)) r.categories.push(name);
        dirty = true;
        draw();
      }
      return;
    }
    const b = e.target.closest('[data-act]');
    if (b) {
      collect();
      clearFlags();
      const act = b.dataset.act;
      if (act === 'add') r.sections[+b.dataset.sec][b.dataset.kind].push('');
      if (act === 'del-sec') {
        if (await confirmBox('למחוק את החלק?', 'הרכיבים והשלבים שבחלק הזה יימחקו.', 'מחיקה', 'danger')) r.sections.splice(+b.dataset.sec, 1);
      }
      const line = b.closest('.line');
      if (line) {
        const s = r.sections[+line.dataset.sec];
        const kind = line.dataset.kind;
        const [val] = s[kind].splice(+line.dataset.i, 1);
        if (!s[kind].length) s[kind].push('');
        if (act === 'swap') {
          const other = kind === 'ingredients' ? 'steps' : 'ingredients';
          if (s[other].length === 1 && !s[other][0]) s[other] = [];
          s[other].push(kind === 'steps' ? fixQuantity(val) : val);
        }
      }
      dirty = true;
      draw();
      return;
    }
    const linkOff = e.target.closest('[data-link-off]');
    if (linkOff || e.target.closest('#add-link')) {
      collect();
      if (linkOff) r.links.splice(+linkOff.dataset.linkOff, 1);
      if (!linkOff || !r.links.length) r.links.push({ name: '', url: '' });
      dirty = true;
      draw();
      return;
    }
    if (e.target.closest('#add-sec')) { collect(); clearFlags(); r.sections.push(blankSection()); dirty = true; draw(); return; }
    if (e.target.closest('#cancel')) { go(backTo); return; }
    if (e.target.closest('#skip')) { dirty = false; nextDraft(); return; }
    if (e.target.closest('#del')) {
      if (!await askDelete({ id, title: r.title })) return;
      dirty = false;
      go('#/');
    }
  });

  async function save() {
    addTools(toolText);   // typed, but "הוספה" was not pressed
    collect();
    if (!r.title.trim()) { toast('צריך לתת למתכון שם'); $('[name=title]', form).focus(); return false; }
    const bad = r.links.findIndex(l => safeLink(l.url) === null || (l.name.trim() && !l.url.trim()));
    if (bad >= 0) { toast('הקישור לא תקין. הוא צריך להתחיל ב־https://', 3500); $(`[data-link-url="${bad}"]`, form).focus(); return false; }
    r.link = '';   // it follows from the list of links
    if (!id) {
      const k = normalize(r.title);
      const same = [...state.recipes.values()].some(x => normalize(x.title) === k);
      if (same && !await confirmBox('המתכון כבר קיים', `"${r.title.trim()}" כבר קיים במאגר המתכונים. להוסיף מתכון חדש?`, 'הוספה')) return false;
    }
    try {
      const { flags, ...data } = r;
      const newId = await saveRecipe(data);
      dirty = false;
      toast('המתכון נשמר');
      if (!id && drafts.length) {
        drafts.shift();
        if (drafts.length) { renderEdit(null); return true; }
      }
      go(`#/r/${newId}`);
      return true;
    } catch (err) {
      console.error(err);
      toast('השמירה לא הצליחה. בדקו את החיבור ונסו שוב.');
      return false;
    }
  }
  function nextDraft() {
    drafts.shift();
    if (drafts.length) renderEdit(null);
    else go('#/');
  }

  form.addEventListener('submit', e => { e.preventDefault(); save(); });
  view = {
    dirty: () => {
      if (!dirty) return false;
      collect();
      return !!toolText.trim() || (!id && drafts.length > 0) || JSON.stringify(r) !== startJson;
    },
    save,
    discard: () => { drafts = []; }
  };
  draw();
}

// ---------- add: choose / paste / dictate ----------

function renderAdd() {
  shell({
    back: '#/',
    title: 'הוספת מתכון',
    body: `
      <div class="add-options">
        <button class="option" data-go="#/add/paste"><b>הדבקת טקסט</b><span>מעתיקים מתכון ומדביקים, והאפליקציה מסדרת אותו.</span></button>
        <button class="option" data-go="#/add/voice"><b>הכתבה קולית</b><span>מקריאים את המתכון, והוא נכתב לבד.</span></button>
        <button class="option" id="type"><b>הקלדה</b><span>טופס ריק עם שדות לשם, לרכיבים ולאופן ההכנה.</span></button>
      </div>`
  });
  $('#type').onclick = () => { drafts = []; go('#/new'); };
}

const PASTE_EXAMPLE = `*עוגת שמרים של סבתא*
סבתא יהודית

מצרכים (2 עוגות)
בצק:
1 ק"ג קמח
1 כף שמרים
מילוי:
200 גרם שוקולד
צריך עוד: קערה גדולה, מיקסר

אופן ההכנה:
1. לשים את כל מצרכי הבצק.
2. להתפיח שעה.`;

function renderPaste(voice) {
  const SR = Recognition;
  shell({
    back: '#/add',
    title: voice ? 'הכתבה קולית' : 'הדבקת טקסט',
    body: `
      ${voice ? (SR ? `
        <p class="hint">לוחצים על המיקרופון ומקריאים. אומרים "שורה חדשה" כדי לרדת שורה, ו"שורה ריקה" בין הרכיבים לאופן ההכנה.</p>
        <button class="mic" id="mic" aria-label="התחלת הכתבה">${ICON.mic}</button>
        <p class="muted small center" id="mic-state">לא מקליט</p>` :
        '<p class="hint">הדפדפן הזה לא תומך בהכתבה. אפשר להשתמש במיקרופון של המקלדת בתוך התיבה.</p>') :
        '<p class="hint">מדביקים כאן מתכון אחד או כמה. בשלב הבא אפשר לתקן הכול לפני השמירה.</p>'}
      <textarea id="src" class="field big-text" rows="12" placeholder="${esc(voice ? '' : PASTE_EXAMPLE)}"></textarea>
      <p class="interim muted small" id="interim"></p>
      <div class="bottom-bar">
        <button class="btn primary big" id="parse">המשך</button>
        ${voice ? '' : '<button class="btn big" id="paste-btn">הדבקה</button>'}
      </div>
      ${voice ? '' : '<details class="hint"><summary>איך לכתוב את המתכון?</summary><pre class="example">' + esc(PASTE_EXAMPLE) + '</pre><p>שם המתכון בשורה הראשונה (או בין כוכביות), אחריו תיאור או מקור, הרכיבים, שורה ריקה ואופן ההכנה. שורה בין כוכביות מתחילה מתכון חדש.</p></details>'}`
  });
  const src = $('#src');
  let dirty = false;
  src.addEventListener('input', () => { dirty = true; });
  view = { dirty: () => dirty && src.value.trim().length > 0, save: async () => { $('#parse').click(); return false; } };

  const pb = $('#paste-btn');
  if (pb) pb.onclick = async () => {
    try { src.value = isApp ? (await ask('readClipboard')).text : await navigator.clipboard.readText(); dirty = true; } catch { src.focus(); toast('אפשר להדביק בלחיצה ארוכה בתוך התיבה'); }
  };

  $('#parse').onclick = () => {
    const list = parseRecipes(src.value);
    if (!list.length) { toast('לא נמצא מתכון בטקסט'); return; }
    drafts = list.map((recipe, i) => ({ recipe, n: i + 1, total: list.length }));
    dirty = false;
    stopRec();
    go('#/new');
  };

  // Dictation
  let rec = null, recording = false;
  function stopRec() { recording = false; if (rec) try { rec.stop(); } catch { /* ignore */ } }
  if (voice && SR) {
    const micBtn = $('#mic');
    const stateEl = $('#mic-state');
    const interim = $('#interim');
    const spoken = t => t
      .replace(/\s*שורה ריקה\s*/g, '\n\n')
      .replace(/\s*(שורה חדשה|ירידת שורה)\s*/g, '\n');
    const start = () => {
      rec = new SR();
      rec.lang = 'he-IL';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = ev => {
        let tmp = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const t = ev.results[i][0].transcript;
          if (ev.results[i].isFinal) {
            const add = spoken(t.trim());
            const sep = src.value && !/\n$/.test(src.value) && !/^\n/.test(add) ? ' ' : '';
            src.value += sep + add;
            dirty = true;
          } else tmp += t;
        }
        interim.textContent = tmp;
      };
      rec.onerror = ev => {
        if (ev.error === 'not-allowed') { toast('צריך לאשר גישה למיקרופון'); recording = false; ui(); }
        else if (isApp) { toast(`ההכתבה נעצרה (${ev.error})`); recording = false; ui(); }
      };
      rec.onend = () => { interim.textContent = ''; if (recording) start(); else ui(); };
      rec.start();
    };
    const ui = () => {
      micBtn.classList.toggle('on', recording);
      stateEl.textContent = recording ? 'מקליט… לחיצה נוספת עוצרת' : 'לא מקליט';
    };
    micBtn.onclick = () => {
      if (recording) { stopRec(); ui(); return; }
      recording = true;
      ui();
      try { start(); } catch (e) { console.error(e); recording = false; ui(); }
    };
    window.addEventListener('hashchange', stopRec, { once: true });
  }
}

// ---------- categories ----------

// Asks for a name and a group. Returns the name, or null.
async function newCategory() {
  const name = await promptBox('קטגוריה חדשה', '', 'שם הקטגוריה');
  if (!name) return null;
  if (name.includes(',')) { toast('שם קטגוריה לא יכול לכלול פסיק'); return null; }
  if (state.settings.categories.includes(name)) return name;
  const group = await modal({ title: `לאיזו קבוצה שייכת "${name}"?`, text: 'הקבוצה קובעת איפה היא תופיע בסינון.', buttons: GROUPS.map(g => ({ label: g.label, value: g.id })) });
  if (!group) return null;
  await saveCategories([...state.settings.categories, name], { [name]: group });
  return name;
}

function renderCategories() {
  const counts = {};
  state.recipes.forEach(r => (r.categories || []).forEach(c => { counts[c] = (counts[c] || 0) + 1; }));
  shell({
    back: '#/settings',
    title: 'ניהול קטגוריות',
    body: `
      <ul class="manage">${GROUPS.flatMap(categoriesIn).map(c => `
        <li><span>${esc(c)} <span class="muted small">(<bdi>${counts[c] || 0}</bdi>)</span></span>
          <span class="acts wrap">
            <select class="field group-sel" data-group-of="${esc(c)}" aria-label="הקבוצה של ${esc(c)}">${GROUPS.map(g => `<option value="${g.id}" ${groupOf(c) === g.id ? 'selected' : ''}>${esc(g.label)}</option>`).join('')}</select>
            <button class="btn small" data-ren="${esc(c)}">שינוי שם</button>
            <button class="btn small danger" data-del="${esc(c)}">מחיקה</button>
          </span></li>`).join('')}
      </ul>
      <button class="btn primary" id="add-cat">+ קטגוריה חדשה</button>
      <p class="hint">מחיקת קטגוריה לא מוחקת את המתכונים שבה. שינוי שם מעדכן את כל המתכונים.</p>
      <p class="hint">בסינון, שתי קטגוריות מאותה קבוצה מציגות מתכונים ששייכים לאחת מהן (עוגות או עוגיות). רק ב"תנאי מיוחד" צריך את שתיהן (חגים וגם ללא גלוטן).</p>`
  });
  const body = $('.content');
  body.addEventListener('change', async e => {
    const g = e.target.closest('[data-group-of]');
    if (!g) return;
    try { await saveCategories(state.settings.categories, { [g.dataset.groupOf]: g.value }); toast('הקבוצה עודכנה'); }
    catch (err) { console.error(err); toast('השמירה לא הצליחה'); }
  });
  body.addEventListener('click', async e => {
    const ren = e.target.closest('[data-ren]');
    const del = e.target.closest('[data-del]');
    if (e.target.closest('#add-cat')) {
      if (await newCategory()) renderCategories();
    } else if (ren) {
      const old = ren.dataset.ren;
      const name = await promptBox('שינוי שם', old);
      if (!name || name === old) return;
      if (name.includes(',')) return toast('שם קטגוריה לא יכול לכלול פסיק');
      await renameCategory(old, name);
      toast('השם עודכן');
      renderCategories();
    } else if (del) {
      const c = del.dataset.del;
      if (!await confirmBox('מחיקת קטגוריה', `למחוק את הקטגוריה "${c}"? המתכונים עצמם לא יימחקו.`, 'מחיקה', 'danger')) return;
      await removeCategory(c);
      renderCategories();
    }
  });
}

// ---------- product glossary ----------

function renderProducts() {
  shell({
    back: '#/settings',
    title: 'מילון מוצרים',
    body: `
      <p class="hint">שמות שונים של אותו מוצר, כדי שהחיפוש ימצא את כולם. המתכונים עצמם לא משתנים.</p>
      <div class="search-box"><span class="search-icon">${ICON.search}</span><input id="pq" type="search" placeholder="חיפוש מוצר" aria-label="חיפוש מוצר" autocomplete="off"></div>
      <p><button class="btn primary" id="add-product">+ מוצר חדש</button></p>
      <ul class="names" id="products"></ul>`
  });
  const draw = () => {
    const { products } = state.glossary, k = normalize($('#pq').value);
    const rows = Object.keys(products).sort(sortHe).filter(n => normalize([n, ...products[n].names].join(' ')).includes(k));
    $('#products').innerHTML = rows.map(n => `<li><button class="product" data-product="${esc(n)}"><b>${esc(n)}</b>
      ${products[n].names.length ? `<span class="muted small">${esc(products[n].names.join(', '))}</span>` : ''}
      ${products[n].of ? `<span class="muted small">סוג של: ${esc(products[n].of)}</span>` : ''}</button></li>`).join('') || '<li class="empty muted">לא נמצא. אפשר להוסיף מוצר חדש.</li>';
  };
  $('#pq').addEventListener('input', draw);
  $('#add-product').onclick = () => editProduct(null, draw);
  $('#products').onclick = e => { const b = e.target.closest('[data-product]'); if (b) editProduct(b.dataset.product, draw); };
  draw();
}

function editProduct(name, done) {
  const { products, byName } = state.glossary;
  const p = products[name] || { names: [], of: '' };
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<form class="modal" role="dialog" aria-modal="true">
    <h2>${name ? esc(name) : 'מוצר חדש'}</h2>
    ${name ? '' : `<label class="lbl">שם המוצר<input class="field" name="name" value="${esc($('#pq')?.value || '')}" required></label>`}
    <label class="lbl">שמות נוספים, עם פסיקים<textarea class="field" name="names" rows="3" placeholder="למשל: בצלים">${esc(p.names.join(', '))}</textarea></label>
    <label class="lbl">סוג של (לא חובה)<input class="field" name="of" value="${esc(p.of)}" list="all-products" placeholder="למשל: גבינה"></label>
    <datalist id="all-products">${Object.keys(products).filter(n => n !== name).map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <p class="muted small">"גבינה צהובה" היא סוג של "גבינה": חיפוש "גבינה" ימצא גם אותה.</p>
    <div class="modal-actions"><button class="btn primary">שמירה</button>${name ? '<button type="button" class="btn danger" data-off>מחיקה</button>' : ''}<button type="button" class="btn" data-close>ביטול</button></div>
  </form>`;
  document.body.appendChild(wrap);
  const store = async (n, v) => {
    try { await saveProduct(n, v); wrap.remove(); toast('המילון עודכן'); done(); } catch (e) { console.error(e); toast('השמירה לא הצליחה'); }
  };
  wrap.addEventListener('click', async e => {
    if (e.target === wrap || e.target.closest('[data-close]')) return wrap.remove();
    if (e.target.closest('[data-off]') && await confirmBox('מחיקה מהמילון', `למחוק את "${name}" מהמילון? המתכונים לא ישתנו.`, 'מחיקה', 'danger')) store(name, { off: true });
  });
  $('form', wrap).addEventListener('submit', e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const n = name || f.get('name').trim();
    if (!normalize(n) || /^__/.test(n)) return toast('צריך לתת למוצר שם');
    const names = splitNames(f.get('names')).filter(x => normalize(x) && normalize(x) !== normalize(n));
    const taken = [...(name ? [] : [n]), ...names].find(x => byName.has(normalize(x)) && byName.get(normalize(x)) !== name);
    if (taken) return toast(`"${taken}" כבר מופיע במילון, תחת "${byName.get(normalize(taken))}"`, 4000);
    const ofText = f.get('of').trim();
    const of = ofText ? byName.get(normalize(ofText)) : '';
    if (of === undefined) return toast(`"${ofText}" לא נמצא במילון. צריך להוסיף אותו קודם.`, 4000);
    if (name && of && state.glossary.family(name).has(of)) return toast('מוצר לא יכול להיות סוג של עצמו');
    store(n, { names, of });
  });
}

// ---------- users ----------

function renderUsers() {
  const isMain = state.role === 'owner';
  const canEdit = u => isMain || u.role !== 'admin';
  const roleName = r => (r === 'admin' ? 'מנהל/ת' : 'משתמש/ת');
  shell({
    back: '#/settings',
    title: 'ניהול משתמשים',
    body: `
      <p class="hint">רק כתובות שברשימה יכולות להיכנס לאפליקציה. מנהלים יכולים להוסיף ולהסיר משתמשים ולשלוח להם הזמנה במייל. רק המנהלת הראשית ממנה ומסירה מנהלים.</p>
      <ul class="manage">
        <li><span><span class="user-name">${esc(isMain ? state.profile.name : state.ownerName) || 'מנהלת ראשית'}</span><br><bdi dir="ltr" class="small">${esc(OWNER_EMAIL)}</bdi><br><span class="muted small">מנהלת ראשית</span></span></li>
        ${state.allowed.map(u => `
          <li><span><span class="user-name">${esc(u.name || '(ללא שם)')}</span><br><bdi dir="ltr" class="small">${esc(u.email)}</bdi><br><span class="muted small">${roleName(u.role)}</span></span>
            <span class="acts wrap">
              <button class="btn small" data-invite="${esc(u.email)}">שליחת הזמנה</button>
              ${canEdit(u) ? `<button class="btn small" data-name="${esc(u.email)}">שינוי שם</button>` : ''}
              ${isMain ? `<button class="btn small" data-role="${esc(u.email)}" data-to="${u.role === 'admin' ? 'user' : 'admin'}">${u.role === 'admin' ? 'הפוך למשתמש/ת' : 'הפוך למנהל/ת'}</button>` : ''}
              ${canEdit(u) ? `<button class="btn small danger" data-rm="${esc(u.email)}">הסרה</button>` : ''}
            </span></li>`).join('')}
      </ul>
      <h2 class="section-title">הוספת משתמש/ת</h2>
      <form id="add-user" class="add-user v2">
        <input class="field" name="name" placeholder="שם" required>
        <select class="field" name="role"><option value="user">משתמש/ת</option>${isMain ? '<option value="admin">מנהל/ת</option>' : ''}</select>
        <input class="field full" type="email" name="email" placeholder="כתובת Gmail" dir="ltr" required>
        <button class="btn primary full">הוספה</button>
      </form>`
  });
  $('#add-user').addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const email = f.get('email').toString().trim().toLowerCase();
    const name = f.get('name').toString().trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('כתובת המייל לא תקינה');
    if (email === OWNER_EMAIL) return toast('זו המנהלת הראשית');
    if (state.allowed.some(u => u.email === email)) return toast('הכתובת כבר ברשימה');
    try {
      await addAllowed(email, f.get('role'), name);
      toast('נוסף/ה לרשימה');
      if (await confirmBox('שליחת הזמנה', `לשלוח ל${name ? '־' + name : 'משתמש/ת'} הזמנה במייל עם קישור לאפליקציה?`, 'שליחה')) {
        sendInvite({ email, name });
      }
    } catch (err) { console.error(err); toast('ההוספה לא הצליחה'); }
  });
  $('.content').addEventListener('click', async e => {
    const find = el => state.allowed.find(u => u.email === el.dataset[Object.keys(el.dataset)[0]]);
    const rm = e.target.closest('[data-rm]');
    const ro = e.target.closest('[data-role]');
    const inv = e.target.closest('[data-invite]');
    const nm = e.target.closest('[data-name]');
    if (inv) { const u = find(inv); if (u) sendInvite(u); }
    if (nm) {
      const u = find(nm);
      const name = await promptBox('שינוי שם', u ? u.name || '' : '', 'שם');
      if (name !== null && u) { await updateAllowed(u.email, { name }); toast('השם עודכן'); }
    }
    if (rm) {
      if (rm.dataset.rm === state.email) return toast('אי אפשר להסיר את עצמך');
      if (!await confirmBox('הסרת משתמש/ת', `להסיר את ${rm.dataset.rm}? הוא/היא לא יוכל/תוכל להיכנס יותר. המתכונים שלו/ה לא יימחקו.`, 'הסרה', 'danger')) return;
      await removeAllowed(rm.dataset.rm);
    }
    if (ro) await updateAllowed(ro.dataset.role, { role: ro.dataset.to });
  });
}


// ---------- help ----------

const HELP = [
  ['התקנה בטלפון ובמחשב', `<p><b>טלפון אנדרואיד:</b> פותחים את <a class="ext" href="${INSTALL_URL}">דף ההתקנה</a>, מורידים את האפליקציה ומתקינים. כשיוצאת גרסה חדשה מופיע כפתור במסך הפתיחה ובהגדרות. כדי לבדוק מיד אם יש עדכון: הגדרות ← "בדיקת עדכון".</p><p><b>מחשב:</b> נכנסים בדפדפן ל־<bdi dir="ltr">${APP_URL.replace('https://', '')}</bdi> עם אותו חשבון Google. אותם מתכונים מופיעים בשני המקומות.</p>`],
  ['חיפוש מתכון', `<p>מקלידים בתיבת החיפוש שם של מתכון ("עוגת שוקולד") או רכיב ("יוגורט"). החיפוש מוצא מילים שלמות, גם עם ו, ה, ב, ל, מ, ש או כ בתחילתן. את המילה האחרונה מספיק להתחיל: "חומוס עדש" מוצא את "חומוס עדשים". אם הסינון מסתיר את מה שחיפשתם, מופיע כפתור "הצגה בלי הסינון". כדי למצוא גם חלקי מילים, מסמנים "מצא גם חלק ממילה".</p>
    <p><b>לפי כמה רכיבים:</b> כותבים אותם עם פסיקים, למשל "תפוחי אדמה, קישוא וגזר". קודם מופיעים המתכונים שיש בהם הכול, ואחריהם מתכונים שיש בהם חלק, עם ציון מה חסר.</p>`],
  ['מילון מוצרים', `<p>בזכות המילון, "תפו״א" ו"תפוחי אדמה" נמצאים כאותו מוצר, ו"בצל" לא מוצא "אבקת מרק בצל". מוסיפים ומשנים שמות בהגדרות ← מילון מוצרים. המתכונים עצמם לא משתנים.</p>`],
  ['סינון וקטגוריות', `<p>הכפתור "סינון" פותח רשימות. לוחצים על רשימה כדי לפתוח אותה, ומסמנים בה דבר אחד או כמה:</p><ul>
    <li><b>לאיזו ארוחה</b> (בשרי, חלבי, פרווה): כל סימון מוסיף מתכונים. לארוחת בוקר מסמנים חלבי ופרווה.</li>
    <li><b>מה להכין</b> (קינוחים, סלטים, מרקים ועוד): גם כאן כל סימון מוסיף. "קינוחים" מסמן יחד עוגות, עוגיות ומתוקים אחרים.</li>
    <li><b>תנאי מיוחד</b> (חגים, ללא גלוטן): המתכון צריך להתאים לכל מה שמסומן.</li></ul>
    <p>סימון ברשימה נוספת תמיד מצמצם: קינוחים ופרווה יחד מציג רק קינוחים פרווה.</p>
    <p>"הצגת המתכונים" בתחתית חוזר למסך הראשי. שם מופיע מה שסימנת, ולחיצה על ✕ מבטלת. המספר ליד כל קטגוריה מראה כמה מתכונים ממנה מתאימים לשאר הבחירות. מוסיפים, משנים ומעבירים קטגוריות בין רשימות בהגדרות ← ניהול קטגוריות.</p>`],
  ['דפדוף, הכנה ועריכה', `<ul>
    <li>לחיצה על שם מתכון פותחת אותו לקריאה.</li>
    <li><b>התחל הכנה</b> פותח מצב הכנה: המסך לא נכבה, האות גדולה, ואפשר להגדיל או להקטין אותה עם א+ ו־א-. לחיצה על רכיב או על שלב מסמנת אותו ב־V, והוא נעלם מהרשימה. ליד הכותרת כתוב כמה בוצעו. לחיצה על זה מציגה אותם, ואז לחיצה על שורה מבטלת את הסימון, ו"החזרת כל הרכיבים" מבטל את כל סימוני הרכיבים בבת אחת.</li>
    <li><b>כמה מתכונים במקביל:</b> אפשר לעבור באמצע הכנה למתכון אחר, לרשימה או לכל מסך. הסימונים נשמרים לכל מתכון בנפרד, עד שלוחצים "סיום הכנה", והם מופיעים גם בטלפון וגם במחשב. הכפתור "המשך הכנה" מחזיר למקום שבו עצרתם באותו מכשיר.</li>
    <li><b>עריכה</b> מאפשרת לשנות כל חלק במתכון. השינויים נשמרים רק בלחיצה על "שמירה".</li>
    <li>בעריכה אפשר למלא גם זמני הכנה, רמת קושי (כמה קל להצליח), רמת מאמץ (כמה צריך להשקיע), איך מגישים, ו"צריך עוד" (כלים וציוד). כל אלה לא חובה, ומה שריק לא מוצג.</li>
    <li>אפשר לשמור כמה קישורים, כל אחד עם שם, למשל "מתכון" ו"סרטון".</li></ul>`],
  ['מתכונים מוכרים והערות לפעם הבאה', `<p>העיגול ליד שם המתכון מראה מה כבר ידוע עליו:</p><ul>
    <li><span class="dot good"></span><b>ירוק:</b> מוכר ומוצלח. מסמנים בכפתור שבראש המתכון.</li>
    <li><span class="dot fix"></span><b>כתום:</b> מצריך שיפור. מופיע לבד כשכותבים "הערות לפעם הבאה" במסך העריכה, למשל "יותר מדי מתוק". ההערה מוצגת בראש המתכון, גם במצב הכנה.</li>
    <li><span class="dot none"></span><b>אפור:</b> עוד לא הוגדר.</li></ul>
    <p>כשהשיפור הצליח, מסמנים "מוכר ומוצלח" וההערה נמחקת. כדי לסמן הרבה מתכונים ברצף: הגדרות ← סימון מתכונים מוכרים ומוצלחים. שם לחיצה על העיגול מסמנת, לחיצה על השם משנה אותו, והעין מציגה את המתכון ומאפשרת למחוק אותו. אפשר גם לסנן לפי העיגולים, ברשימה "מה כבר ניסיתי". הסימון אישי ולא עובר בשיתוף.</p>`],
  ['רשימות הכנה', `<p>מתכננים אירוע? מרכזים ברשימה את כל מה שרוצים להכין, ומסמנים V על מה שכבר בוצע.</p><ul>
    <li><b>יצירה:</b> "רשימות הכנה" במסך הפתיחה, ואז "רשימה חדשה". נותנים שם, ואם רוצים גם תאריך.</li>
    <li><b>שני מצבים:</b> "הכנה" לעבודה ו"עריכה" לבניית הרשימה. עוברים ביניהם במתג שלמעלה.</li>
    <li><b>במצב הכנה:</b> לחיצה על הריבוע מסמנת V, ולחיצה על השם פותחת את המתכון. החץ חזרה, גם מתוך ההכנה של המתכון, מחזיר לרשימה, ואפשר לעבור למתכון אחר. מתכון שנמצאים באמצע ההכנה שלו מסומן "בהכנה", ונפתח באותו מקום. סימון V, וגם מחיקה מהרשימה, מסיימים את ההכנה שלו.</li>
    <li><b>בהכנה עכשיו:</b> מתכונים שבאמצע הכנה ואינם ברשימה. ה־V שלידם מסיים את ההכנה. אותו V מופיע ליד מתכון שבאמצע הכנה גם במסך הפתיחה ובתוצאות החיפוש, לצד ה־+.</li>
    <li><b>במצב עריכה:</b> "הוספת מתכונים" מאפשר לסמן כמה יחד, ואפשר גם להקליד בתיבה ולבחור מהמתכונים שמופיעים מתחתיה. הכפתור "הוספה" מוסיף את מה שהוקלד כשורה חופשית. גוררים את הידית ⠿ כדי לסדר, ולוחצים על שם כדי להוסיף הערה (למשל "להכין בערב") או למחוק.</li>
    <li><b>מחוץ לרשימה:</b> ה־+ שליד כל מתכון במסך הפתיחה ובתוצאות החיפוש, והכפתור "הוספה לרשימה" בתוך מתכון.</li>
    <li><b>האייקון של הרשימה</b> בראש כל מסך מוביל ישר לרשימה האחרונה שפתחתם.</li>
    <li><b>שינויים ברשימה עצמה,</b> במצב עריכה: לחיצה על שם הרשימה משנה את השם ואת התאריך. "שימוש חוזר" יוצר רשימה חדשה מאותם מתכונים, בלי הסימונים.</li></ul>
    <p>הרשימות אישיות, ומופיעות בטלפון ובמחשב.</p>`],
  ['טיימר', `<p>במצב הכנה, זמנים שכתובים באופן ההכנה (למשל "⏱ 40 דקות" או "⏱ חצי שעה") מסומנים, ולחיצה עליהם מפעילה טיימר. כשכתוב טווח ("25-35 דקות") בוחרים כמה זמן. אפשר גם להפעיל טיימר בכל זמן שרוצים, עם כפתור השעון בראש המסך.</p>
    <p>בראש המסך, ליד האייקונים, מופיעה תגית קטנה עם הזמן שנשאר. כשיש כמה טיימרים, היא מראה את זה שיסתיים ראשון ואת מספר האחרים, למשל +2. לחיצה עליה מציגה את כולם, ואפשר לעצור אותו זמנית (❚❚) או לבטל אותו (✕). כשהזמן עובר נשמע צלצול והטלפון רוטט. באפליקציה בטלפון הטיימר מצלצל גם כשהיא סגורה. במחשב צריך להשאיר את הדף פתוח. באפליקציה בטלפון בוחרים צליל ורטט בהגדרות ← צלצול הטיימר.</p>`],
  ['הוספת מתכון', `<p>לוחצים על ה־<b>+</b> במסך הפתיחה ובוחרים:</p><ul>
    <li><b>הדבקת טקסט:</b> מעתיקים מתכון ומדביקים. האפליקציה מפרידה לבד בין השם, הרכיבים ואופן ההכנה. מה שהיא לא בטוחה לגביו מסומן בצהוב, והכפתור ⇄ מעביר שורה בין רכיבים לאופן הכנה. פורמט מומלץ: שם בשורה הראשונה, אחריו הרכיבים, שורה ריקה, ואופן ההכנה. גם שורות כמו "צריך עוד: קערה, מיקסר", "רמת קושי: קל" ו"זמן הכנה כולל: שעה" מזוהות לבד.</li>
    <li><b>הכתבה קולית:</b> לוחצים על המיקרופון ומקריאים. אומרים "שורה חדשה" כדי לרדת שורה, ו"שורה ריקה" בין הרכיבים לאופן ההכנה.</li>
    <li><b>הקלדה:</b> טופס ריק.</li></ul>
    <p>אם כבר יש מתכון באותו שם, האפליקציה שואלת אם להוסיף מתכון חדש.</p>`],
  ['שיתוף מתכונים', `<ul>
    <li><b>מתכון אחד:</b> בעמוד המתכון לוחצים על אייקון השיתוף בראש המסך ובוחרים מישהו מהרשימה, או כותבים כתובת מייל. משתמש של Matkon מקבל את המתכון באפליקציה ומחליט אם להוסיף אותו. מי שלא משתמש ב־Matkon מקבל את המתכון כטקסט במייל.</li>
    <li><b>כל המתכונים:</b> בהגדרות ← "שיתוף כל המתכונים". מתאים לבן משפחה חדש.</li>
    <li><b>עדכונים:</b> מתכון ששותף נשאר מקושר. כשמישהו מתקן אותו, כל השאר מקבלים הודעה, יכולים לראות מה השתנה ולבחור אם לעדכן. הקטגוריות וההערות של כל אחד נשארות שלו.</li>
    <li>הודעות חדשות מופיעות בפס בראש מסך הפתיחה.</li></ul>`],
  ['מחיקת מתכון', `<p>במסך העריכה, למטה: "מחיקת המתכון". המחיקה דורשת אישור כפול. המתכון עובר לסל המחזור (בהגדרות), ואפשר לשחזר אותו משם במשך 30 יום.</p>`],
  ['גיבוי וייצוא', `<ul>
    <li><b>גיבוי ל־Google Drive:</b> באפליקציה בטלפון מפעילים פעם אחת, ומאז היא מגבה לבד פעם ביום אם משהו השתנה, גם כשהיא סגורה. בדפדפן מופיע פס עם כפתור "גיבוי". העותקים נשמרים בתיקייה Matkon ב־Drive שלך, 30 האחרונים. האפליקציה רואה ב־Drive רק קבצים שהיא יצרה.</li>
    <li><b>שחזור:</b> בהגדרות ← "גיבוי ושחזור". מתכונים שהוספת אחרי הגיבוי לא נמחקים.</li>
    <li><b>ייצוא לקובץ:</b> באותו מסך, כל המתכונים בקובץ טקסט אחד שאפשר לקרוא, להדפיס ולשלוח.</li></ul>`],
  ['עותק במכשיר', `<p>אפשר לבחור בהגדרות, בכל מכשיר בנפרד, אם לשמור בו עותק של המתכונים. עם עותק הם נפתחים גם בלי אינטרנט, אבל מי שמשתמש במכשיר עלול להצליח לראות אותם, גם אחרי יציאה מהחשבון. במחשב משותף מומלץ לא לשמור. בכל מקרה המתכונים שמורים בחשבון שלך.</p>`],
  ['הגדרות', `<p>בגלגל השיניים: השם שלכם, מצב תצוגה (בהיר, כהה או לפי המכשיר), הצבע המרכזי, שיתוף כל המתכונים, גיבוי, סל המחזור, עותק במכשיר וניהול קטגוריות. מנהלים יכולים גם להוסיף משתמשים ולשלוח להם הזמנה במייל.</p>`],
  ['ניווט', `<p>החץ בראש המסך חוזר צעד אחד אחורה, ושומר על החיפוש והסינון. אייקון הבית חוזר למסך הפתיחה נקי, בלי חיפוש ובלי סינון. אייקון הרשימה פותח את רשימת ההכנה האחרונה. סימן השאלה פותח את העזרה הזו.</p>`]
];

function renderHelp() {
  shell({
    back: '#/',
    title: 'עזרה',
    body: `<div class="help">${HELP.map(([t, h]) => `<details class="card"><summary>${t}</summary>${h}</details>`).join('')}</div>
      <p class="muted small center">גרסה <bdi>${VERSION}</bdi></p>`
  });
}

// ---------- settings ----------

function renderSettings() {
  shell({
    back: '#/',
    title: 'הגדרות',
    body: `
      <div class="card">
        <h3>השם שלי</h3>
        <p class="muted small">השם מופיע בהזמנות שאת/ה שולח/ת ובשיתופים.</p>
        <div class="name-row"><input class="field" id="my-name" value="${esc(state.profile.name)}" placeholder="השם שלך"><button class="btn" id="save-name">שמירה</button></div>
      </div>
      <div class="card">
        <h3>מראה</h3>
        <div class="seg" id="mode">
          ${[['system', 'לפי המכשיר'], ['light', 'בהיר'], ['dark', 'כהה']].map(([v, l]) => `<button data-mode="${v}" class="${theme.mode === v ? 'on' : ''}">${l}</button>`).join('')}
        </div>
        <div class="swatches" id="colors">
          ${Object.entries(PALETTE).map(([k, p]) => `<button class="swatch ${theme.color === k ? 'on' : ''}" data-color="${k}" style="background:${p.light[0]}" aria-label="${esc(p.label)}" title="${esc(p.label)}">${theme.color === k ? ICON.check : ''}</button>`).join('')}
        </div>
      </div>
      <div class="card">
        <h3>שיתוף כל המתכונים</h3>
        <p class="muted small">שליחת כל המתכונים שלך למשתמש/ת אחר/ת של Matkon. הם יתווספו אצלו/ה רק אחרי אישור.</p>
        <button class="btn" id="share-all">שיתוף כל המתכונים</button>
      </div>
      ${hasSound() ? `<div class="card">
        <h3>צלצול הטיימר</h3>
        <p class="muted small">נשמר בטלפון הזה בלבד. צליל נוכחי: <b>${esc(phone.sound || 'ללא צליל')}</b></p>
        <div class="row-btns"><button class="btn" id="pick-sound">בחירת צליל</button><button class="btn" id="try-sound">ניסיון</button></div>
        <label class="check-line"><input type="checkbox" id="vibrate" ${phone.vibrate ? 'checked' : ''}> רטט</label>
      </div>` : ''}
      <ul class="menu">
        <li><a href="#/mark">סימון מתכונים מוכרים ומוצלחים</a></li>
        <li><a href="#/categories">ניהול קטגוריות</a></li>
        <li><a href="#/products">מילון מוצרים</a></li>
        <li><a href="#/backup">גיבוי, שחזור וייצוא</a></li>
        <li><a href="#/trash">סל המחזור</a></li>
        ${isAdmin() ? '<li><a href="#/users">ניהול משתמשים</a></li>' : ''}
      </ul>
      <div class="card">
        <h3>עותק במכשיר הזה</h3>
        <div class="seg" id="copy">
          <button data-copy="keep" class="${deviceCopy() !== 'none' ? 'on' : ''}">לשמור</button>
          <button data-copy="none" class="${deviceCopy() === 'none' ? 'on' : ''}">לא לשמור</button>
        </div>
        <p class="muted small">${COPY_TEXT}</p>
      </div>
      ${isAndroidBrowser ? `<div class="card"><h3>אפליקציה לטלפון</h3><p>עם גיבוי יומי אוטומטי וטיימר שמצלצל גם כשהיא סגורה.</p><a class="btn primary" href="${INSTALL_URL}">לדף ההתקנה</a></div>` : installEvent ? '<div class="card"><h3>התקנה</h3><p>התקנת Matkon כאפליקציה במחשב.</p><button class="btn primary" data-install>התקנה</button></div>' : ''}
      <div class="card">
        <h3>גרסה ועדכונים</h3>
        <p>גרסה <bdi>${VERSION}</bdi></p>
        <button class="btn" data-check-update>בדיקת עדכון</button>
        ${appOutdated() ? `<p>יש גם עדכון שצריך להתקין בטלפון. מתקינים מעל האפליקציה הקיימת, בלי להסיר אותה.</p><a class="btn primary" href="${APK_URL}" target="_blank">התקנה</a>` : ''}
      </div>
      <div class="card">
        <p>מחובר/ת בתור <bdi dir="ltr">${esc(state.email)}</bdi></p>
        <button class="btn" id="logout">יציאה מהחשבון</button>
      </div>
      <p class="center"><button class="ver-btn" data-check-update>Matkon · גרסה <bdi>${VERSION}</bdi></button></p>`
  });
  $$('[data-check-update]').forEach(b => { b.onclick = checkUpdate; });
  $('#logout').onclick = async () => { if (await confirmBox('יציאה מהחשבון', deviceCopy() === 'none' ? 'לצאת מהחשבון במכשיר הזה?' : 'לצאת מהחשבון? העותק שבמכשיר יישאר. אפשר לשנות את זה בהגדרות, ב"עותק במכשיר הזה".', 'יציאה')) logout(); };
  $('#share-all').onclick = () => openShare(null);
  if (hasSound()) {
    $('#pick-sound').onclick = async () => {
      try { Object.assign(phone, await ask('soundPick')); if (location.hash === '#/settings') renderSettings(); }
      catch (e) { if (e.code !== 'app/cancelled') { console.error(e); toast('בחירת הצליל לא הצליחה'); } }
    };
    $('#try-sound').onclick = () => ask('soundTest').catch(e => { console.error(e); toast('ההשמעה לא הצליחה'); });
    $('#vibrate').onchange = e => { phone.vibrate = e.target.checked; ask('soundVibrate', { on: phone.vibrate }).catch(console.error); };
  }
  $('#save-name').onclick = async () => {
    const v = $('#my-name').value.trim();
    if (!v) return toast('צריך למלא שם');
    try { await saveMyName(v); toast('השם נשמר'); } catch (e) { console.error(e); toast('השמירה לא הצליחה'); }
  };
  const setLook = async t => {
    applyTheme(t);
    renderSettings();
    try { await saveTheme(theme); } catch (e) { console.error(e); }
  };
  $('#mode').onclick = e => { const b = e.target.closest('[data-mode]'); if (b) setLook({ ...theme, mode: b.dataset.mode }); };
  $('#colors').onclick = e => { const b = e.target.closest('[data-color]'); if (b) setLook({ ...theme, color: b.dataset.color }); };
  $('#copy').onclick = e => { const b = e.target.closest('[data-copy]'); if (b && !b.classList.contains('on')) changeCopy(b.dataset.copy); };
}

// ---------- the copy kept on this device ----------

const COPY_TEXT = 'עם עותק, המתכונים נפתחים גם בלי אינטרנט, אבל מי שמשתמש במכשיר הזה עלול להצליח לראות אותם, גם אחרי יציאה מהחשבון. במחשב משותף מומלץ לא לשמור. בכל מקרה, המתכונים שמורים בחשבון שלך.';

async function changeCopy(mode) {
  if (mode === 'none') toast('מוחק את העותק…', 4000);
  try {
    const res = await setDeviceCopy(mode);
    if (res === 'pending') { toast('יש שינויים שעוד לא נשמרו בענן. התחברו לאינטרנט ונסו שוב.', 4500); return; }
    if (res === 'reload') { location.reload(); return; }
    if (location.hash === '#/settings') renderSettings();
  } catch (e) { console.error(e); toast('השינוי לא הצליח. נסו שוב.'); }
}
// Asked once on each device, after the first sign-in.
let askedCopy = false;
async function askCopyOnce() {
  if (askedCopy || deviceCopy() || !state.role) return;
  askedCopy = true;
  const v = await modal({
    title: 'לשמור עותק של המתכונים במכשיר הזה?',
    text: `${COPY_TEXT} אפשר לשנות את הבחירה בכל זמן בהגדרות.`,
    buttons: [{ label: 'לשמור', value: 'keep', kind: 'primary' }, { label: 'לא לשמור', value: 'none' }]
  });
  if (v) changeCopy(v);
}

// ---------- recycle bin ----------

function renderTrash() {
  shell({ back: '#/settings', title: 'סל המחזור', body: `<p class="hint">מתכונים שנמחקו נשמרים כאן ${TRASH_DAYS} יום.</p><div id="trash"><p class="muted">טוען…</p></div>` });
  const el = $('#trash');
  let items = [];
  const off = watchTrash(list => {
    if (!list) { el.innerHTML = '<p class="empty muted">אין גישה לסל המחזור כרגע.</p>'; return; }
    items = list;
    el.innerHTML = list.length ? `<ul class="manage">${list.map(r => {
      const left = Math.max(1, Math.ceil(TRASH_DAYS - (Date.now() - r.deletedAt) / 86400000));
      return `<li><span>${esc(r.title)}<br><span class="muted small">${left === 1 ? 'יימחק תוך יום' : `יימחק בעוד <bdi>${left}</bdi> ימים`}</span></span>
        <span class="acts"><button class="btn small" data-back="${esc(r.id)}">שחזור</button><button class="btn small danger" data-gone="${esc(r.id)}">מחיקה לצמיתות</button></span></li>`;
    }).join('')}</ul>` : '<p class="empty muted">סל המחזור ריק.</p>';
  });
  window.addEventListener('hashchange', off, { once: true });
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-back]'), g = e.target.closest('[data-gone]');
    const r = items.find(x => x.id === (b?.dataset.back || g?.dataset.gone));
    if (!r) return;
    try {
      if (b) { await restoreFromTrash(r); toast('המתכון שוחזר'); }
      else if (await confirmBox('מחיקה לצמיתות', `למחוק את "${r.title}" לצמיתות? אי אפשר יהיה לשחזר אותו מכאן.`, 'מחיקה', 'danger')) await deleteForever(r.id);
    } catch (err) { console.error(err); toast('הפעולה לא הצליחה. נסו שוב.'); }
  });
}

// ---------- backup, restore, export ----------

const dateHe = d => d.split('-').reverse().map(Number).join('.');

function renderBackup() {
  const d = state.settings.drive;
  shell({
    back: '#/settings',
    title: 'גיבוי, שחזור וייצוא',
    body: `
      <div class="card">
        <h3>גיבוי ל־Google Drive</h3>
        <p class="muted small">${d ? `הגיבוי האחרון: <bdi>${esc(dateHe(d.date))}</bdi>.` : 'עוד לא נעשה גיבוי.'} העותק נשמר בתיקייה Matkon ב־Drive שלך. האפליקציה רואה שם רק קבצים שהיא יצרה.</p>
        ${isApp ? `<p><b>גיבוי יומי אוטומטי: ${phone.autoBackup ? 'פעיל' : 'כבוי'}</b></p>
          ${phone.autoBackup ? '<button class="btn" id="auto-off">כיבוי</button>' : '<button class="btn primary" data-backup>הפעלה</button>'}` : ''}
        <button class="btn ${isApp ? '' : 'primary'}" data-backup data-once="1">גיבוי עכשיו</button>
        ${!isApp && d?.auto ? '<p class="muted small">הטלפון שלך מגבה לבד פעם ביום.</p>' : ''}
      </div>
      <div class="card">
        <h3>שחזור מגיבוי</h3>
        <p class="muted small">מתכונים שהוספת אחרי הגיבוי לא יימחקו.</p>
        <button class="btn" id="list-backups">בחירת גיבוי</button>
        <div id="backups"></div>
      </div>
      <div class="card">
        <h3>ייצוא לקובץ</h3>
        <p class="muted small">כל המתכונים בקובץ טקסט אחד, בלי ההערות והקטגוריות. אפשר לקרוא, להדפיס, לשלוח, וגם להדביק בחזרה לאפליקציה.</p>
        <button class="btn" id="export">ייצוא כל המתכונים</button>
      </div>`
  });
  if ($('#auto-off')) $('#auto-off').onclick = async () => { await setAutoBackup(false); renderBackup(); };
  $('#export').onclick = async () => {
    const list = sortedRecipes();
    if (!list.length) return toast('אין מתכונים לייצוא');
    const name = `Matkon-recipes-${new Date().toLocaleDateString('en-CA')}.txt`;
    const text = '\ufeff' + recipesToText(list).replace(/\n/g, '\r\n');
    if (isApp) {
      try { await ask('saveText', { name, text }); toast(`${list.length} מתכונים נשמרו לקובץ`); } catch (e) { if (e.code !== 'app/cancelled') { console.error(e); toast('השמירה לא הצליחה'); } }
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast(`${list.length} מתכונים נשמרו לקובץ`);
  };
  const listEl = $('#backups');
  $('#list-backups').onclick = async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const files = await driveBackups();
      listEl.innerHTML = files.length ? `<div class="chips wrap">${files.map(f => `<button class="chip" data-file="${esc(f.id)}"><bdi>${esc(dateHe(f.date))}</bdi></button>`).join('')}</div>` : '<p class="muted small">לא נמצאו גיבויים.</p>';
    } catch (err) { driveError(err); }
    btn.disabled = false;
  };
  listEl.onclick = async e => {
    const f = e.target.closest('[data-file]');
    if (!f) return;
    try {
      const { missing, different, ...lists } = await openBackup(f.dataset.file);
      const plans = Object.keys(lists.lists).length;
      if (!missing.length && !different.length && !plans) return toast('כל המתכונים שבגיבוי כבר נמצאים אצלך, בלי הבדלים.', 3500);
      const buttons = [];
      if (missing.length) buttons.push({ label: `החזרת החסרים (${missing.length})`, value: 'missing', kind: 'primary' });
      else if (plans) buttons.push({ label: `החזרת רשימות ההכנה (${plans})`, value: 'missing', kind: 'primary' });
      if (different.length) buttons.push({ label: missing.length || plans ? 'החזרת הכול' : `החזרת הגרסה הקודמת (${different.length})`, value: 'all', kind: 'danger' });
      buttons.push({ label: 'ביטול', value: null });
      const v = await modal({
        title: 'שחזור מגיבוי',
        text: `חסרים אצלך ${missing.length} מתכונים, ו־${different.length} השתנו מאז הגיבוי.${different.length ? ' החזרה של מתכון שהשתנה תחליף את הגרסה הנוכחית שלו.' : ''}${plans ? ` יוחזרו גם רשימות הכנה שחסרות אצלך: ${plans}.` : ''}`,
        buttons
      });
      if (!v) return;
      const list = v === 'missing' ? missing : [...missing, ...different];
      await restoreRecipes(list, lists);
      toast(list.length ? `${list.length} מתכונים שוחזרו` : 'רשימות ההכנה שוחזרו', 3500);
    } catch (err) { driveError(err); }
  };
}

// ---------- start ----------

onChange(what => {
  if (what === 'settings' && state.settings.theme && JSON.stringify(state.settings.theme) !== JSON.stringify(theme)) {
    applyTheme(state.settings.theme);
    if (location.hash === '#/settings') renderSettings();
  }
  if (what === 'profile' && location.hash === '#/settings' && document.activeElement?.id !== 'my-name') renderSettings();
  if (what === 'recipes' || what === 'lists' || what === 'cooking') moveOldCooking();
  if (what === 'recipes' || what === 'settings' || what === 'error') {
    const h = location.hash || '#/';
    if (h === '#/' || h === '#') drawHomeList();
    else if (/^#\/r\/[^/]+$/.test(h) && !document.querySelector('.modal-wrap')) {
      const id = h.split('/')[2];
      if (state.recipes.has(id)) renderRecipe(id);
    }
  }
  if (what === 'cooking' && /^(#\/?)?$/.test(location.hash)) drawHomeList();
  if (what === 'cooking') { const b = $('[data-start-cook]'); if (b) b.textContent = cookLabel(b.dataset.startCook); }
  if (redraw && ['recipes', 'lists', 'settings', 'cooking'].includes(what)) redraw();
  if (what === 'allowed' && location.hash === '#/users') renderUsers();
  if (what === 'inbox') {
    if (location.hash === '#/inbox') renderInbox();
    else drawInboxBar();
  }
});

appEl.innerHTML = '<div class="center-screen"><p class="muted">טוען…</p></div>';
loadTimers();
phoneReady.then(() => watchAuth(() => { route(); askCopyOnce(); }));

// A new version takes over by itself when nothing is in the middle; otherwise a button offers it.
function newVersion() {
  const h = location.hash || '#/';
  const busy = (view && view.dirty && view.dirty()) || timers.length || document.querySelector('.modal-wrap')
    || home.open || $('#q')?.value || !(h === '#/' || h === '#');
  if (!busy) { location.reload(); return; }
  if ($('.update-bar')) return;
  const bar = document.createElement('div');
  bar.className = 'update-bar';
  bar.innerHTML = '<span>יש גרסה חדשה</span><button class="btn small">רענון</button>';
  $('button', bar).onclick = () => location.reload();
  document.body.appendChild(bar);
}
let updating = false;   // asked for by a touch, so nothing is in the middle
if ('serviceWorker' in navigator) {
  const sw = navigator.serviceWorker;
  let old = !!sw.controller;   // on the first visit there is nothing to replace
  sw.addEventListener('controllerchange', () => { if (updating) location.reload(); else if (old) newVersion(); old = true; });
  sw.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
    const look = () => { if (!document.hidden) reg.update().catch(() => {}); };
    look();   // the browser by itself may put it off, also after the app was closed
    document.addEventListener('visibilitychange', look);
    setInterval(look, 30 * 60000);
  }).catch(e => console.warn('sw', e));
}

// Settings: looks for a new version now, and moves to it.
async function checkUpdate() {
  if (updating) return;
  toast('בודק אם יש עדכון…');
  let latest;
  try { latest = (await (await fetch(`./js/config.js?now=${Date.now()}`, { cache: 'no-store' })).text()).match(/\bVERSION = '([\d.]+)'/)[1]; }
  catch { toast('הבדיקה לא הצליחה. צריך חיבור לאינטרנט.', 3500); return; }
  if (!newer(latest, VERSION)) { toast(`הגרסה מעודכנת (${VERSION})`, 3500); return; }
  updating = true;
  toast(`מעדכן לגרסה ${latest}…`, 8000);
  const reg = await navigator.serviceWorker?.getRegistration();
  await reg?.update().catch(() => {});
  // The new files may already be in place, with only this page still old.
  if (reg && !reg.installing && !reg.waiting && await caches.has(`matkon-${latest}`)) { location.reload(); return; }
  // Usually the new files take over and the page opens again. If not, start from clean files.
  setTimeout(async () => {
    try {
      await reg?.unregister();
      await Promise.all((await caches.keys()).filter(k => k.startsWith('matkon-')).map(k => caches.delete(k)));
    } catch (e) { console.warn('update', e); }
    location.reload();
  }, 12000);
}
