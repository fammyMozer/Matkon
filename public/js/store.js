// Data access: Firebase auth, user permissions, recipes and settings.
import {
  initializeApp, getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect,
  signInWithCredential, reauthenticateWithPopup, getRedirectResult, onAuthStateChanged, signOut,
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache,
  terminate, clearIndexedDbPersistence, waitForPendingWrites,
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where,
  onSnapshot, writeBatch, serverTimestamp, arrayUnion, arrayRemove, increment
} from './vendor/firebase.js';
import { firebaseConfig, OWNER_EMAIL, DEFAULT_CATEGORIES, DEFAULT_TOOLS, GROUPS } from './config.js';
import { searchText, sortHe, linksOf, DETAILS } from './text.js';
import { buildGlossary } from './products.js';
import { listBackups, readBackup, writeBackup } from './drive.js';
import { isApp, app as phone, ask } from './native.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// ---------- the copy kept on this device ----------

// 'keep' - recipes are kept on the device and open without internet.
// 'none' - nothing is kept. null - this person was not asked yet on this device.
export const deviceCopy = () => { try { return localStorage.getItem('deviceCopy'); } catch { return null; } };
const keepsCopy = deviceCopy() !== 'none';
if (!keepsCopy) dropCopyFiles();

const db = initializeFirestore(app, {
  localCache: keepsCopy ? persistentLocalCache({ tabManager: persistentMultipleTabManager() }) : memoryLocalCache()
});

// Removes what an earlier 'keep' left behind (also when another tab was still using it).
async function dropCopyFiles() {
  try {
    (await indexedDB.databases()).filter(d => (d.name || '').startsWith('firestore/')).forEach(d => indexedDB.deleteDatabase(d.name));
    localStorage.removeItem('recent');
  } catch (e) { console.warn('device copy', e); }
}

const wait = ms => new Promise(r => setTimeout(r, ms));

// Returns 'pending' when there are changes that did not reach the cloud yet.
export async function setDeviceCopy(mode) {
  if (mode === 'none' && keepsCopy) {
    const synced = await Promise.race([waitForPendingWrites(db).then(() => true), wait(4000).then(() => false)]);
    if (!synced) return 'pending';
    localStorage.setItem('deviceCopy', mode);
    stopAll();
    await terminate(db);
    await clearIndexedDbPersistence(db).catch(e => console.warn('device copy', e));
    await dropCopyFiles();
    return 'reload';
  }
  localStorage.setItem('deviceCopy', mode);
  return keepsCopy === (mode === 'keep') ? 'done' : 'reload';
}

// A write is safe on the device at once and reaches the cloud when there is internet,
// so nobody has to wait for it. Without a device copy it must reach the cloud now.
async function settle(p) {
  if (keepsCopy) {
    p.catch(() => {});
    return Promise.race([p, wait(navigator.onLine ? 5000 : 0)]);
  }
  return Promise.race([p, wait(12000).then(() => { throw new Error('offline'); })]);
}

function blankSettings() { return { categories: [...DEFAULT_CATEGORIES], groups: {}, products: {}, theme: null, drive: null }; }

export const state = {
  user: null,          // Firebase user
  email: '',
  role: null,          // 'owner' | 'admin' | 'user' | null (no access)
  recipes: new Map(),  // id -> recipe
  lists: new Map(),    // id -> {id, name, date, created, items: [{id, r, title, text, done, pos}]}
  listsReady: false,
  cooking: new Map(),  // recipe id -> {at, done: {line key: its words}}, or null when it was finished
  cookingReady: false,
  settings: blankSettings(),
  glossary: buildGlossary(),
  allowed: [],         // [{email, role, name}] for admins
  profile: { name: '' },
  inbox: [],           // items shared with me, waiting for an answer
  ownerName: '',
  ready: false,
  settingsReady: false,
  loadError: ''
};

const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
// A copy, because a listener may add another one while this runs.
function emit(what) { [...listeners].forEach(fn => fn(what)); }

let unsubs = [];
function stopAll() { unsubs.forEach(u => u()); unsubs = []; }

// ---------- auth ----------

export async function login() {
  if (isApp) {
    const { idToken } = await ask('signIn');
    await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
    return;
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) {
      await signInWithRedirect(auth, provider);
    } else if (e && e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') {
      throw e;
    }
  }
}
export function logout() {
  if (isApp) { phone.autoBackup = false; ask('signOut').catch(() => {}); }
  return signOut(auth);
}

export function watchAuth(cb) {
  getRedirectResult(auth).catch(() => {});
  return onAuthStateChanged(auth, async user => {
    stopAll();
    state.user = user;
    state.email = user ? (user.email || '').toLowerCase() : '';
    state.role = null;
    state.recipes = new Map();
    state.lists = new Map();
    state.listsReady = false;
    state.cooking = new Map();
    state.cookingReady = false;
    state.settings = blankSettings();
    state.glossary = buildGlossary();
    state.settingsReady = false;
    state.inbox = [];
    state.allowed = [];
    driveToken = null;
    state.ready = false;
    state.loadError = '';
    if (user) {
      state.role = await resolveRole(state.email);
      if (state.role) startData();
    }
    cb(user);
  });
}

async function resolveRole(email) {
  if (email === OWNER_EMAIL) return 'owner';
  try {
    const snap = await getDoc(doc(db, 'allowed', email));
    if (snap.exists()) return snap.data().role === 'admin' ? 'admin' : 'user';
  } catch (e) { /* no permission means no access */ }
  return null;
}

export const isAdmin = () => state.role === 'owner' || state.role === 'admin';

// ---------- live data ----------

function userCol(name) { return collection(db, 'users', state.user.uid, name); }
function listsRef() { return doc(db, 'users', state.user.uid, 'meta', 'lists'); }
function cookingRef() { return doc(db, 'users', state.user.uid, 'meta', 'cooking'); }
function settingsRef() { return doc(db, 'users', state.user.uid, 'meta', 'settings'); }

function startData() {
  emptyOldTrash().catch(e => console.warn('trash', e));
  setDoc(doc(db, 'users', state.user.uid), {
    email: state.email, lastSeen: serverTimestamp()
  }, { merge: true }).catch(() => {});

  unsubs.push(onSnapshot(doc(db, 'users', state.user.uid), snap => {
    const d = snap.exists() ? snap.data() : {};
    if (!d.name && state.user.displayName) {
      setDoc(doc(db, 'users', state.user.uid), { name: state.user.displayName }, { merge: true }).catch(() => {});
    }
    state.profile = { name: d.name || state.user.displayName || '' };
    if (state.role === 'owner' && state.profile.name && state.profile.name !== state.ownerName) {
      setDoc(doc(db, 'app', 'owner'), { name: state.profile.name }, { merge: true }).catch(() => {});
    }
    emit('profile');
  }, err => console.error(err)));

  unsubs.push(onSnapshot(userCol('recipes'), snap => {
    snap.docChanges().forEach(ch => {
      if (ch.type === 'removed') state.recipes.delete(ch.doc.id);
      else {
        const r = { id: ch.doc.id, ...ch.doc.data() };
        r._search = searchText(r);
        state.recipes.set(ch.doc.id, r);
      }
    });
    state.ready = true;
    state.loadError = '';
    emit('recipes');
  }, err => { console.error(err); state.loadError = err.code || 'unknown'; state.ready = true; emit('error'); }));

  unsubs.push(onSnapshot(settingsRef(), snap => {
    const d = snap.exists() ? snap.data() : {};
    state.settings = {
      categories: withNewCategories(d),
      groups: d.groups || {},
      products: d.products || {},
      theme: d.theme || null,
      drive: d.drive || null
    };
    state.glossary = buildGlossary(state.settings.products);
    state.settingsReady = true;
    emit('settings');
  }, err => console.error(err)));

  unsubs.push(onSnapshot(listsRef(), snap => {
    state.lists = readLists(snap.exists() ? snap.data().lists : {});
    state.listsReady = true;
    emit('lists');
  }, err => console.error(err)));

  unsubs.push(onSnapshot(cookingRef(), snap => {
    state.cooking = new Map(Object.entries((snap.exists() && snap.data().recipes) || {}).map(([id, c]) => [id, c && {
      at: c.at || 0, done: Object.fromEntries(Object.entries(c.done || {}).filter(([, words]) => words !== null))
    }]));
    state.cookingReady = true;
    emit('cooking');
  }, err => { console.error(err); state.cookingReady = true; emit('cooking'); }));

  unsubs.push(onSnapshot(doc(db, 'app', 'owner'), snap => {
    state.ownerName = snap.exists() ? snap.data().name || '' : '';
  }, () => {}));

  unsubs.push(onSnapshot(collection(db, 'inbox', state.email, 'items'), snap => {
    state.inbox = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.seconds || b.createdAt || 0) - (a.createdAt?.seconds || a.createdAt || 0));
    emit('inbox');
  }, err => console.error(err)));

  {
    unsubs.push(onSnapshot(collection(db, 'allowed'), snap => {
      state.allowed = snap.docs.map(d => ({ email: d.id, ...d.data() }))
        .sort((a, b) => a.email.localeCompare(b.email));
      emit('allowed');
    }, err => console.error(err)));
  }
}

// Categories that were added to the app after a list was saved. Once the list is saved again, it is taken as it is.
const CAT_VERSION = 4;
const ADDED = { 2: ['ללא גלוטן'], 3: ['בשרי', 'פרווה'], 4: ['טיגון', 'תוספות'] };
function withNewCategories(d) {
  if (!Array.isArray(d.categories)) return [...DEFAULT_CATEGORIES];
  const added = Object.entries(ADDED).filter(([v]) => (d.catVersion || 1) < v).flatMap(([, c]) => c);
  return [...new Set([...d.categories, ...added])];
}

// ---------- recipes ----------

export function sortedRecipes() {
  return [...state.recipes.values()].sort((a, b) => sortHe(a.title || '', b.title || ''));
}

function cleanRecipe(r) {
  const links = linksOf(r);
  return {
    title: (r.title || '').trim(),
    source: (r.source || '').trim(),
    link: links[0]?.url || '',
    links: links.length > 1 || links[0]?.name ? links : [],   // only when the one link does not say it all
    yield: (r.yield || '').trim(),
    ...Object.fromEntries(DETAILS.map(d => [d.key, String(r[d.key] || '').trim()])),
    tools: [...new Set((r.tools || []).map(x => String(x).trim()).filter(Boolean))],
    notes: (r.notes || '').trim(),
    good: !!r.good,
    categories: [...new Set(r.categories || [])],
    sections: (r.sections || []).map(s => ({
      title: (s.title || '').trim(),
      ingredients: (s.ingredients || []).map(x => x.trim()).filter(Boolean),
      steps: (s.steps || []).map(x => x.trim()).filter(Boolean)
    })).filter(s => s.title || s.ingredients.length || s.steps.length)
  };
}

// ---------- lists of what to prepare ----------

// All the lists are in one document. Every line is written by itself, so marks made on two
// devices do not undo each other. null instead of a list or a line: it was deleted.
function readLists(raw) {
  return new Map(Object.entries(raw || {}).filter(([, l]) => l && l.name).map(([id, l]) => [id, {
    id, name: l.name, date: l.date || '', created: l.created || 0,
    items: Object.entries(l.items || {}).filter(([, x]) => x && (x.r || x.text))
      .map(([iid, x]) => ({ id: iid, r: x.r || '', title: x.title || '', text: x.text || '', note: x.note || '', done: !!x.done, pos: x.pos || 0 }))
      .sort((a, b) => a.pos - b.pos || (a.id < b.id ? -1 : 1))
  }]));
}
const newId = () => doc(userCol('recipes')).id;
const writeLists = lists => settle(setDoc(listsRef(), { lists }, { merge: true }));
export const sortedLists = () => [...state.lists.values()].sort((a, b) => b.created - a.created);

// entries: [{r, title}] for recipes, [{text}] for free lines
const asItems = (entries, from) => Object.fromEntries(entries.map((x, i) => [newId(),
  { ...(x.r ? { r: x.r, title: x.title || '' } : { text: x.text }), ...(x.note ? { note: x.note } : {}), done: false, pos: from + i }]));
export async function createList(name, date, entries = []) {
  const id = newId();
  await writeLists({ [id]: { name, date, created: Date.now(), items: asItems(entries, 1) } });
  return id;
}
export const saveList = (id, patch) => writeLists({ [id]: patch });
export const deleteList = id => writeLists({ [id]: null });
export const addToList = (l, entries) => saveList(l.id, { items: asItems(entries, Math.max(0, ...l.items.map(x => x.pos)) + 1) });
export const saveLine = (listId, lineId, patch) => saveList(listId, { items: { [lineId]: patch } });
// ids: the lines in their new order. A line that is not among them keeps its own place.
export function orderLines(l, ids) {
  const moved = new Set(ids);
  let i = 0;
  const all = l.items.map(x => (moved.has(x.id) ? ids[i++] : x.id));
  return saveList(l.id, { items: Object.fromEntries(all.map((id, n) => [id, { pos: n + 1 }])) });
}
// The same shape as in the cloud, for the backup.
const listsData = () => Object.fromEntries([...state.lists.values()].sort((a, b) => (a.id < b.id ? -1 : 1)).map(l => [l.id, {
  name: l.name, date: l.date, created: l.created,
  items: Object.fromEntries(l.items.map(({ id, r, title, text, note, done, pos }) => [id, { ...(r ? { r, title } : { text }), ...(note ? { note } : {}), done, pos }]))
}]));

// ---------- recipes in the middle of cooking ----------

// All of them are in one document. Every mark is written by itself, so marks made on two devices
// at the same time are all kept. The screen does not wait for the cloud: the change is seen at once.
const writeCooking = recipes => settle(setDoc(cookingRef(), { recipes }, { merge: true }));
export const cookState = id => state.cooking.get(id) || null;
export const cookingNow = () => [...state.cooking].filter(([id, c]) => c && state.recipes.has(id))
  .sort((a, b) => b[1].at - a[1].at).map(([id]) => state.recipes.get(id));
// done: all the marked lines. Only what changed is written.
export async function saveCooking(id, done = {}) {
  const now = cookState(id), was = now?.done || {}, patch = {};
  Object.keys(was).forEach(k => { if (!(k in done)) patch[k] = null; });
  Object.keys(done).forEach(k => { if (was[k] !== done[k]) patch[k] = done[k]; });
  if (now && !Object.keys(patch).length) return;
  const at = Date.now();
  state.cooking.set(id, { at, done });
  await writeCooking({ [id]: { at, done: patch } });
}
export async function endCooking(ids) {
  const on = [ids].flat().filter(cookState);
  if (!on.length) return;
  on.forEach(id => state.cooking.set(id, null));
  await writeCooking(Object.fromEntries(on.map(id => [id, null])));
}

// ---------- shared recipes ----------

// The part of a recipe that is shared. Categories, notes and the "known and good" mark stay personal.
export function contentOf(r) {
  const c = cleanRecipe(r);
  const out = { title: c.title, source: c.source, link: c.link, yield: c.yield, sections: c.sections };
  // Only what is filled in, so recipes shared before these fields existed still count as unchanged.
  DETAILS.forEach(d => { if (c[d.key]) out[d.key] = c[d.key]; });
  if (c.tools.length) out.tools = c.tools;
  if (c.links.length) out.links = c.links;
  return out;
}
const NO_DETAILS = { ...Object.fromEntries(DETAILS.map(d => [d.key, ''])), tools: [], links: [] };
export function contentHash(content) {
  const s = JSON.stringify(content);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return String(h >>> 0);
}
export const isChangedLocally = r => !!r.shareId && !!r.baseHash && contentHash(contentOf(r)) !== r.baseHash;
const me = () => ({ fromEmail: state.email, fromName: state.profile.name || state.user.displayName || state.email });
export const appUsers = () => [
  ...(state.email === OWNER_EMAIL ? [] : [{ email: OWNER_EMAIL, name: state.ownerName || '' }]),
  ...state.allowed.filter(u => u.email !== state.email)
];
export const isAppUser = email => email === OWNER_EMAIL || state.allowed.some(u => u.email === email);

async function tellMembers(shareId, content) {
  const ref = doc(db, 'shares', shareId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  await updateDoc(ref, { content, version: increment(1), updatedAt: serverTimestamp(), lastBy: state.email });
  const others = (snap.data().members || []).filter(m => m !== state.email);
  await Promise.all(others.map(m => setDoc(doc(db, 'inbox', m, 'items', `u_${shareId}`), {
    type: 'update', shareId, title: content.title, content, ...me(), createdAt: serverTimestamp()
  })));
}

export async function saveRecipe(r) {
  const data = { ...cleanRecipe(r), updatedAt: serverTimestamp() };
  const content = contentOf(r);
  const hash = contentHash(content);
  if (r.id) {
    const before = state.recipes.get(r.id);
    const shareId = before && before.shareId;
    const changed = before && contentHash(contentOf(before)) !== hash;
    if (shareId && changed) data.baseHash = hash;
    await settle(updateDoc(doc(db, 'users', state.user.uid, 'recipes', r.id), data));
    if (shareId && changed) tellMembers(shareId, content).catch(e => console.error('share update', e));
    return r.id;
  }
  data.createdAt = serverTimestamp();
  const ref = doc(userCol('recipes'));
  await settle(setDoc(ref, data));
  return ref.id;
}

// "Known and good". clearNotes: what had to be improved was improved.
export function setGood(id, good, clearNotes = false) {
  return settle(updateDoc(doc(db, 'users', state.user.uid, 'recipes', id), {
    good, ...(clearNotes ? { notes: '' } : {}), updatedAt: serverTimestamp()
  }));
}

// Share one recipe with another user of the app.
export async function shareRecipe(r, toEmail) {
  const to = toEmail.toLowerCase();
  const content = contentOf(r);
  let shareId = r.shareId;
  if (!shareId) {
    const ref = doc(collection(db, 'shares'));
    shareId = ref.id;
    await setDoc(ref, { members: [state.email, to], content, version: 1, updatedAt: serverTimestamp(), lastBy: state.email });
    await updateDoc(doc(db, 'users', state.user.uid, 'recipes', r.id), { shareId, baseHash: contentHash(content) });
  } else {
    await updateDoc(doc(db, 'shares', shareId), { members: arrayUnion(to) });
  }
  await setDoc(doc(db, 'inbox', to, 'items', `r_${shareId}`), {
    type: 'recipe', shareId, title: content.title, content, categories: r.categories || [], ...me(), createdAt: serverTimestamp()
  });
}

// Share all my recipes with another user of the app.
export async function shareAll(toEmail, onProgress) {
  const to = toEmail.toLowerCase();
  const list = [...state.recipes.values()];
  const items = [];
  for (let i = 0; i < list.length; i += 200) {
    const batch = writeBatch(db);
    list.slice(i, i + 200).forEach(r => {
      const content = contentOf(r);
      let shareId = r.shareId;
      if (!shareId) {
        const ref = doc(collection(db, 'shares'));
        shareId = ref.id;
        batch.set(ref, { members: [state.email, to], content, version: 1, updatedAt: serverTimestamp(), lastBy: state.email });
        batch.update(doc(db, 'users', state.user.uid, 'recipes', r.id), { shareId, baseHash: contentHash(content) });
      } else {
        batch.update(doc(db, 'shares', shareId), { members: arrayUnion(to) });
      }
      items.push({ shareId, content, categories: r.categories || [] });
    });
    await batch.commit();
    onProgress && onProgress(Math.min(i + 200, list.length), list.length);
  }
  await setDoc(doc(db, 'inbox', to, 'items', `a_${state.email}`), {
    type: 'all', count: items.length, items, ...me(), createdAt: serverTimestamp()
  });
  return items.length;
}

const byShare = shareId => [...state.recipes.values()].find(r => r.shareId === shareId);

async function addCategories(cats) {
  const missing = (cats || []).filter(c => c && !state.settings.categories.includes(c));
  if (missing.length) await saveCategories([...state.settings.categories, ...missing]);
}

// A newer update waiting for the same shared recipe replaces its older text.
const pendingUpdate = shareId => state.inbox.find(x => x.type === 'update' && x.shareId === shareId);
const dropUpdate = shareId => {
  const u = pendingUpdate(shareId);
  return u ? deleteDoc(doc(db, 'inbox', state.email, 'items', u.id)) : null;
};

export async function acceptItem(item) {
  const itemRef = doc(db, 'inbox', state.email, 'items', item.id);
  if (item.type === 'recipe' && pendingUpdate(item.shareId)) item = { ...item, content: pendingUpdate(item.shareId).content };
  if (item.type === 'all') item = { ...item, items: item.items.map(x => (pendingUpdate(x.shareId) ? { ...x, content: pendingUpdate(x.shareId).content } : x)) };
  // Only plain, checked content enters the recipe book.
  if (item.content) item = { ...item, content: contentOf(item.content) };
  if (item.type === 'all') item = { ...item, items: item.items.map(x => ({ ...x, content: contentOf(x.content) })) };
  if (item.type === 'recipe' || item.type === 'update') {
    const local = byShare(item.shareId);
    if (local && item.type === 'update') {
      await updateDoc(doc(db, 'users', state.user.uid, 'recipes', local.id), {
        ...NO_DETAILS, ...item.content, baseHash: contentHash(item.content), updatedAt: serverTimestamp()
      });
    } else if (!local) {
      await addCategories(item.categories);
      await setDoc(doc(userCol('recipes')), {
        ...item.content, categories: item.categories || [], notes: '', shareId: item.shareId,
        baseHash: contentHash(item.content), createdAt: serverTimestamp(), updatedAt: serverTimestamp()
      });
    }
  } else if (item.type === 'all') {
    const fresh = item.items.filter(x => !byShare(x.shareId));
    await addCategories([...new Set(fresh.flatMap(x => x.categories || []))]);
    for (let i = 0; i < fresh.length; i += 400) {
      const batch = writeBatch(db);
      fresh.slice(i, i + 400).forEach(x => batch.set(doc(userCol('recipes')), {
        ...x.content, categories: x.categories || [], notes: '', shareId: x.shareId,
        baseHash: contentHash(x.content), createdAt: serverTimestamp(), updatedAt: serverTimestamp()
      }));
      await batch.commit();
    }
  }
  const ids = item.type === 'all' ? item.items.map(x => x.shareId) : item.type === 'recipe' ? [item.shareId] : [];
  await Promise.all(ids.map(dropUpdate));
  await deleteDoc(itemRef);
}

export async function declineItem(item) {
  await deleteDoc(doc(db, 'inbox', state.email, 'items', item.id));
  // Turning down a new recipe also stops its future updates.
  const ids = item.type === 'recipe' ? [item.shareId] : item.type === 'all' ? item.items.map(x => x.shareId) : [];
  await Promise.all(ids.filter(id => !byShare(id)).map(dropUpdate));
  for (let i = 0; i < ids.length; i += 400) {
    const batch = writeBatch(db);
    ids.slice(i, i + 400).filter(id => !byShare(id)).forEach(id => batch.update(doc(db, 'shares', id), { members: arrayRemove(state.email) }));
    await batch.commit().catch(e => console.warn('leave share', e));
  }
}

// ---------- recycle bin ----------

export const TRASH_DAYS = 30;
const plain = r => { const { id, _search, deletedAt, ...data } = r; return data; };

// A deleted recipe waits in the recycle bin before it is really gone.
export function deleteRecipe(id) {
  const r = state.recipes.get(id);
  const batch = writeBatch(db);
  if (r) batch.set(doc(userCol('trash'), id), { ...plain(r), deletedAt: Date.now() });
  batch.delete(doc(userCol('recipes'), id));
  return settle(batch.commit());
}
export function watchTrash(cb) {
  return onSnapshot(userCol('trash'), snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .sort((a, b) => b.deletedAt - a.deletedAt)), err => { console.error(err); cb(null); });
}
export function restoreFromTrash(r) {
  const data = plain(r);
  if (data.shareId && byShare(data.shareId)) { delete data.shareId; delete data.baseHash; }
  const batch = writeBatch(db);
  batch.set(doc(userCol('recipes'), r.id), data);
  batch.delete(doc(userCol('trash'), r.id));
  return settle(batch.commit());
}
export function deleteForever(id) { return settle(deleteDoc(doc(userCol('trash'), id))); }
async function emptyOldTrash() {
  const old = await getDocs(query(userCol('trash'), where('deletedAt', '<', Date.now() - TRASH_DAYS * 86400000)));
  if (old.empty) return;
  const batch = writeBatch(db);
  old.docs.slice(0, 400).forEach(d => batch.delete(d.ref));
  await batch.commit();
}

// ---------- backup in Google Drive ----------

let driveToken = null;   // {token, until} - kept only while the app is open

// Must be called from a tap: Google may open a small window.
async function getDriveToken() {
  if (isApp) {
    try { return (await ask('driveToken')).token; } catch (e) {
      throw Object.assign(e, { code: e.code === 'app/no-permission' ? 'drive/no-permission' : e.code });
    }
  }
  if (driveToken && driveToken.until > Date.now()) return driveToken.token;
  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/drive.file');
  provider.setCustomParameters({ login_hint: state.email });
  const res = await reauthenticateWithPopup(state.user, provider);
  const token = GoogleAuthProvider.credentialFromResult(res)?.accessToken;
  if (!token) throw Object.assign(new Error('no token'), { code: 'drive/no-permission' });
  driveToken = { token, until: Date.now() + 50 * 60000 };
  return token;
}
async function withDrive(fn) {
  const token = await getDriveToken();
  try { return await fn(token); } catch (e) {
    if (e.code === 'drive/expired' || e.code === 'drive/no-permission') driveToken = null;
    throw e;
  }
}

function backupData() {
  const recipes = [...state.recipes.values()].sort((a, b) => (a.id < b.id ? -1 : 1)).map(r => ({
    id: r.id, ...cleanRecipe(r), ...(r.shareId ? { shareId: r.shareId, baseHash: r.baseHash || '' } : {})
  }));
  return { app: 'Matkon', format: 1, categories: state.settings.categories, groups: state.settings.groups, products: state.settings.products, ...(state.lists.size ? { lists: listsData() } : {}), recipes };
}
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };

// A backup is due when a day has passed since the last one and something changed.
export function backupDue() {
  if (!state.ready || !state.settingsReady || !state.listsReady || !state.recipes.size) return false;
  const d = state.settings.drive;
  if (isApp) return !phone.autoBackup;   // there the phone does it by itself, once it is turned on
  if (!d) return true;
  // The phone app has looked after it in the last days.
  if (d.auto && Date.now() - Date.parse(d.checked) < 4 * 86400000) return false;
  return d.date !== today() && d.hash !== contentHash(backupData());
}
export async function backupNow() {
  const token = await getDriveToken();
  const data = backupData();
  await withDrive(() => writeBackup(token, today(), { ...data, savedAt: new Date().toISOString() }));
  await settle(setDoc(settingsRef(), { drive: { date: today(), hash: contentHash(data) } }, { merge: true }));
  return data.recipes.length;
}
export const driveBackups = () => withDrive(listBackups);
export async function openBackup(id) {
  const data = await withDrive(t => readBackup(t, id));
  if (data?.app !== 'Matkon' || !Array.isArray(data.recipes)) throw new Error('not a backup');
  const missing = [], different = [];
  data.recipes.forEach(b => {
    const now = state.recipes.get(b.id) || (b.shareId && byShare(b.shareId));
    if (!now) { missing.push(b); return; }
    // A field that the backup does not know is not a difference, and restoring must not empty it.
    const kept = [...Object.keys(NO_DETAILS), 'good'].filter(k => b[k] === undefined && now[k] !== undefined);
    b = { ...b, ...Object.fromEntries(kept.map(k => [k, now[k]])) };
    if (JSON.stringify(cleanRecipe(now)) !== JSON.stringify(cleanRecipe(b))) different.push({ ...b, id: now.id });
  });
  const lists = Object.fromEntries(Object.entries(data.lists || {}).filter(([id, l]) => l && l.name && !state.lists.has(id)));
  return { categories: data.categories || [], groups: data.groups || {}, products: data.products || {}, lists, missing, different };
}
// Recipes that are not in the backup are never touched.
export async function restoreRecipes(list, { categories, groups, products, lists }) {
  // The choices made since then win over those in the backup.
  await setDoc(settingsRef(), { groups: { ...groups, ...state.settings.groups }, products: { ...products, ...state.settings.products } }, { merge: true });
  if (Object.keys(lists).length) await writeLists(lists);
  await addCategories([...new Set([...categories, ...list.flatMap(r => r.categories || [])])]);
  for (let i = 0; i < list.length; i += 200) {
    const batch = writeBatch(db);
    list.slice(i, i + 200).forEach(r => {
      batch.set(doc(userCol('recipes'), r.id), {
        ...cleanRecipe(r), ...(r.shareId ? { shareId: r.shareId, baseHash: r.baseHash || '' } : {}), updatedAt: serverTimestamp()
      }, { merge: true });
      batch.delete(doc(userCol('trash'), r.id));
    });
    await batch.commit();
  }
}

// ---------- categories ----------

export function saveCategories(list, groups = {}) {
  return settle(setDoc(settingsRef(), { categories: list, catVersion: CAT_VERSION, groups }, { merge: true }));
}
export const groupOf = c => {
  const id = state.settings.groups[c];
  return (GROUPS.find(g => g.id === id) || GROUPS.find(g => g.defaults.includes(c)) || GROUPS.find(g => !g.any)).id;
};

// The categories of a group: the built-in ones in their usual order, then the person's own.
export function categoriesIn(g) {
  const place = c => (g.defaults.includes(c) ? g.defaults.indexOf(c) : 999);
  return state.settings.categories.filter(c => groupOf(c) === g.id).sort((a, b) => place(a) - place(b));
}

// ---------- tools and the product glossary ----------

export function knownTools() {
  const count = new Map(DEFAULT_TOOLS.map(t => [t, 0]));
  state.recipes.forEach(r => (r.tools || []).forEach(t => count.set(t, (count.get(t) || 0) + 1)));
  return [...count].sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
// value: {names, of}, or {off: true} for a product that was removed.
export function saveProduct(name, value) {
  return settle(setDoc(settingsRef(), { products: { [name]: { names: [], of: '', off: false, ...value } } }, { merge: true }));
}

async function updateRecipesInBatches(changes) {
  for (let i = 0; i < changes.length; i += 400) {
    const batch = writeBatch(db);
    changes.slice(i, i + 400).forEach(([id, cats]) =>
      batch.update(doc(db, 'users', state.user.uid, 'recipes', id), { categories: cats }));
    await batch.commit();
  }
}

export async function renameCategory(oldName, newName) {
  const list = state.settings.categories.map(c => (c === oldName ? newName : c));
  await saveCategories([...new Set(list)], { [newName]: groupOf(state.settings.categories.includes(newName) ? newName : oldName) });
  const changes = [];
  state.recipes.forEach(r => {
    if ((r.categories || []).includes(oldName)) {
      changes.push([r.id, [...new Set(r.categories.map(c => (c === oldName ? newName : c)))]]);
    }
  });
  await updateRecipesInBatches(changes);
}

export async function removeCategory(name) {
  await saveCategories(state.settings.categories.filter(c => c !== name));
  const changes = [];
  state.recipes.forEach(r => {
    if ((r.categories || []).includes(name)) changes.push([r.id, r.categories.filter(c => c !== name)]);
  });
  await updateRecipesInBatches(changes);
}

// ---------- users ----------

export function addAllowed(email, role, name) {
  return setDoc(doc(db, 'allowed', email.trim().toLowerCase()), {
    role, name: (name || '').trim(), addedBy: state.email, addedAt: serverTimestamp()
  });
}
export function updateAllowed(email, data) {
  return updateDoc(doc(db, 'allowed', email), data);
}

// ---------- my name and look ----------

export async function saveMyName(name) {
  name = name.trim();
  await setDoc(doc(db, 'users', state.user.uid), { name }, { merge: true });
  if (state.role === 'admin' || state.role === 'user') {
    await updateDoc(doc(db, 'allowed', state.email), { name }).catch(() => {});
  }
}
export function saveTheme(theme) {
  return setDoc(settingsRef(), { theme }, { merge: true });
}
export function removeAllowed(email) { return deleteDoc(doc(db, 'allowed', email)); }
